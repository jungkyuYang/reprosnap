import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "assets", "cws");
fs.mkdirSync(outDir, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

function startStaticServer(dir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanPath = (req.url || "/").split("?")[0];
      const rel = cleanPath === "/" ? "index.html" : cleanPath.replace(/^\/+/, "");
      const filePath = path.join(dir, rel);
      if (!filePath.startsWith(dir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

const pwUrl = "file:///C:/Users/didwj/Desktop/code/personal/reproweb-agent/node_modules/playwright/index.mjs";
const { chromium } = await import(pwUrl);

const icon128B64 = fs.readFileSync(path.join(rootDir, "assets", "icon-128.png")).toString("base64");
const icon48B64 = fs.readFileSync(path.join(rootDir, "assets", "icon-48.png")).toString("base64");
const icon128Url = `data:image/png;base64,${icon128B64}`;
const icon48Url = `data:image/png;base64,${icon48B64}`;

const BASE_CARD_CSS = `
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: radial-gradient(circle at 16% 18%, #1d2538 0%, #0b0f18 58%, #06080e 100%);
    color: #f8fafc;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .badge {
    display: inline-flex; align-items: center; gap: 8px;
    padding: 7px 14px; border-radius: 999px;
    background: rgba(56, 189, 248, 0.14); border: 1px solid rgba(56, 189, 248, 0.42);
    color: #7dd3fc; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  }
  .badge.green {
    background: rgba(52, 211, 153, 0.14); border-color: rgba(52, 211, 153, 0.42); color: #6ee7b7;
  }
  .h1 { font-size: 44px; line-height: 1.12; margin: 16px 0 14px; letter-spacing: -0.03em; font-weight: 800; }
  .sub { font-size: 19px; line-height: 1.5; color: #cbd5e1; margin: 0 0 24px; }
  .pills { display: flex; flex-wrap: wrap; gap: 10px; }
  .pill {
    padding: 8px 14px; border-radius: 999px;
    background: rgba(255, 255, 255, 0.06); border: 1px solid rgba(148, 163, 184, 0.3);
    color: #e2e8f0; font-size: 14px; font-weight: 600;
  }
  .panel {
    background: #0f1420; border: 1px solid rgba(148, 163, 184, 0.24);
    border-radius: 18px; padding: 22px; box-shadow: 0 28px 70px rgba(0, 0, 0, 0.62);
  }
  .code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 13.5px; line-height: 1.55; color: #e2e8f0;
    background: #090d16; border: 1px solid rgba(148, 163, 184, 0.2);
    border-radius: 12px; padding: 16px; margin: 0; white-space: pre-wrap;
  }
  .redacted { color: #34d399; font-weight: 700; }
  .err { color: #fb7185; font-weight: 700; }
  .kw { color: #38bdf8; font-weight: 700; }
`;

const browser = await chromium.launch({ headless: true });
const staticSrv = await startStaticServer(path.join(rootDir, "landing"));

try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });

  // 1) Live Bug Simulator via local HTTP server so ES modules execute cleanly (1280x800)
  const page = await ctx.newPage();
  await page.goto(staticSrv.url, { waitUntil: "networkidle" });
  await page.waitForTimeout(300);
  await page.locator("#simCrashBtn").click();
  await page.waitForTimeout(350);
  await page.evaluate(() => {
    const el = document.getElementById("demo");
    if (el) el.scrollIntoView({ block: "start", behavior: "instant" });
    window.scrollBy(0, -16);
  });
  await page.waitForTimeout(200);
  const shot1 = path.join(outDir, "01-live-bug-simulator-1280x800.png");
  await page.screenshot({ path: shot1, fullPage: false });

  // 2) Extension Popup Showcase (1280x800)
  const popupHtml = fs.readFileSync(path.join(rootDir, "src", "popup", "popup.html"), "utf8");
  const popupCss = fs.readFileSync(path.join(rootDir, "src", "popup", "popup.css"), "utf8");
  const showcasePage = await ctx.newPage();
  await showcasePage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:1280px; height:800px; display:grid; grid-template-columns:1fr 436px; align-items:center; gap:52px; padding:64px 80px; }
      .frame { background:#0e121b; border:1px solid rgba(255,255,255,.14); border-radius:18px; padding:12px; box-shadow:0 28px 70px rgba(0,0,0,.65); }
      .frame iframe { width:408px; height:490px; border:0; border-radius:12px; background:#ffffff; display:block; }
    </style></head><body>
      <div>
        <span class="badge">Chrome MV3 · ~53 KiB · 100% Local</span>
        <h1 class="h1">1-Click AI Bug Report<br/>&amp; Playwright Repro</h1>
        <p class="sub">Capture console errors, failed 4xx/5xx API payloads, and click trails locally. Zero cloud upload, automatic secret redaction.</p>
        <div class="pills">
          <span class="pill">activeTab Minimal Permission</span>
          <span class="pill">Auto Secret Redaction</span>
          <span class="pill">Playwright + Local MCP</span>
          <span class="pill">MIT Free Forever</span>
        </div>
      </div>
      <div class="frame"><iframe id="popupFrame"></iframe></div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  await showcasePage.evaluate(
    ({ html, css, iconDataUrl }) => {
      const iframe = document.getElementById("popupFrame");
      const doc = iframe.contentDocument;
      doc.open();
      doc.write(
        html
          .replace('<link rel="stylesheet" href="popup.css" />', `<style>${css}</style>`)
          .replace("../../assets/icon-48.png", iconDataUrl)
          .replace('<script type="module" src="popup.js"></script>', ""),
      );
      doc.close();
      doc.body.dataset.state = "ready";
      const setText = (id, text) => { const el = doc.getElementById(id); if (el) el.textContent = text; };
      const show = (id) => { const el = doc.getElementById(id); if (el) el.hidden = false; };
      setText("statePill", "Captured");
      setText("heading", "Bug captured — ready to export");
      setText("hint", "POST /api/v1/checkout returned 500 after clicking Pay Now.");
      show("summaryBar");
      const chips = doc.getElementById("countChips");
      if (chips) {
        chips.innerHTML =
          '<span class="chip alert">1 error</span><span class="chip alert">1 failed API</span><span class="chip">3 steps</span>';
      }
      show("noteField");
      show("coreExports");
      show("reportOptions");
      setText("status", "Secrets redacted locally: JWT, Bearer token, email.");
      ["primaryBtn", "copyPwBtn", "sendAgentBtn"].forEach((id) => {
        const el = doc.getElementById(id);
        if (el) el.disabled = false;
      });
    },
    { html: popupHtml, css: popupCss, iconDataUrl: icon48Url },
  );
  await showcasePage.waitForTimeout(200);
  const shot2 = path.join(outDir, "02-popup-one-click-exports-1280x800.png");
  await showcasePage.screenshot({ path: shot2, fullPage: false });

  // 3) Local .har Sanitizer + cURL / Copy-as-fetch + GraphQL 200 (1280x800)
  const harPage = await ctx.newPage();
  await harPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:1280px; height:800px; padding:56px 72px; display:flex; flex-direction:column; justify-content:center; gap:26px; }
      .grid { display:grid; grid-template-columns:1fr 1fr; gap:24px; }
      .panel-title { font-size:15px; font-weight:700; color:#94a3b8; margin:0 0 12px; display:flex; justify-content:space-between; }
      .stat-row { display:grid; grid-template-columns:repeat(3,1fr); gap:14px; margin-top:14px; }
      .stat { background:#090d16; border:1px solid rgba(52,211,153,0.3); border-radius:12px; padding:12px 14px; }
      .stat strong { display:block; font-size:22px; color:#34d399; }
      .stat span { font-size:12.5px; color:#94a3b8; }
    </style></head><body>
      <div>
        <span class="badge green">Local .har Sanitizer · cURL · Copy as fetch</span>
        <h1 class="h1">Scrub DevTools .har &amp; GraphQL Traces Locally</h1>
        <p class="sub">Drop up to 10 MB .har files or paste cURL / Copy as fetch. Auto-redacts Cookie, Authorization, JWT &amp; API keys in ~1ms — zero bytes leave your browser.</p>
      </div>
      <div class="grid">
        <div class="panel">
          <div class="panel-title"><span>RAW INPUT (DevTools .har / cURL)</span><span class="err">4 Secrets + 2 Failures</span></div>
          <pre class="code">POST https://api.acme.dev/graphql
Authorization: <span class="err">Bearer eyJhbGciOiJIUzI1NiJ9.live_secret</span>
Cookie: <span class="err">session_id=prod_98a7f6; csrf=k91x</span>
X-Api-Key: <span class="err">sk-proj-live9876543210abcdef</span>

→ HTTP 200 { "errors": [{ "message": "INSUFFICIENT_SCOPE" }] }
→ POST /api/checkout → <span class="err">HTTP 502 Bad Gateway</span></pre>
        </div>
        <div class="panel">
          <div class="panel-title"><span>SCRUBBED OUTPUT (Clean .har + Audit Log)</span><span class="redacted">0 Leaks · Verified</span></div>
          <pre class="code">POST https://api.acme.dev/graphql
Authorization: <span class="redacted">[REDACTED_BEARER]</span>
Cookie: <span class="redacted">[REDACTED_COOKIE]</span>
X-Api-Key: <span class="redacted">[REDACTED_API_KEY]</span>

✓ Detected HTTP 502 + HTTP 200 GraphQL Error
✓ Download <span class="kw">reprosnap-sanitized.har</span> (~1ms local)</pre>
          <div class="stat-row">
            <div class="stat"><strong>0 bytes</strong><span>External upload</span></div>
            <div class="stat"><strong>8+ rules</strong><span>KR PII · Fintech · Auth</span></div>
            <div class="stat"><strong>~200 tok</strong><span>Compressed AI prompt</span></div>
          </div>
        </div>
      </div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  const shot3 = path.join(outDir, "03-har-curl-sanitizer-1280x800.png");
  await harPage.screenshot({ path: shot3, fullPage: false });

  // 4) Multi-Framework Exports Hub: Playwright, Cypress, Postman v2.1, CI Workflow (1280x800)
  const exportPage = await ctx.newPage();
  await exportPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:1280px; height:800px; padding:52px 72px; display:flex; flex-direction:column; justify-content:center; gap:24px; }
      .cards { display:grid; grid-template-columns:1fr 1fr; gap:20px; }
      .card-head { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }
      .card-head strong { font-size:17px; color:#f8fafc; }
      .tag { font-size:12px; font-weight:700; padding:4px 10px; border-radius:999px; background:rgba(56,189,248,0.16); color:#7dd3fc; }
    </style></head><body>
      <div>
        <span class="badge">Deterministic Exports · $0 AI Token Cost</span>
        <h1 class="h1">One Capture → Four Production Formats</h1>
        <p class="sub">Export clean Playwright, Cypress, Postman Collection v2.1, and GitHub Actions CI workflows directly from captured failures.</p>
      </div>
      <div class="cards">
        <div class="panel">
          <div class="card-head"><strong>Playwright Repro Spec</strong><span class="tag">.spec.ts</span></div>
          <pre class="code"><span class="kw">test</span>("repro checkout 502", async ({ page }) =&gt; {
  await page.getByRole("button", { name: "Pay" }).click();
  const res = await page.request.post("/api/checkout");
  expect(res.status()).toBeLessThan(400);
});</pre>
        </div>
        <div class="panel">
          <div class="card-head"><strong>Cypress Test (Headers + Body)</strong><span class="tag">.cy.ts</span></div>
          <pre class="code"><span class="kw">cy.request</span>({
  method: "POST", url: "/api/checkout",
  headers: { "content-type": "application/json" },
  body: { sku: "pro-plan" }
}).its("status").should("be.lt", 400);</pre>
        </div>
        <div class="panel">
          <div class="card-head"><strong>Multi-HAR Postman Collection</strong><span class="tag">v2.1 .json</span></div>
          <pre class="code">{ "info": { "name": "ReproSnap Failures",
    "schema": "collection/v2.1.0/collection.json" },
  "item": [ /* 2 sanitized failing requests */ ] }</pre>
        </div>
        <div class="panel">
          <div class="card-head"><strong>GitHub Actions CI + AI Prompt</strong><span class="tag">.yml + .md</span></div>
          <pre class="code">jobs:
  repro:
    runs-on: ubuntu-latest
    steps: [checkout, npm ci, npx playwright test]</pre>
        </div>
      </div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  const shot4 = path.join(outDir, "04-multi-framework-exports-1280x800.png");
  await exportPage.screenshot({ path: shot4, fullPage: false });

  // 5) Zero-Leak Privacy, Minimal Permissions & Open-Source Trust (1280x800)
  const privacyPage = await ctx.newPage();
  await privacyPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:1280px; height:800px; padding:56px 72px; display:flex; flex-direction:column; justify-content:center; gap:26px; }
      .cols { display:grid; grid-template-columns:1.15fr 0.85fr; gap:24px; align-items:stretch; }
      .check-list { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:14px; }
      .check-list li {
        background:#090d16; border:1px solid rgba(148,163,184,0.22); border-radius:12px;
        padding:14px 16px; font-size:16px; line-height:1.45; color:#e2e8f0;
      }
      .check-list li strong { color:#34d399; display:block; margin-bottom:2px; font-size:16px; }
      .trust-box { display:flex; flex-direction:column; justify-content:space-between; gap:16px; }
      .brand-row { display:flex; align-items:center; gap:16px; }
      .brand-row img { width:64px; height:64px; border-radius:14px; }
      .metric { background:#090d16; border:1px solid rgba(56,189,248,0.3); border-radius:12px; padding:16px; }
      .metric strong { font-size:28px; color:#7dd3fc; display:block; }
      .metric span { font-size:14px; color:#cbd5e1; }
    </style></head><body>
      <div>
        <span class="badge green">Zero-Leak Architecture · MIT Open Source</span>
        <h1 class="h1">Minimal Permissions. Zero Cloud Upload.</h1>
        <p class="sub">Built for teams that cannot send staging cookies, tokens, or customer data to third-party bug-recording servers.</p>
      </div>
      <div class="cols">
        <div class="panel">
          <ul class="check-list">
            <li><strong>No &lt;all_urls&gt; Host Access</strong>Only uses activeTab, scripting, and storage — runs strictly when you click the icon.</li>
            <li><strong>Itemized Zero-Leak Redaction Audit</strong>Every scrubbed Bearer token, Cookie, JWT, AWS/GitHub/OpenAI key, and email is counted locally.</li>
            <li><strong>Strict CSP Compatible</strong>Works cleanly on GitHub, Stripe, Notion, and enterprise apps without injecting external scripts.</li>
            <li><strong>Transparent MIT Source + Local MCP</strong>Audit every line on GitHub or connect directly to Claude Code / Cursor via local stdio MCP.</li>
          </ul>
        </div>
        <div class="panel trust-box">
          <div class="brand-row">
            <img src="${icon128Url}" alt="ReproSnap" />
            <div>
              <div style="font-size:24px;font-weight:800;">ReproSnap</div>
              <div style="font-size:14px;color:#94a3b8;">Local-First Free Forever · EN / KO / JA</div>
            </div>
          </div>
          <div class="metric"><strong>~53 KiB</strong><span>Zero-bloat MV3 bundle with zero runtime dependencies</span></div>
          <div class="metric"><strong>$0 / mo</strong><span>Core local capture, sanitizer &amp; all 4 framework exports</span></div>
        </div>
      </div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  const shot5 = path.join(outDir, "05-zero-leak-privacy-1280x800.png");
  await privacyPage.screenshot({ path: shot5, fullPage: false });

  // 6) Small Promo Tile (440x280)
  const smallCtx = await browser.newContext({ viewport: { width: 440, height: 280 }, deviceScaleFactor: 1 });
  const smallPage = await smallCtx.newPage();
  await smallPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:440px; height:280px; padding:26px 28px; display:flex; flex-direction:column; justify-content:space-between; }
      .top { display:flex; align-items:center; gap:14px; }
      .top img { width:54px; height:54px; border-radius:12px; box-shadow:0 8px 24px rgba(0,0,0,0.45); }
      .name { font-size:24px; font-weight:800; letter-spacing:-0.02em; }
      .sub-name { font-size:12.5px; color:#7dd3fc; font-weight:700; text-transform:uppercase; letter-spacing:0.05em; }
      .headline { font-size:22px; font-weight:800; line-height:1.22; letter-spacing:-0.02em; margin:0; }
      .chips { display:flex; gap:6px; flex-wrap:wrap; }
      .chip { font-size:11.5px; font-weight:700; padding:5px 9px; border-radius:999px; background:rgba(52,211,153,0.16); border:1px solid rgba(52,211,153,0.4); color:#6ee7b7; }
    </style></head><body>
      <div class="top">
        <img src="${icon128Url}" alt="ReproSnap" />
        <div>
          <div class="sub-name">100% Local · MIT</div>
          <div class="name">ReproSnap</div>
        </div>
      </div>
      <p class="headline">HAR &amp; Browser Bugs →<br/>Playwright + AI Prompts</p>
      <div class="chips">
        <span class="chip">Auto Secret Mask</span>
        <span class="chip">Playwright · Cypress</span>
        <span class="chip">No &lt;all_urls&gt;</span>
      </div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  const smallPromo = path.join(outDir, "small-promo-440x280.png");
  await smallPage.screenshot({ path: smallPromo, fullPage: false });
  await smallCtx.close();

  // 7) Marquee Promo Tile (1400x560 — Required for Featured / Editors' Choice)
  const marqueeCtx = await browser.newContext({ viewport: { width: 1400, height: 560 }, deviceScaleFactor: 1 });
  const marqueePage = await marqueeCtx.newPage();
  await marqueePage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      ${BASE_CARD_CSS}
      body { width:1400px; height:560px; padding:56px 76px; display:grid; grid-template-columns:1.15fr 0.85fr; align-items:center; gap:52px; }
      .brand { display:flex; align-items:center; gap:18px; margin-bottom:20px; }
      .brand img { width:68px; height:68px; border-radius:16px; box-shadow:0 12px 30px rgba(0,0,0,0.5); }
      .brand-title { font-size:28px; font-weight:800; letter-spacing:-0.02em; }
      .brand-meta { font-size:14px; color:#7dd3fc; font-weight:700; letter-spacing:0.05em; text-transform:uppercase; }
      .title { font-size:50px; line-height:1.1; font-weight:800; letter-spacing:-0.03em; margin:0 0 18px; }
      .desc { font-size:20px; line-height:1.45; color:#cbd5e1; margin:0 0 26px; }
      .mini-grid { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-top:14px; }
      .mini { background:#090d16; border:1px solid rgba(148,163,184,0.25); border-radius:12px; padding:14px 16px; }
      .mini strong { display:block; font-size:15px; color:#34d399; margin-bottom:4px; }
      .mini span { font-size:13px; color:#cbd5e1; }
    </style></head><body>
      <div>
        <div class="brand">
          <img src="${icon128Url}" alt="ReproSnap" />
          <div>
            <div class="brand-meta">Chrome MV3 · Zero Cloud Upload · MIT Open Source</div>
            <div class="brand-title">ReproSnap</div>
          </div>
        </div>
        <h1 class="title">Turn Browser Bugs &amp; .har<br/>Into Clean AI &amp; Test Repros</h1>
        <p class="desc">Auto-redact secrets locally and export Playwright, Cypress, Postman v2.1 &amp; ~200-token Claude Code / Cursor prompts in 1 click.</p>
        <div class="pills">
          <span class="pill">Zero &lt;all_urls&gt;</span>
          <span class="pill">Local .har Sanitizer</span>
          <span class="pill">Playwright · Cypress · Postman</span>
          <span class="pill">EN / KO / JA</span>
        </div>
      </div>
      <div class="panel">
        <pre class="code"><span class="kw">$ ReproSnap Capture</span>  (100% local · 0 bytes uploaded)
<span class="err">✗ POST /api/checkout → 502</span>  +  <span class="err">GraphQL 200 error</span>
✓ Redacted: <span class="redacted">Bearer JWT · Cookie · API Key · Email</span>
✓ Ready: <span class="kw">repro.spec.ts</span> · <span class="kw">repro.cy.ts</span> · <span class="kw">postman.json</span></pre>
        <div class="mini-grid">
          <div class="mini"><strong>~53 KiB Bundle</strong><span>Instant MV3 load, zero bloat</span></div>
          <div class="mini"><strong>$0 AI Token Cost</strong><span>Deterministic causal chain</span></div>
        </div>
      </div>
    </body></html>`,
    { waitUntil: "domcontentloaded" },
  );
  const marqueePromo = path.join(outDir, "marquee-promo-1400x560.png");
  await marqueePage.screenshot({ path: marqueePromo, fullPage: false });
  await marqueeCtx.close();

  // Remove obsolete pricing screenshot if present
  const oldShot3 = path.join(outDir, "03-privacy-and-pricing-1280x800.png");
  if (fs.existsSync(oldShot3)) fs.unlinkSync(oldShot3);

  console.log(
    JSON.stringify(
      {
        generated: [shot1, shot2, shot3, shot4, shot5, smallPromo, marqueePromo],
      },
      null,
      2,
    ),
  );
} finally {
  staticSrv.server.close();
  await browser.close();
}
