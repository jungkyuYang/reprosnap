/**
 * ReproSnap Zero-Install Client Bug Widget v0.3.6 (MIT · 0 Dependencies · 100% Local-First)
 * Drop 1 line onto any staging/QA site so clients, PMs, and QA can report bugs without
 * installing a browser extension or uploading secrets to a third-party SaaS cloud.
 *
 * Usage:
 *   <script src="https://jungkyuyang.github.io/reprosnap/widget.js"
 *           data-repo="your-org/your-app"
 *           data-webhook="https://your-internal-hook.example.com/repro"
 *           data-position="bottom-right"></script>
 */
(function initReproSnapWidget(globalScope) {
  "use strict";
  if (!globalScope || typeof document === "undefined") return;
  if (globalScope.ReproSnapWidget && globalScope.ReproSnapWidget.__mounted) return;

  const REDACT_PATTERNS = [
    {
      regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
      replacement: "[REDACTED_PRIVATE_KEY]",
    },
    { regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: "Bearer [REDACTED]" },
    { regex: /\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, replacement: "Basic [REDACTED]" },
    { regex: /(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, replacement: "$1[REDACTED_CREDS]@" },
    { regex: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, replacement: "[REDACTED_JWT]" },
    {
      regex:
        /\b(?:sk-(?:proj-|svcacct-|ant-api\d+-|ant-)?[A-Za-z0-9_-]{16,}|(?:sk|pk|rk)_(?:live|test|proj)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|npm_[A-Za-z0-9]{20,}|hf_[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
      replacement: "[REDACTED_API_KEY]",
    },
    {
      regex:
        /([?&#](?:token|id_token|access_token|refresh_token|api_?key|secret|password|passwd|auth|code|session|session_id|sid|key|client_secret|jwt|csrf|sig|x-amz-signature|x-amz-security-token|x-amz-credential)=)[^&#\s]+/gi,
      replacement: "$1[REDACTED]",
    },
    {
      regex:
        /("(?:password|passwd|secret|token|access_token|accessToken|refresh_token|refreshToken|id_token|idToken|client_secret|clientSecret|session_id|sessionId|private_key|privateKey|apiKey|api_key|authorization|cookie|csrf|creditCard|cvv|ssn|otp)"\s*:\s*")[^"]+(")/gi,
      replacement: "$1[REDACTED]$2",
    },
    { regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, replacement: "[REDACTED_EMAIL]" },
  ];

  function sanitizeWithCount(input) {
    let text = String(input == null ? "" : input);
    let count = 0;
    for (let i = 0; i < REDACT_PATTERNS.length; i++) {
      const p = REDACT_PATTERNS[i];
      const m = text.match(p.regex);
      if (m) {
        count += m.length;
        text = text.replace(p.regex, p.replacement);
      }
    }
    return { text, count };
  }

  function sanitize(input) {
    return sanitizeWithCount(input).text;
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function validateRepo(repo) {
    const clean = String(repo || "").trim();
    if (!clean) return "";
    return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean) && !clean.includes("..") ? clean : "";
  }

  function validateWebhook(urlStr) {
    const clean = String(urlStr || "").trim();
    if (!clean) return "";
    try {
      const u = new URL(clean);
      if (u.protocol === "https:") return u.toString();
      if (u.protocol === "http:" && (u.hostname === "127.0.0.1" || u.hostname === "localhost")) {
        return u.toString();
      }
      return "";
    } catch {
      return "";
    }
  }

  function resolveConfig() {
    const script =
      document.currentScript ||
      document.querySelector('script[src*="widget.js"][data-reprosnap], script[src*="reprosnap/widget.js"], script[data-reprosnap-widget]');
    const ds = (script && script.dataset) || {};
    const pos = ds.position === "bottom-left" ? "bottom-left" : "bottom-right";
    const docLang = (document.documentElement && document.documentElement.lang) || "";
    const lang = ds.lang === "ko" || ds.lang === "en" ? ds.lang : docLang.toLowerCase().startsWith("ko") ? "ko" : "en";
    return {
      repo: validateRepo(ds.repo || ""),
      webhook: validateWebhook(ds.webhook || ""),
      position: pos,
      label: String(ds.label || (lang === "ko" ? "버그 제보" : "Report Bug")).slice(0, 32),
      lang,
    };
  }

  const config = resolveConfig();
  const state = {
    consoleErrors: [],
    failedRequests: [],
    clickTrail: [],
    pickedElement: null,
    annotations: [],
    category: "ui",
    severity: "normal",
    activeTab: "md",
    isOpen: false,
    isPicking: false,
    isDrawing: false,
  };

  function pushBounded(arr, item, max) {
    arr.push(item);
    if (arr.length > max) arr.splice(0, arr.length - max);
  }

  function describeElement(el) {
    if (!el || el.nodeType !== 1) return null;
    const tag = el.tagName.toLowerCase();
    const testId = el.getAttribute("data-testid") || el.getAttribute("data-test-id");
    const aria = el.getAttribute("aria-label");
    const role = el.getAttribute("role") || (tag === "button" ? "button" : tag === "a" ? "link" : "");
    const rawText = (el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60);
    const id = el.id ? "#" + el.id : "";
    let selector = tag + id;
    let pwLocator = `page.locator(${JSON.stringify(selector)})`;
    if (testId) {
      selector = `[data-testid="${testId}"]`;
      pwLocator = `page.getByTestId(${JSON.stringify(sanitize(testId))})`;
    } else if (role && (aria || rawText)) {
      const name = sanitize(aria || rawText);
      pwLocator = `page.getByRole(${JSON.stringify(role)}, { name: ${JSON.stringify(name)} })`;
    } else if (aria) {
      pwLocator = `page.getByLabel(${JSON.stringify(sanitize(aria))})`;
    }
    const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
    return {
      tag,
      selector: sanitize(selector),
      label: sanitize(aria || rawText || tag).slice(0, 80),
      pwLocator,
      rect: rect ? { x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
    };
  }

  // Passive capture hooks (console.error, window error, unhandledrejection, fetch, click trail)
  const origConsoleError = console.error;
  console.error = function patchedConsoleError() {
    try {
      const msg = Array.prototype.slice
        .call(arguments)
        .map((a) => (typeof a === "string" ? a : a && a.message ? a.message : JSON.stringify(a)))
        .join(" ")
        .slice(0, 500);
      pushBounded(state.consoleErrors, { at: new Date().toISOString(), kind: "console.error", message: sanitize(msg) }, 25);
    } catch {}
    return origConsoleError.apply(console, arguments);
  };

  function onWindowError(ev) {
    pushBounded(
      state.consoleErrors,
      { at: new Date().toISOString(), kind: "window.error", message: sanitize(ev && ev.message ? ev.message : "Uncaught error").slice(0, 500) },
      25
    );
  }
  function onUnhandledRejection(ev) {
    const reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : "Unhandled promise rejection";
    pushBounded(state.consoleErrors, { at: new Date().toISOString(), kind: "unhandledrejection", message: sanitize(reason).slice(0, 500) }, 25);
  }
  globalScope.addEventListener("error", onWindowError);
  globalScope.addEventListener("unhandledrejection", onUnhandledRejection);

  const origFetch = typeof globalScope.fetch === "function" ? globalScope.fetch.bind(globalScope) : null;
  if (origFetch) {
    globalScope.fetch = function patchedFetch(input, init) {
      const url = typeof input === "string" ? input : input && input.url ? input.url : "";
      const method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
      const started = Date.now();
      return origFetch(input, init).then(
        (res) => {
          if (res && res.status >= 400) {
            pushBounded(
              state.failedRequests,
              {
                at: new Date().toISOString(),
                method,
                status: res.status,
                url: sanitize(url),
                durationMs: Date.now() - started,
              },
              25
            );
          }
          return res;
        },
        (err) => {
          pushBounded(
            state.failedRequests,
            {
              at: new Date().toISOString(),
              method,
              status: 0,
              url: sanitize(url),
              error: sanitize(err && err.message ? err.message : "Network error").slice(0, 200),
              durationMs: Date.now() - started,
            },
            25
          );
          throw err;
        }
      );
    };
  }

  let hostEl = null;
  function onDocClick(ev) {
    if (!ev || !ev.target) return;
    if (hostEl && (ev.target === hostEl || hostEl.contains(ev.target))) return;
    if (state.isPicking) return;
    const desc = describeElement(ev.target);
    if (desc) {
      pushBounded(state.clickTrail, { at: new Date().toISOString(), action: "click", ...desc }, 12);
    }
  }
  document.addEventListener("click", onDocClick, true);

  function collectRetroactiveFailures() {
    const out = [];
    try {
      if (typeof performance !== "undefined" && typeof performance.getEntriesByType === "function") {
        const entries = performance.getEntriesByType("resource") || [];
        for (let i = Math.max(0, entries.length - 40); i < entries.length; i++) {
          const e = entries[i];
          if ((e.initiatorType === "fetch" || e.initiatorType === "xmlhttprequest") && Number(e.responseStatus) >= 400) {
            out.push({
              method: "FETCH",
              status: Number(e.responseStatus),
              url: sanitize(e.name),
              durationMs: Math.round(Number(e.duration) || 0),
              retroactive: true,
            });
          }
        }
      }
    } catch {}
    return out;
  }

  function buildBundle(noteText) {
    const noteClean = sanitizeWithCount(noteText || "");
    const safeUrl = sanitize(location.href);
    const safeTitle = sanitize(document.title || "");
    const allFailed = state.failedRequests.length ? state.failedRequests : collectRetroactiveFailures();
    const picked = state.pickedElement;

    const mdLines = [
      `# Client Bug Report (ReproSnap Zero-Install Widget v0.3.6)`,
      ``,
      `- **Category / Severity**: \`${state.category.toUpperCase()}\` · \`${state.severity.toUpperCase()}\``,
      `- **Page**: ${safeTitle ? safeTitle + " — " : ""}${safeUrl}`,
      `- **Viewport**: ${window.innerWidth}×${window.innerHeight}`,
      ...(noteClean.text.trim() ? [`- **Reporter Note**: ${noteClean.text.trim()}`] : []),
      ...(picked
        ? [
            `- **Highlighted Element**: \`${picked.selector}\` (${picked.label}) at (${picked.rect ? `${picked.rect.x},${picked.rect.y} ${picked.rect.w}×${picked.rect.h}` : "n/a"})`,
          ]
        : []),
      ...(state.annotations.length
        ? [
            `- **Visual Box Annotations (${state.annotations.length})**: ${state.annotations
              .map((a, idx) => `#${idx + 1} (${a.x},${a.y} ${a.w}×${a.h}${a.target ? ` on \`${a.target}\`` : ""})`)
              .join("; ")}`,
          ]
        : []),
      `- **Privacy**: 100% locally redacted before export (zero vendor cloud)`,
      ``,
      `## 1. Console & Runtime Errors (${state.consoleErrors.length})`,
      ...(state.consoleErrors.length
        ? state.consoleErrors.map((e, i) => `${i + 1}. \`[${e.kind}]\` ${e.message}`)
        : [`- None captured in current session.`]),
      ``,
      `## 2. Failed Network Requests (${allFailed.length})`,
      ...(allFailed.length
        ? allFailed.map((r, i) => `${i + 1}. \`[${r.method} ${r.status}]\` ${r.url} (${r.durationMs}ms)${r.error ? ` — ${r.error}` : ""}`)
        : [`- None captured in current session.`]),
      ``,
      `## 3. Recent Interaction Trail (${state.clickTrail.length})`,
      ...(state.clickTrail.length
        ? state.clickTrail.map((c, i) => `${i + 1}. Click \`${c.selector}\` ("${c.label}")`)
        : [`- No interactions recorded before opening widget.`]),
    ];

    const pwSteps = state.clickTrail.slice(-6).map((c) => `  await ${c.pwLocator}.click();`);
    if (picked) {
      pwSteps.push(`  await expect(${picked.pwLocator}).toBeVisible();`);
    }

    const pwLines = [
      `import { test, expect } from '@playwright/test';`,
      ``,
      `test('client bug report (ReproSnap Widget Zero-Leak)', async ({ page }) => {`,
      `  const consoleErrors: string[] = [];`,
      `  const failedResponses: string[] = [];`,
      `  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });`,
      `  page.on('response', (r) => { if (r.status() >= 400) failedResponses.push(\`\${r.status()} \${r.url()}\`); });`,
      ``,
      `  await page.goto(${JSON.stringify(safeUrl)}, { waitUntil: 'domcontentloaded' });`,
      ...(pwSteps.length ? pwSteps : [`  // Trigger reported issue on this route`]),
      ``,
      `  expect(consoleErrors).toEqual([]);`,
      `  expect(failedResponses).toEqual([]);`,
      `});`,
    ];

    const md = mdLines.join("\n");
    const pw = pwLines.join("\n");
    const redactedTotal = noteClean.count + (md.match(/\[REDACTED(?:_[A-Z0-9]+)?\]/g) || []).length;
    return {
      md,
      pw,
      redactedTotal,
      summary: {
        errors: state.consoleErrors.length,
        failedRequests: allFailed.length,
        clicks: state.clickTrail.length,
        hasPickedElement: Boolean(picked),
      },
    };
  }

  // Mount isolated Shadow DOM UI
  hostEl = document.createElement("div");
  hostEl.id = "reprosnap-widget-host";
  hostEl.setAttribute("data-reprosnap-widget", "true");
  const shadow = hostEl.attachShadow({ mode: "open" });

  const isKo = config.lang === "ko";
  const T = {
    trigger: config.label,
    title: isKo ? "ReproSnap 무설치 버그 제보" : "ReproSnap Bug Report",
    sub: isKo ? "100% 로컬 마스킹 · 단축키 Alt+Shift+B · 외부 클라우드 0" : "100% local redaction · Shortcut Alt+Shift+B · Zero cloud",
    pickBtn: isKo ? "🎯 요소 선택" : "🎯 Pick Element",
    drawBtn: isKo ? "✏️ 박스 표시" : "✏️ Draw Box",
    clearMarks: isKo ? "표시 지우기" : "Clear Marks",
    pickingHint: isKo ? "화면에서 문제가 있는 요소를 클릭하세요 (ESC 취소)" : "Click any broken element on the page (ESC to cancel)",
    drawingHint: isKo ? "화면 위 문제 영역을 드래그해 빨간 박스로 표시하세요 (ESC 취소)" : "Drag on the page to draw a red highlight box (ESC to cancel)",
    notePlaceholder: isKo ? "어떤 문제가 발생했나요? (이메일·토큰 입력 시 자동 마스킹)" : "What broke? (Emails & tokens are automatically redacted)",
    copyMd: isKo ? "AI 리포트 복사" : "Copy Report (.md)",
    copyPw: isKo ? "Playwright 복사" : "Copy .spec.ts",
    openGh: isKo ? "GitHub 이슈 초안" : "GitHub Issue",
    openLinear: isKo ? "Linear 이슈 초안" : "Linear Issue",
    sendHook: isKo ? "팀 Webhook 전송" : "Send to Webhook",
    copied: isKo ? "복사 완료 ✓" : "Copied ✓",
    close: isKo ? "닫기" : "Close",
  };

  const posCss = config.position === "bottom-left" ? "left:18px;" : "right:18px;";
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
        --rs-bg: #09090b;
        --rs-surface: #111114;
        --rs-surface-elevated: #18181b;
        --rs-border: #27272a;
        --rs-border-strong: #3f3f46;
        --rs-text: #fafafa;
        --rs-muted: #a1a1aa;
        --rs-primary: #10b981;
        --rs-primary-fg: #052e16;
        --rs-accent: #34d399;
        --rs-danger: #f43f5e;
      }
      * { box-sizing: border-box; }
      .rs-fab {
        position: fixed; bottom: 18px; ${posCss} z-index: 2147483646;
        display: inline-flex; align-items: center; gap: 8px;
        min-height: 44px; padding: 10px 16px; border-radius: 999px;
        border: 1px solid var(--rs-border-strong); background: var(--rs-bg); color: var(--rs-text);
        font-size: 13px; font-weight: 700; cursor: pointer;
        box-shadow: 0 10px 28px rgba(0,0,0,0.4);
      }
      .rs-fab:hover { background: var(--rs-surface-elevated); border-color: var(--rs-accent); }
      .rs-fab:focus-visible, .rs-btn:focus-visible, .rs-close:focus-visible, .rs-select:focus-visible, .rs-note:focus-visible {
        outline: 2px solid var(--rs-accent); outline-offset: 2px;
      }
      .rs-dot { width: 10px; height: 10px; border-radius: 999px; background: var(--rs-danger); display: inline-block; }
      .rs-panel {
        position: fixed; bottom: 72px; ${posCss} z-index: 2147483647;
        width: min(390px, calc(100vw - 24px)); max-height: min(620px, calc(100vh - 96px));
        overflow-y: auto; border-radius: 14px; border: 1px solid var(--rs-border);
        background: var(--rs-bg); color: var(--rs-text); padding: 16px;
        box-shadow: 0 18px 44px rgba(0,0,0,0.55); display: none; gap: 10px;
      }
      .rs-panel[data-open="true"] { display: grid; }
      .rs-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
      .rs-head h3 { margin: 0; font-size: 15px; }
      .rs-head p { margin: 2px 0 0; font-size: 11.5px; color: var(--rs-muted); }
      .rs-close {
        min-width: 34px; min-height: 34px; border-radius: 8px; border: 1px solid var(--rs-border);
        background: var(--rs-surface); color: var(--rs-text); cursor: pointer; font-weight: 700;
      }
      .rs-chips { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11.5px; }
      .rs-chip { padding: 3px 8px; border-radius: 999px; background: var(--rs-surface); color: var(--rs-muted); border: 1px solid var(--rs-border); }
      .rs-select {
        flex: 1; min-height: 36px; padding: 4px 8px; border-radius: 8px;
        border: 1px solid var(--rs-border-strong); background: var(--rs-surface); color: var(--rs-text);
        font-size: 12px; font-weight: 600;
      }
      .rs-note {
        width: 100%; min-height: 68px; padding: 8px 10px; border-radius: 8px;
        border: 1px solid var(--rs-border); background: var(--rs-surface); color: var(--rs-text);
        font: inherit; font-size: 13px; resize: vertical;
      }
      .rs-row { display: flex; gap: 6px; flex-wrap: wrap; }
      .rs-btn {
        min-height: 38px; padding: 6px 11px; border-radius: 8px; font-size: 12.5px; font-weight: 700;
        border: 1px solid var(--rs-border-strong); background: var(--rs-surface); color: var(--rs-text); cursor: pointer; text-decoration: none;
        display: inline-flex; align-items: center; justify-content: center;
      }
      .rs-btn.primary { background: var(--rs-primary); border-color: var(--rs-primary); color: var(--rs-primary-fg); }
      .rs-btn.active { background: var(--rs-accent); border-color: var(--rs-accent); color: var(--rs-primary-fg); }
      .rs-pre {
        margin: 0; padding: 10px; border-radius: 8px; border: 1px solid var(--rs-border);
        background: var(--rs-surface); color: var(--rs-text); font-size: 11.5px; line-height: 1.45;
        max-height: 170px; overflow: auto; white-space: pre-wrap; word-break: break-word;
      }
      .rs-status { font-size: 11.5px; color: var(--rs-accent); min-height: 16px; }
    </style>
    <button type="button" class="rs-fab" id="rsFab" data-slot="dialog-trigger" aria-haspopup="dialog" aria-controls="rsPanel" aria-expanded="false">
      <span class="rs-dot" aria-hidden="true"></span>
      <span>${escapeHtml(T.trigger)}</span>
    </button>
    <section class="rs-panel" id="rsPanel" role="dialog" aria-modal="true" aria-labelledby="rsPanelTitle" data-slot="dialog" data-open="false" data-state="closed">
      <div class="rs-head" data-slot="dialog-header">
        <div>
          <h3 id="rsPanelTitle" data-slot="dialog-title">${T.title}</h3>
          <p data-slot="dialog-description">${T.sub}</p>
        </div>
        <button type="button" class="rs-close" id="rsClose" data-slot="dialog-close" aria-label="${T.close}">×</button>
      </div>
      <div class="rs-chips" id="rsChips"></div>
      <div class="rs-row">
        <select id="rsCategory" class="rs-select" data-slot="select" aria-label="Category">
          <option value="ui">${isKo ? "유형: UI 깨짐" : "Type: UI Bug"}</option>
          <option value="api">${isKo ? "유형: API/데이터 오류" : "Type: API Error"}</option>
          <option value="flow">${isKo ? "유형: 기능/버튼 불능" : "Type: Broken Flow"}</option>
          <option value="copy">${isKo ? "유형: 문구/오타" : "Type: Copy / Text"}</option>
        </select>
        <select id="rsSeverity" class="rs-select" data-slot="select" aria-label="Severity">
          <option value="normal">${isKo ? "심각도: 보통" : "Severity: Normal"}</option>
          <option value="high">${isKo ? "심각도: 긴급 (P0)" : "Severity: Urgent (P0)"}</option>
          <option value="low">${isKo ? "심각도: 낮음" : "Severity: Low"}</option>
        </select>
      </div>
      <div class="rs-row">
        <button type="button" class="rs-btn" id="rsPickBtn" data-slot="button">${T.pickBtn}</button>
        <button type="button" class="rs-btn" id="rsDrawBtn" data-slot="button">${T.drawBtn}</button>
        <div class="rs-row" id="rsTabList" role="tablist" data-slot="tabs-list" aria-label="Output format">
          <button type="button" class="rs-btn active" id="rsTabMd" role="tab" data-slot="tabs-trigger" aria-selected="true" tabindex="0">.md</button>
          <button type="button" class="rs-btn" id="rsTabPw" role="tab" data-slot="tabs-trigger" aria-selected="false" tabindex="-1">.spec.ts</button>
        </div>
      </div>
      <textarea class="rs-note" id="rsNote" data-slot="textarea" placeholder="${T.notePlaceholder}"></textarea>
      <pre class="rs-pre" id="rsPreview" role="tabpanel" aria-labelledby="rsTabMd"></pre>
      <div class="rs-row" data-slot="dialog-footer">
        <button type="button" class="rs-btn primary" id="rsCopyBtn" data-slot="button">${T.copyMd}</button>
        ${config.repo ? `<a class="rs-btn" id="rsGhLink" data-slot="button" target="_blank" rel="noopener noreferrer">${T.openGh}</a>` : ""}
        <a class="rs-btn" id="rsLinearLink" data-slot="button" target="_blank" rel="noopener noreferrer">${T.openLinear}</a>
        ${config.webhook ? `<button type="button" class="rs-btn" id="rsWebhookBtn" data-slot="button">${T.sendHook}</button>` : ""}
      </div>
      <div class="rs-status" id="rsStatus" data-slot="status" role="status" aria-live="polite"></div>
    </section>
  `;

  const fab = shadow.getElementById("rsFab");
  const panel = shadow.getElementById("rsPanel");
  const closeBtn = shadow.getElementById("rsClose");
  const pickBtn = shadow.getElementById("rsPickBtn");
  const drawBtn = shadow.getElementById("rsDrawBtn");
  const categoryEl = shadow.getElementById("rsCategory");
  const severityEl = shadow.getElementById("rsSeverity");
  const tabMd = shadow.getElementById("rsTabMd");
  const tabPw = shadow.getElementById("rsTabPw");
  const noteEl = shadow.getElementById("rsNote");
  const previewEl = shadow.getElementById("rsPreview");
  const chipsEl = shadow.getElementById("rsChips");
  const copyBtn = shadow.getElementById("rsCopyBtn");
  const ghLink = shadow.getElementById("rsGhLink");
  const linearLink = shadow.getElementById("rsLinearLink");
  const webhookBtn = shadow.getElementById("rsWebhookBtn");
  const statusEl = shadow.getElementById("rsStatus");

  let highlightBox = null;
  let drawOverlay = null;
  let drawStart = null;
  let draftRect = null;
  const pinnedBoxes = [];

  function clearDrawOverlay() {
    state.isDrawing = false;
    drawStart = null;
    draftRect = null;
    if (drawOverlay && drawOverlay.parentNode) drawOverlay.parentNode.removeChild(drawOverlay);
    drawOverlay = null;
    document.removeEventListener("keydown", onDrawKey, true);
  }
  function onDrawKey(ev) {
    if (ev.key === "Escape") {
      clearDrawOverlay();
      openPanel();
    }
  }
  function startBoxAnnotation() {
    clearPicker();
    clearDrawOverlay();
    closePanel();
    state.isDrawing = true;
    drawOverlay = document.createElement("div");
    drawOverlay.style.cssText =
      "position:fixed;inset:0;z-index:2147483645;cursor:crosshair;background:rgba(15,23,42,0.16);";
    drawOverlay.addEventListener("pointerdown", (ev) => {
      drawStart = { x: ev.clientX, y: ev.clientY };
      draftRect = document.createElement("div");
      draftRect.style.cssText =
        "position:fixed;pointer-events:none;border:2px solid #ff453a;background:rgba(255,69,58,0.16);border-radius:4px;";
      drawOverlay.appendChild(draftRect);
    });
    drawOverlay.addEventListener("pointermove", (ev) => {
      if (!drawStart || !draftRect) return;
      const x = Math.min(drawStart.x, ev.clientX);
      const y = Math.min(drawStart.y, ev.clientY);
      const w = Math.abs(ev.clientX - drawStart.x);
      const h = Math.abs(ev.clientY - drawStart.y);
      draftRect.style.left = x + "px";
      draftRect.style.top = y + "px";
      draftRect.style.width = w + "px";
      draftRect.style.height = h + "px";
    });
    drawOverlay.addEventListener("pointerup", (ev) => {
      if (!drawStart) return;
      const x = Math.round(Math.min(drawStart.x, ev.clientX));
      const y = Math.round(Math.min(drawStart.y, ev.clientY));
      const w = Math.max(12, Math.round(Math.abs(ev.clientX - drawStart.x)));
      const h = Math.max(12, Math.round(Math.abs(ev.clientY - drawStart.y)));
      clearDrawOverlay();
      const under = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x + w / 2, y + h / 2) : null;
      const underDesc = under && under !== hostEl && !hostEl.contains(under) ? describeElement(under) : null;
      const idx = state.annotations.length + 1;
      state.annotations.push({ x, y, w, h, target: underDesc ? underDesc.selector : "" });
      const pin = document.createElement("div");
      pin.style.cssText = `position:fixed;left:${x}px;top:${y}px;width:${w}px;height:${h}px;pointer-events:none;z-index:2147483644;border:2px solid #ff453a;background:rgba(255,69,58,0.12);border-radius:4px;`;
      const badge = document.createElement("span");
      badge.textContent = "#" + idx;
      badge.style.cssText =
        "position:absolute;top:-11px;left:-2px;background:#ff453a;color:#fff;font:700 11px/1 system-ui,sans-serif;padding:2px 5px;border-radius:4px;";
      pin.appendChild(badge);
      document.body.appendChild(pin);
      pinnedBoxes.push(pin);
      openPanel();
      statusEl.textContent = isKo
        ? `빨간 박스 #${idx} 표시됨 (${w}×${h}px)`
        : `Annotation #${idx} added (${w}×${h}px)`;
    });
    document.body.appendChild(drawOverlay);
    document.addEventListener("keydown", onDrawKey, true);
  }
  function clearAllPinnedBoxes() {
    while (pinnedBoxes.length) {
      const p = pinnedBoxes.pop();
      if (p && p.parentNode) p.parentNode.removeChild(p);
    }
    state.annotations = [];
  }

  function onGlobalShortcut(ev) {
    if (ev.altKey && ev.shiftKey && String(ev.key || "").toLowerCase() === "b") {
      ev.preventDefault();
      if (state.isOpen) closePanel();
      else openPanel();
    }
  }
  document.addEventListener("keydown", onGlobalShortcut);
  function clearPicker() {
    state.isPicking = false;
    if (highlightBox && highlightBox.parentNode) highlightBox.parentNode.removeChild(highlightBox);
    highlightBox = null;
    document.removeEventListener("mousemove", onPickMove, true);
    document.removeEventListener("click", onPickClick, true);
    document.removeEventListener("keydown", onPickKey, true);
  }
  function onPickMove(ev) {
    if (!state.isPicking || !ev.target || ev.target === hostEl || hostEl.contains(ev.target)) return;
    if (!highlightBox) {
      highlightBox = document.createElement("div");
      highlightBox.style.cssText =
        "position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #ff453a;background:rgba(255,69,58,0.12);border-radius:4px;";
      document.body.appendChild(highlightBox);
    }
    const r = ev.target.getBoundingClientRect();
    highlightBox.style.left = r.left + "px";
    highlightBox.style.top = r.top + "px";
    highlightBox.style.width = r.width + "px";
    highlightBox.style.height = r.height + "px";
  }
  function onPickClick(ev) {
    if (!state.isPicking) return;
    if (ev.target === hostEl || hostEl.contains(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
    state.pickedElement = describeElement(ev.target);
    clearPicker();
    openPanel();
    statusEl.textContent = isKo
      ? `요소 선택됨: ${state.pickedElement.selector}`
      : `Element attached: ${state.pickedElement.selector}`;
  }
  function onPickKey(ev) {
    if (ev.key === "Escape") {
      clearPicker();
      openPanel();
    }
  }

  function render() {
    const bundle = buildBundle(noteEl.value);
    const activeText = state.activeTab === "pw" ? bundle.pw : bundle.md;
    previewEl.textContent = activeText;
    copyBtn.textContent = state.activeTab === "pw" ? T.copyPw : T.copyMd;
    chipsEl.innerHTML = [
      `<span class="rs-chip">${isKo ? "콘솔" : "Errors"}: ${bundle.summary.errors}</span>`,
      `<span class="rs-chip">${isKo ? "실패 API" : "Failed API"}: ${bundle.summary.failedRequests}</span>`,
      `<span class="rs-chip">${isKo ? "클릭" : "Clicks"}: ${bundle.summary.clicks}</span>`,
      ...(state.annotations.length ? [`<span class="rs-chip">✏️ ${state.annotations.length}</span>`] : []),
      ...(bundle.summary.hasPickedElement ? [`<span class="rs-chip">🎯 ${escapeHtml(state.pickedElement.selector)}</span>`] : []),
    ].join("");

    const issueTitle = `[${state.severity.toUpperCase()} · ${state.category.toUpperCase()}] ${sanitize(document.title || location.pathname).slice(0, 56)}`;
    const issueBody = bundle.md.slice(0, 3500);
    if (ghLink && config.repo) {
      ghLink.href = `https://github.com/${config.repo}/issues/new?title=${encodeURIComponent(issueTitle)}&body=${encodeURIComponent(issueBody)}`;
    }
    if (linearLink) {
      linearLink.href = `https://linear.app/new?title=${encodeURIComponent(issueTitle)}&description=${encodeURIComponent(issueBody)}`;
    }
  }

  const WIDGET_FOCUSABLE = 'button:not([disabled]), a[href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function openPanel() {
    state.isOpen = true;
    panel.setAttribute("data-open", "true");
    panel.setAttribute("data-state", "open");
    fab.setAttribute("aria-expanded", "true");
    render();
    closeBtn?.focus?.({ preventScroll: true });
  }
  function closePanel(restoreFocus = true) {
    state.isOpen = false;
    panel.setAttribute("data-open", "false");
    panel.setAttribute("data-state", "closed");
    fab.setAttribute("aria-expanded", "false");
    if (restoreFocus) fab?.focus?.({ preventScroll: true });
  }

  panel.addEventListener("keydown", (event) => {
    if (!state.isOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closePanel(true);
      return;
    }
    if (event.key === "Tab") {
      const focusable = Array.from(panel.querySelectorAll(WIDGET_FOCUSABLE)).filter((el) => !el.hidden);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = shadow.activeElement;
      if (event.shiftKey && current === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && current === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });

  fab.addEventListener("click", () => (state.isOpen ? closePanel(true) : openPanel()));
  closeBtn.addEventListener("click", () => closePanel(true));
  noteEl.addEventListener("input", render);
  if (categoryEl) {
    categoryEl.addEventListener("change", () => {
      state.category = categoryEl.value || "ui";
      render();
    });
  }
  if (severityEl) {
    severityEl.addEventListener("change", () => {
      state.severity = severityEl.value || "normal";
      render();
    });
  }
  if (drawBtn) {
    drawBtn.addEventListener("click", startBoxAnnotation);
  }
  function selectWidgetTab(kind) {
    state.activeTab = kind;
    const isMd = kind === "md";
    tabMd.classList.toggle("active", isMd);
    tabPw.classList.toggle("active", !isMd);
    tabMd.setAttribute("aria-selected", String(isMd));
    tabPw.setAttribute("aria-selected", String(!isMd));
    tabMd.tabIndex = isMd ? 0 : -1;
    tabPw.tabIndex = isMd ? -1 : 0;
    previewEl.setAttribute("aria-labelledby", isMd ? "rsTabMd" : "rsTabPw");
    render();
  }
  tabMd.addEventListener("click", () => selectWidgetTab("md"));
  tabPw.addEventListener("click", () => selectWidgetTab("pw"));
  const tabListEl = shadow.getElementById("rsTabList");
  tabListEl?.addEventListener("keydown", (event) => {
    const tabs = [tabMd, tabPw];
    const idx = tabs.indexOf(shadow.activeElement);
    if (idx < 0) return;
    let nextIdx = -1;
    if (event.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIdx = 0;
    else if (event.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx < 0) return;
    event.preventDefault();
    tabs[nextIdx].focus();
    tabs[nextIdx].click();
  });
  pickBtn.addEventListener("click", () => {
    closePanel(false);
    state.isPicking = true;
    statusEl.textContent = T.pickingHint;
    document.addEventListener("mousemove", onPickMove, true);
    document.addEventListener("click", onPickClick, true);
    document.addEventListener("keydown", onPickKey, true);
  });
  copyBtn.addEventListener("click", async () => {
    const bundle = buildBundle(noteEl.value);
    const out = state.activeTab === "pw" ? bundle.pw : bundle.md;
    try {
      await navigator.clipboard.writeText(out);
      statusEl.textContent = `${T.copied} (${bundle.redactedTotal} ${isKo ? "건 마스킹" : "redacted"})`;
    } catch {
      statusEl.textContent = isKo ? "미리보기 텍스트를 직접 복사해 주세요." : "Select preview text and press Ctrl+C.";
    }
  });
  if (webhookBtn && config.webhook && origFetch) {
    let webhookBusy = false;
    webhookBtn.addEventListener("click", async () => {
      if (webhookBusy) return;
      webhookBusy = true;
      webhookBtn.disabled = true;
      const bundle = buildBundle(noteEl.value);
      statusEl.textContent = isKo ? "전송 중..." : "Sending...";
      try {
        const res = await origFetch(config.webhook, {
          method: "POST",
          ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? { signal: AbortSignal.timeout(10000) }
            : {}),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: "reprosnap-widget",
            version: "0.3.6",
            markdown: bundle.md,
            playwright: bundle.pw,
            summary: bundle.summary,
          }),
        });
        statusEl.textContent = res.ok
          ? (isKo ? "팀 Webhook 전송 완료 ✓" : "Sent to team webhook ✓")
          : `HTTP ${res.status}`;
      } catch {
        statusEl.textContent = isKo ? "Webhook 전송 실패 (CORS/네트워크 확인)" : "Webhook failed (check CORS/network)";
      } finally {
        webhookBusy = false;
        webhookBtn.disabled = false;
      }
    });
  }

  function mount() {
    if (!document.body) {
      document.addEventListener("DOMContentLoaded", mount, { once: true });
      return;
    }
    if (!hostEl.parentNode) document.body.appendChild(hostEl);
  }
  mount();

  globalScope.ReproSnapWidget = {
    __mounted: true,
    version: "0.3.6",
    open: openPanel,
    close: closePanel,
    getBundle: () => buildBundle(noteEl ? noteEl.value : ""),
    sanitize,
    validateRepo,
    validateWebhook,
    destroy: () => {
      clearPicker();
      clearDrawOverlay();
      clearAllPinnedBoxes();
      document.removeEventListener("keydown", onGlobalShortcut);
      if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
      globalScope.removeEventListener("error", onWindowError);
      globalScope.removeEventListener("unhandledrejection", onUnhandledRejection);
      document.removeEventListener("click", onDocClick, true);
      if (origFetch) globalScope.fetch = origFetch;
      console.error = origConsoleError;
      delete globalScope.ReproSnapWidget;
    },
  };
})(typeof window !== "undefined" ? window : globalThis);
