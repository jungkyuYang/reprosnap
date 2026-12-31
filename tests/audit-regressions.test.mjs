import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import { sanitizeSnapshot, sanitizeText, countRedactions, REDACTION_PATTERNS } from "../src/core/sanitizer.js";
import {
  buildCausalChain,
  buildLinearIssueUrl,
  buildReproWebAgentUrl,
  estimateBundleStats,
  generateAgentMarkdown,
  generateJsonBundle,
  generatePlaywrightSpec,
} from "../src/core/bundle-generator.js";
import { deriveCaptureViewModel, computeClickAnnotations } from "../src/popup/popup-model.js";
import { createButtonFlasher } from "../src/popup/popup-helpers.js";
import { installMainWorldHook } from "../src/injected/main-world-hook.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("sanitizeText redacts hyphenated OpenAI/Anthropic keys, ASIA STS keys, camelCase JSON secrets, and AWS presigned params", () => {
  const input = [
    "sk-proj-1234567890abcdefghijklmnop",
    "sk-ant-api03-1234567890abcdefghijklmnop",
    "ASIAIOSFODNN7EXAMPLE",
    '{"accessToken":"tok_abc123","clientSecret":"cs_999","privateKey":"pem_xyz","otp":"482910"}',
    "https://s3.example.com/file.png?X-Amz-Signature=deadbeef1234&X-Amz-Security-Token=sts_secret",
  ].join(" ");
  const out = sanitizeText(input);
  for (const leak of [
    "sk-proj-",
    "sk-ant-api03-",
    "ASIAIOSFODNN7EXAMPLE",
    "tok_abc123",
    "cs_999",
    "pem_xyz",
    "482910",
    "deadbeef1234",
    "sts_secret",
  ]) {
    assert.equal(out.includes(leak), false, `expected ${leak} to be redacted`);
  }
});

test("generatePlaywrightSpec uses startUrl, emits selectOption/check/uncheck, and waits for async failed responses", () => {
  const spec = generatePlaywrightSpec({
    url: "https://app.example.com/checkout/error",
    startUrl: "https://app.example.com/cart",
    viewport: { width: 1280, height: 800 },
    clickTrail: [
      { action: "select", selector: "#plan", locator: { kind: "css", value: "#plan" }, value: "pro", label: "Plan" },
      { action: "check", selector: "#tos", locator: { kind: "css", value: "#tos" }, value: "true", label: "Terms" },
      { action: "uncheck", selector: "#promo", locator: { kind: "css", value: "#promo" }, value: "false", label: "Promo" },
      { action: "click", selector: '[data-testid="pay"]', locator: { kind: "testid", value: "pay" }, label: "Pay" },
    ],
    failedRequests: [{ ts: 5000, method: "POST", url: "https://app.example.com/api/pay", status: 500, durationMs: 420 }],
    consoleErrors: [],
  });
  assert.ok(spec.includes('await page.goto("https://app.example.com/cart"'));
  assert.ok(spec.includes('.selectOption("pro")'));
  assert.ok(spec.includes(".check()"));
  assert.ok(spec.includes(".uncheck()"));
  assert.ok(spec.includes("waitForLoadState('networkidle'"));
});

test("buildCausalChain anchors on latest failure timestamp and markdown fences backticks/headings", () => {
  const s = sanitizeSnapshot({
    url: "https://app.example.com/checkout",
    clickTrail: [{ ts: 9500, action: "click", selector: "#pay", label: "Pay" }],
    consoleErrors: [{ ts: 1000, kind: "console.error", message: "Old warning `\n## 4. Malicious Heading`" }],
    failedRequests: [{ ts: 10000, method: "POST", url: "https://app.example.com/api/pay", status: 500, durationMs: 500 }],
  });
  const chain = buildCausalChain(s);
  assert.ok(chain.some((step) => step.includes('Click "Pay"')));
  assert.ok(chain.some((step) => step.includes("POST https://app.example.com/api/pay -> 500")));

  const md = generateAgentMarkdown(s);
  assert.equal(md.includes("\n## 4. Malicious Heading"), false);
});

test("main-world-hook captures startUrl, select/checkbox/textarea, redacts number/otp inputs, ignores AbortError, and handles JSON XHR", async () => {
  const docListeners = new Map();
  const winListeners = new Map();
  let currentHref = "https://app.example.com/cart";

  class FakeXHR {
    constructor() {
      this._listeners = new Map();
      this.status = 0;
      this.statusText = "";
      this.responseType = "";
      this.response = null;
      this.responseText = "";
    }
    addEventListener(name, fn) {
      this._listeners.set(name, fn);
    }
    open() {}
    send() {}
    emit(name) {
      this._listeners.get(name)?.();
    }
  }

  let bodyResolve;
  const bodyPromise = new Promise((r) => { bodyResolve = r; });

  const sandbox = {
    window: null,
    document: {
      title: "Cart",
      addEventListener(type, fn) {
        docListeners.set(type, fn);
      },
    },
    location: {
      get href() { return currentHref; },
    },
    navigator: { userAgent: "test-ua" },
    performance: { now: () => 100 },
    CSS: { escape: (s) => String(s).replace(/["\\]/g, "\\$&") },
    XMLHttpRequest: FakeXHR,
    console: { error: () => {} },
    URL,
    Date,
  };
  sandbox.window = {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener(type, fn) {
      winListeners.set(type, fn);
    },
    fetch: async (url) => {
      if (String(url).includes("abort")) {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      }
      return {
        status: 500,
        statusText: "Internal Server Error",
        clone: () => ({ text: () => bodyPromise }),
      };
    },
  };

  vm.runInNewContext(`(${installMainWorldHook.toString()})();`, sandbox);

  // 1. Trigger select + number input + checkbox on /cart
  const makeEl = (tag, props = {}) => ({
    nodeType: 1,
    tagName: tag,
    id: props.id || "",
    name: props.name || "",
    type: props.type || "",
    value: props.value || "",
    checked: Boolean(props.checked),
    className: "",
    innerText: props.text || "",
    getAttribute: (k) => props.attrs?.[k] ?? null,
    closest: () => null,
  });

  docListeners.get("change")({ target: makeEl("SELECT", { id: "plan", value: "pro" }) });
  docListeners.get("change")({ target: makeEl("INPUT", { id: "otp", type: "number", value: "123456" }) });
  docListeners.get("change")({ target: makeEl("INPUT", { id: "tos", type: "checkbox", checked: true }) });
  docListeners.get("change")({ target: makeEl("TEXTAREA", { id: "notes", value: "checkout bug" }) });

  // Navigate SPA route before collecting
  currentHref = "https://app.example.com/checkout";

  // 2. Non-blocking fetch 500 + ignored AbortError
  const res = await sandbox.window.fetch("https://app.example.com/api/pay", { method: "POST" });
  assert.equal(res.status, 500);
  bodyResolve('{"error":"db down"}');
  await Promise.resolve();
  await Promise.resolve();

  await assert.rejects(() => sandbox.window.fetch("https://app.example.com/api/abort"), { name: "AbortError" });

  // 3. XHR json error vs aborted XHR
  const xhrErr = new sandbox.XMLHttpRequest();
  xhrErr.open("POST", "https://app.example.com/api/xhr-fail");
  xhrErr.send();
  xhrErr.status = 502;
  xhrErr.responseType = "json";
  xhrErr.response = { code: "BAD_GATEWAY" };
  xhrErr.emit("loadend");

  const xhrAbort = new sandbox.XMLHttpRequest();
  xhrAbort.open("GET", "https://app.example.com/api/xhr-abort");
  xhrAbort.send();
  xhrAbort.status = 0;
  xhrAbort.emit("abort");
  xhrAbort.emit("loadend");

  const collected = sandbox.window.__REPROSNAP_COLLECT__();
  assert.equal(collected.startUrl, "https://app.example.com/cart");
  assert.equal(collected.url, "https://app.example.com/checkout");
  assert.equal(collected.clickTrail.length, 4);
  assert.equal(collected.clickTrail[0].action, "select");
  assert.equal(collected.clickTrail[1].value, "[ENV_SECRET]");
  assert.equal(collected.clickTrail[2].action, "check");
  assert.equal(collected.clickTrail[3].tag, "textarea");
  assert.equal(collected.failedRequests.length, 2);
  assert.ok(collected.failedRequests[0].responseBody.includes("db down"));
  assert.ok(collected.failedRequests[1].responseBody.includes("BAD_GATEWAY"));
});

test("reprosnap-bridge uses cross-platform pathToFileURL entrypoint check", () => {
  const src = fs.readFileSync(path.join(rootDir, "bin/reprosnap-bridge.mjs"), "utf8");
  assert.ok(src.includes("pathToFileURL(path.resolve(process.argv[1])).href"));
  assert.ok(src.includes("writeFileAtomic"));
});

test("popup hides sr-summary visually, persists draftNote in session storage, guards capture timeout, and provides Playwright manual copy fallback", () => {
  const css = fs.readFileSync(path.join(rootDir, "src/popup/popup.css"), "utf8");
  assert.match(css, /\.sr-summary\s*\{[^}]*clip-path:\s*inset\(50%\)/);

  const js = fs.readFileSync(path.join(rootDir, "src/popup/popup.js"), "utf8");
  assert.ok(js.includes("draftNote"));
  assert.ok(js.includes("chrome.storage?.session"));
  assert.ok(js.includes("captureTimer"));
  assert.ok(js.includes("copy the selected Playwright spec"));
  assert.ok(js.includes("pwDownloadBtn"));
});

test("generated Playwright .spec.ts is syntactically valid TypeScript/JS and landing comparison table is fully i18n-tagged", async () => {
  const spec = generatePlaywrightSpec({
    startUrl: "https://shop.example.com/cart",
    url: "https://shop.example.com/checkout",
    clickTrail: [
      { ts: 1000, action: "select", selector: '[data-testid="plan"]', value: "pro", label: "Plan" },
      { ts: 1100, action: "check", selector: '[data-testid="agree"]', label: "Agree" },
      { ts: 1200, action: "click", selector: '[data-testid="pay"]', label: "Pay" },
    ],
    failedRequests: [{ ts: 1300, method: "POST", url: "/api/pay", status: 500 }],
    consoleErrors: [{ ts: 1350, message: "TypeError: boom" }],
  });
  // Strip import line & TypeScript type annotations to verify syntactic validity via JS parser
  const stripped = spec
    .replace(/^import\s+.*$/m, "")
    .replace(/:\s*string\[\]/g, "");
  assert.doesNotThrow(() => new Function("test", "expect", stripped));

  const landing = fs.readFileSync(path.join(rootDir, "landing/index.html"), "utf8");
  assert.ok(landing.includes('data-i18n="compareTitle"'));
  assert.ok(landing.includes('data-i18n="cmpR5Rs"'));
  assert.ok(landing.includes("ReproSnap vs 클라우드 녹화기"));
  assert.ok(landing.includes('id="simStatsPill"'));

  const linearUrl = buildLinearIssueUrl(
    {
      url: "https://app.example.com/pay?token=secret1234567890",
      consoleErrors: [{ ts: 1000, message: "TypeError: fail Bearer sk-proj-secret1234567890abcdef" }],
    },
    "Contact dev@example.com",
  );
  assert.ok(linearUrl.startsWith("https://linear.app/new?title="));
  assert.ok(!linearUrl.includes("sk-proj-secret"));
  assert.ok(!linearUrl.includes("dev@example.com"));
});

test("headless popup-model, flasher, sanitizer patterns, and ReproWeb Agent deep-link stay decoupled and safe", () => {
  assert.ok(REDACTION_PATTERNS.length >= 8);
  assert.equal(
    buildReproWebAgentUrl(),
    "https://reproweb-agent.vercel.app/?tab=log&source=reprosnap"
  );

  const json = JSON.parse(
    generateJsonBundle(
      { url: "https://app.example.com", consoleErrors: [{ message: "Bearer sk-proj-secret1234567890" }] },
      { userNote: "alice@example.com" }
    )
  );
  assert.equal(json.userNote, "[REDACTED_EMAIL]");
  assert.ok(!JSON.stringify(json).includes("sk-proj-secret"));

  const readyVm = deriveCaptureViewModel({
    ok: true,
    recordingAvailable: true,
    tabId: 7,
    documentId: "doc-1",
    snapshot: { title: "Checkout", clickTrail: [{ action: "click", x: 100, y: 200 }], consoleErrors: [{ message: "boom" }] },
  });
  assert.equal(readyVm.state, "ready");
  assert.equal(readyVm.chips.length, 2);
  assert.deepEqual(readyVm.recordingTarget, { documentId: "doc-1", tabId: 7 });

  const dots = computeClickAnnotations({ viewport: { width: 1000, height: 500 }, clickTrail: [{ x: 100, y: 50 }] }, 2000, 1000);
  assert.equal(dots.length, 1);
  assert.equal(dots[0].cx, 200);
  assert.equal(dots[0].cy, 100);

  // Rapid double-flash preserves original base label instead of corrupting it to "Copied ✓"
  const flash = createButtonFlasher();
  const fakeBtn = { textContent: "Copy bug report", setAttribute() {}, removeAttribute() {} };
  flash(fakeBtn, "Copied ✓", 10);
  flash(fakeBtn, "Copied ✓", 10);
  assert.equal(fakeBtn.textContent, "Copied ✓");

  // Accurate secret redaction counting + lazy screenshot canvas preview
  assert.equal(
    countRedactions({
      url: "https://app.example.com/?token=abc123",
      consoleErrors: [{ message: "Bearer sk-proj-1234567890abcdefghij alice@example.com" }],
    }),
    3
  );
  const popupSrc = fs.readFileSync(path.join(rootDir, "src/popup/popup.js"), "utf8");
  assert.ok(popupSrc.includes("ensureAnnotatedPreview"));
  assert.ok(popupSrc.includes("reprosnapStats"));
  assert.ok(popupSrc.includes("estimateBundleStats"));

  // Token-budget & redaction savings estimate for AI agent paste
  const sampleMd = generateAgentMarkdown({
    url: "https://app.example.com/checkout?token=secret1234567890",
    consoleErrors: [{ message: "Bearer sk-proj-1234567890abcdefghij alice@example.com" }],
    failedRequests: [{ method: "POST", url: "https://app.example.com/api/pay", status: 500, durationMs: 320 }],
  });
  const stats = estimateBundleStats(sampleMd);
  assert.ok(stats.tokens > 20 && stats.tokens < 5000);
  assert.ok(stats.redacted >= 3, `expected >= 3 redaction tags, got ${stats.redacted}`);
  assert.deepEqual(estimateBundleStats(""), { tokens: 0, redacted: 0 });
});

test("installMainWorldHook retroactively rewinds prior 4xx/5xx fetch/XHR PerformanceResourceTiming entries", () => {
  const sandbox = {
    window: null,
    document: { title: "Rewind Page", addEventListener() {} },
    location: { href: "https://app.example.com/checkout" },
    navigator: { userAgent: "TestAgent" },
    console: { error() {} },
    performance: {
      now: () => 500,
      timeOrigin: 1700000000000,
      getEntriesByType: (type) =>
        type === "resource"
          ? [
              { initiatorType: "fetch", name: "https://app.example.com/api/ok", responseStatus: 200, startTime: 100, duration: 40 },
              { initiatorType: "fetch", name: "https://app.example.com/api/pay?token=secret123", responseStatus: 500, startTime: 250, duration: 310 },
              { initiatorType: "xmlhttprequest", name: "https://app.example.com/api/cart", responseStatus: 404, startTime: 300, duration: 90 },
              { initiatorType: "img", name: "https://app.example.com/404.png", responseStatus: 404, startTime: 310, duration: 20 },
            ]
          : [],
    },
    XMLHttpRequest: { prototype: { open() {}, send() {} } },
    URL,
  };
  sandbox.window = sandbox;
  sandbox.window.addEventListener = () => {};
  sandbox.window.fetch = async () => ({ status: 200, ok: true });
  vm.runInNewContext(`(${installMainWorldHook.toString()})()`, sandbox);
  const collected = sandbox.window.__REPROSNAP_COLLECT__();
  assert.equal(collected.failedRequests.length, 2);
  assert.equal(collected.failedRequests[0].transport, "rewind");
  assert.equal(collected.failedRequests[0].status, 500);
  assert.equal(collected.failedRequests[1].status, 404);
  const sanitized = sanitizeSnapshot(collected);
  assert.ok(!sanitized.failedRequests[0].url.includes("secret123"));
  assert.equal(sandbox.window.__REPROSNAP_NEW_REPORT__(), true);
  assert.equal(sandbox.window.__REPROSNAP_COLLECT__().failedRequests.length, 0);
});

test("landing HTML enforces AXO input accessibility, single canonical 640px @media block, 16px mobile inputs, and 3-column mobile output tabs", () => {
  const html = fs.readFileSync(path.join(rootDir, "landing/index.html"), "utf8");
  const styleMatch = html.match(/<style>([\s\S]*?)<\/style>/);
  assert.ok(styleMatch, "landing/index.html must contain an inline <style> block");
  const css = styleMatch[1];

  // 1. Every <input>, <select>, and <textarea> must have an accessible name (aria-label, aria-labelledby, title, or enclosing <label>)
  const labelForIds = new Set([...html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/gi)].map((m) => m[1]));
  const bodyHtml = html.replace(/<script\b[\s\S]*?<\/script>/gi, "");
  const formTags = [...bodyHtml.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)];
  assert.ok(formTags.length >= 6, `expected >= 6 form controls in landing page, got ${formTags.length}`);
  for (const m of formTags) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    if (tag === "input" && /\btype="(hidden|submit|button|reset)"/i.test(attrs)) continue;
    const idMatch = attrs.match(/\bid="([^"]+)"/i);
    const id = idMatch ? idMatch[1] : "";
    const hasExplicitLabel =
      /\baria-label="/i.test(attrs) ||
      /\baria-labelledby="/i.test(attrs) ||
      /\btitle="/i.test(attrs) ||
      (id && labelForIds.has(id));
    // Check if nested directly inside an open <label>...</label>
    const before = bodyHtml.slice(Math.max(0, m.index - 400), m.index);
    const lastOpenLabel = before.lastIndexOf("<label");
    const lastCloseLabel = before.lastIndexOf("</label>");
    const isWrappedByLabel = lastOpenLabel !== -1 && lastOpenLabel > lastCloseLabel;
    assert.ok(
      hasExplicitLabel || isWrappedByLabel,
      `AXO accessibility regression: <${tag} ${attrs.trim()}> has no aria-label or associated <label>`
    );
  }

  // 2. Enforce a single canonical `@media (max-width:640px)` block at the end of the stylesheet so duplicate mobile blocks cannot silently override `.tabs` or 16px inputs
  const mobileBlocks = [...css.matchAll(/@media\s*\(\s*max-width\s*:\s*640px\s*\)\s*\{/g)];
  assert.equal(
    mobileBlocks.length,
    1,
    `Expected exactly 1 canonical @media (max-width:640px) layout block, found ${mobileBlocks.length}`
  );

  // 3. Canonical mobile block must come AFTER base `.tabs` (and no `.tabs {` rule may appear after it closes)
  const baseTabsIdx = css.indexOf(".tabs {");
  const mobileIdx = mobileBlocks[0].index;
  assert.ok(baseTabsIdx !== -1 && mobileIdx > baseTabsIdx, "@media (max-width:640px) block must appear after base .tabs rule");
  const mobileSlice = css.slice(mobileIdx);
  const mobileCloseIdx = mobileSlice.indexOf("\n    }");
  assert.ok(mobileCloseIdx !== -1, "@media (max-width:640px) block must have a closing brace");
  const afterMobile = mobileSlice.slice(mobileCloseIdx);
  assert.equal(afterMobile.includes(".tabs {"), false, "No base .tabs rule may appear after @media (max-width:640px)");
  assert.match(mobileSlice, /\.b2b-controls\s+input[\s\S]*?font-size\s*:\s*16px/);
  assert.match(mobileSlice, /\.b2b-controls\s+select[\s\S]*?font-size\s*:\s*16px/);
  assert.match(mobileSlice, /#harEntrySelect[\s\S]*?font-size\s*:\s*16px/);
  assert.match(css, /\.har-entry-select\s*\{[^}]*width\s*:\s*100%[^}]*max-width\s*:\s*100%/);
  const harSelectTag = bodyHtml.match(/<select\b[^>]*\bid="harEntrySelect"[^>]*>/i);
  assert.ok(harSelectTag, "landing page must contain #harEntrySelect");
  assert.equal(/style="[^"]*font-size\s*:/i.test(harSelectTag[0]), false, "#harEntrySelect must not inline font-size and override mobile 16px rule");

  const outputTabCount = (bodyHtml.match(/class="tab(?:\s+active)?"/g) || []).length;
  assert.equal(outputTabCount, 4, `Expected 4 simulator output tabs (md, pw, curl, prompt), got ${outputTabCount}`);
  const mobileColsMatch = mobileSlice.match(/\.tabs\s*\{[^}]*grid-template-columns\s*:\s*repeat\(\s*(\d+)\s*,/);
  assert.ok(mobileColsMatch, "Mobile .tabs must declare an explicit repeat(N, ...) grid");
  const mobileCols = Number(mobileColsMatch[1]);
  assert.equal(
    outputTabCount % mobileCols,
    0,
    `Mobile .tabs grid (${mobileCols} cols) must evenly divide ${outputTabCount} output tabs (preventing row-2 orphan wrap)`
  );
});

test("landing page exposes GitHub Releases RSS owned-audience feed, Copy as fetch sample trigger, and privacy-safe CWS UTM forwarding", () => {
  const html = fs.readFileSync(path.join(rootDir, "landing/index.html"), "utf8");
  const coreConverter = fs.readFileSync(path.join(rootDir, "landing/core/log-converter.js"), "utf8");
  assert.ok(html.includes('href="https://github.com/jungkyuYang/reprosnap/releases.atom"'));
  assert.ok(html.includes('data-i18n="footReleases"'));
  assert.ok(html.includes('id="pasteFetchSampleBtn"'));
  assert.ok(html.includes('data-i18n="pasteFetchSampleBtn"'));
  assert.ok(html.includes('id="customRedactInput"'));
  assert.ok(html.includes("customTerms:"));
  assert.ok(coreConverter.includes("[REDACTED_CUSTOM]"));
  assert.ok(html.includes('id="copyCurlBtn"'));
  assert.ok(html.includes('id="copySlackBtn"'));
  assert.ok(html.includes('id="simTriageBar"'));
  assert.ok(html.includes('id="openGhIssueBtn"'));
  assert.ok(html.includes('["utm_source", "utm_medium", "utm_campaign", "ref"]'));
  assert.ok(html.includes('a[href^="https://chromewebstore.google.com/detail/reprosnap/"]'));
});

test("landing page, embeddable widget, and extension popup share headless Dialog, Tabs, DropdownMenu, Disclosure, and Top-Layer Toast contracts", async () => {
  const html = fs.readFileSync(path.join(rootDir, "landing/index.html"), "utf8");
  const widget = fs.readFileSync(path.join(rootDir, "landing/widget.js"), "utf8");
  const popupHtml = fs.readFileSync(path.join(rootDir, "src/popup/popup.html"), "utf8");
  const popupJs = fs.readFileSync(path.join(rootDir, "src/popup/popup.js"), "utf8");

  // 1. Landing page: roving Tabs, DropdownMenu, Disclosure, Top-Layer Toast
  assert.match(html, /function\s+bindRovingTabs\(/);
  assert.match(html, /function\s+bindDropdownMenu\(/);
  assert.match(html, /function\s+bindDisclosure\(/);
  assert.ok(html.includes('document.querySelectorAll(\'[role="tablist"]\').forEach((tl) => bindRovingTabs(tl))'));
  assert.ok(html.includes('bindDropdownMenu(document.getElementById("exportMoreMenu"))'));
  assert.ok(html.includes('setAttribute("popover", "manual")'));
  assert.ok(html.includes('el.dataset.slot = "toast"'));
  assert.ok(html.includes('event.key === "ArrowRight"'));
  assert.ok(html.includes('event.key === "ArrowDown"'));
  assert.ok(html.includes('event.key === "Escape"'));
  assert.ok(html.includes('aria-haspopup", "menu"'));

  // 2. Embeddable widget: modal dialog focus trap + Escape focus restore + roving tablist
  assert.ok(widget.includes('aria-modal="true"'));
  assert.ok(widget.includes('aria-labelledby="rsPanelTitle"'));
  assert.ok(widget.includes('data-slot="dialog"'));
  assert.ok(widget.includes('role="tablist"'));
  assert.ok(widget.includes('event.key === "Tab"'));
  assert.ok(widget.includes('event.key === "ArrowRight"'));

  // 3. Extension popup + shared headless primitives module
  assert.ok(popupHtml.includes('data-slot="disclosure"'));
  assert.ok(popupHtml.includes('data-slot="button"'));
  assert.ok(popupJs.includes('bindDisclosure($("more"))'));

  const { bindDisclosure, showTopLayerToast } = await import("../src/shared/ui/primitives.js");
  let summaryFocused = false;
  let keyHandler = null;
  const attrs = new Map();
  const summary = {
    dataset: {},
    setAttribute: (k, v) => attrs.set(k, v),
    focus: () => { summaryFocused = true; },
  };
  const details = {
    open: true,
    dataset: {},
    querySelector: () => summary,
    removeAttribute: () => {},
    addEventListener: (ev, fn) => { if (ev === "keydown") keyHandler = fn; },
  };
  bindDisclosure(details);
  assert.equal(details.dataset.slot, "disclosure");
  assert.equal(attrs.get("aria-expanded"), "true");
  keyHandler({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(details.open, false);
  assert.equal(details.dataset.state, "closed");
  assert.equal(summaryFocused, true);

  let popoverShown = false;
  const toastAttrs = new Map();
  const fakeToast = {
    dataset: {},
    getAttribute: (k) => toastAttrs.get(k),
    setAttribute: (k, v) => toastAttrs.set(k, v),
    matches: () => false,
    showPopover: () => { popoverShown = true; },
    hidePopover: () => {},
  };
  showTopLayerToast(fakeToast, "Copied", 10);
  clearTimeout(fakeToast._rsToastTimer);
  assert.equal(toastAttrs.get("popover"), "manual");
  assert.equal(fakeToast.dataset.slot, "toast");
  assert.equal(popoverShown, true);
});
