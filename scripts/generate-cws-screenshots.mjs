import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outDir = path.join(rootDir, "assets", "cws");
fs.mkdirSync(outDir, { recursive: true });

const pwUrl = "file:///C:/Users/didwj/Desktop/code/personal/reproweb-agent/node_modules/playwright/index.mjs";
const { chromium } = await import(pwUrl);

const browser = await chromium.launch({ headless: true });

try {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });

  // 1) Hero + Live Bug Simulator triggered (1280x800)
  const page = await ctx.newPage();
  const landingUrl = pathToFileURL(path.join(rootDir, "landing", "index.html")).href;
  await page.goto(landingUrl, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(300);
  await page.locator("#simCrashBtn").click();
  await page.waitForTimeout(250);
  await page.locator("#demo").scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const shot1 = path.join(outDir, "01-live-bug-simulator-1280x800.png");
  await page.screenshot({ path: shot1, fullPage: false });

  // 2) Extension Popup framed inside a 1280x800 CWS showcase canvas
  const popupHtml = fs.readFileSync(path.join(rootDir, "src", "popup", "popup.html"), "utf8");
  const popupCss = fs.readFileSync(path.join(rootDir, "src", "popup", "popup.css"), "utf8");
  const iconB64 = fs.readFileSync(path.join(rootDir, "assets", "icon-48.png")).toString("base64");
  const showcasePage = await ctx.newPage();
  await showcasePage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      body { margin:0; width:1280px; height:800px; display:grid; grid-template-columns:1fr 436px; align-items:center; gap:52px; padding:64px 80px; box-sizing:border-box; background: radial-gradient(circle at 18% 20%, #1d2232 0%, #0b0e16 58%, #06070c 100%); color:#f8fafc; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
      .copy h1 { font-size:46px; line-height:1.12; margin:0 0 18px; letter-spacing:-0.03em; }
      .copy p { font-size:20px; line-height:1.5; color:#b6c0d1; margin:0 0 28px; }
      .pills { display:flex; flex-wrap:wrap; gap:10px; }
      .pill { padding:8px 14px; border-radius:999px; background:rgba(255,255,255,.06); border:1px solid rgba(148,163,184,.3); color:#e2e8f0; font-size:14px; font-weight:600; }
      .frame { background:#0e121b; border:1px solid rgba(255,255,255,.14); border-radius:18px; padding:12px; box-shadow:0 28px 70px rgba(0,0,0,.65); }
      .frame iframe { width:408px; height:490px; border:0; border-radius:12px; background:#ffffff; display:block; }
    </style></head><body>
      <div class="copy">
        <h1>1-Click AI Bug Report<br/>&amp; Playwright Test</h1>
        <p>Capture console errors, failed 4xx/5xx API requests, and user click steps locally. Zero cloud upload, automatic secret redaction.</p>
        <div class="pills">
          <span class="pill">activeTab Minimal Permission</span>
          <span class="pill">Auto Secret Masking</span>
          <span class="pill">Local-First Free Forever</span>
          <span class="pill">Playwright + MCP Ready</span>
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
          .replace('../../assets/icon-48.png', iconDataUrl)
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
    { html: popupHtml, css: popupCss, iconDataUrl: `data:image/png;base64,${iconB64}` },
  );
  await showcasePage.waitForTimeout(200);
  const shot2 = path.join(outDir, "02-popup-one-click-exports-1280x800.png");
  await showcasePage.screenshot({ path: shot2, fullPage: false });

  // 3) Privacy & Pricing Value Ladder (1280x800)
  await page.locator("#pricing").scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  const shot3 = path.join(outDir, "03-privacy-and-pricing-1280x800.png");
  await page.screenshot({ path: shot3, fullPage: false });

  console.log(JSON.stringify({ generated: [shot1, shot2, shot3], viewport: "1280x800" }, null, 2));
} finally {
  await browser.close();
}
