import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const assetsDir = path.join(rootDir, "assets");
const docsAssetsDir = path.join(rootDir, "docs", "assets");
const cwsDir = path.join(assetsDir, "cws");
fs.mkdirSync(docsAssetsDir, { recursive: true });
fs.mkdirSync(cwsDir, { recursive: true });

const pwUrl = "file:///C:/Users/didwj/Desktop/code/personal/reproweb-agent/node_modules/playwright/index.mjs";
const { chromium } = await import(pwUrl);

const icon128Svg = fs.readFileSync(path.join(assetsDir, "icon.svg"), "utf8");
const icon16Svg = fs.readFileSync(path.join(assetsDir, "icon-16.svg"), "utf8");

const browser = await chromium.launch({ headless: true });

async function renderSvgToPng(svgMarkup, size, outPath, { opaqueBg = null } = {}) {
  const ctx = await browser.newContext({
    viewport: { width: size, height: size },
    deviceScaleFactor: 1,
  });
  try {
    const page = await ctx.newPage();
    const bgCss = opaqueBg ? `background:${opaqueBg};` : "background:transparent;";
    await page.setContent(
      `<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;padding:0;width:${size}px;height:${size}px;overflow:hidden;${bgCss}}
        svg{display:block;width:${size}px;height:${size}px;}
      </style></head><body>${svgMarkup}</body></html>`,
      { waitUntil: "load" },
    );
    await page.screenshot({ path: outPath, omitBackground: !opaqueBg });
  } finally {
    await ctx.close();
  }
}

try {
  // 1. Dedicated Chrome Toolbar micro-legibility fork (action.default_icon)
  await renderSvgToPng(icon16Svg, 16, path.join(assetsDir, "icon-16.png"));
  await renderSvgToPng(icon16Svg, 24, path.join(assetsDir, "action-24.png"));
  await renderSvgToPng(icon16Svg, 32, path.join(assetsDir, "action-32.png"));

  // 2. Full Chrono Shutter hardware emblem (manifest.icons + CWS)
  await renderSvgToPng(icon128Svg, 32, path.join(assetsDir, "icon-32.png"));
  await renderSvgToPng(icon128Svg, 48, path.join(assetsDir, "icon-48.png"));
  await renderSvgToPng(icon128Svg, 128, path.join(assetsDir, "icon-128.png"));

  // Full-bleed RGB (no outer box) for opaque-only store/social contexts
  const fullBleedSvg = icon128Svg
    .replace('viewBox="0 0 128 128"', 'viewBox="8 8 112 112"')
    .replace('<use href="#rsSquircle" fill="url(#rsBase)"/>', '<rect x="8" y="8" width="112" height="112" fill="url(#rsBase)"/>')
    .replace('<use href="#rsSquircle" stroke="url(#rsRim)" stroke-width="1.6"/>', "");
  await renderSvgToPng(fullBleedSvg, 128, path.join(assetsDir, "icon-128-rgb.png"), { opaqueBg: "#0A0C12" });

  // Copy vector & PNG icons to docs/assets/ for GitHub Pages favicon & social previews
  fs.copyFileSync(path.join(assetsDir, "icon.svg"), path.join(docsAssetsDir, "icon.svg"));
  fs.copyFileSync(path.join(assetsDir, "icon-48.png"), path.join(docsAssetsDir, "icon-48.png"));
  fs.copyFileSync(path.join(assetsDir, "icon-128.png"), path.join(docsAssetsDir, "icon-128.png"));

  // 3. Render 1200x630 Obsidian Hardware OG Card (GitHub Pages / LinkedIn / X / Slack)
  const ogCtx = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const ogPage = await ogCtx.newPage();
  const iconInline = icon128Svg.replace(/width="128"\s+height="128"/, 'width="84" height="84"');
  await ogPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{
        width:1200px;height:630px;overflow:hidden;
        background:radial-gradient(circle at 14% 12%, #1d2232 0%, #0d1018 48%, #06070c 100%);
        color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,system-ui,sans-serif;
        display:grid;grid-template-columns:1.12fr 0.88fr;gap:42px;align-items:center;padding:56px 64px;
        position:relative;
      }
      .grid-bg{
        position:absolute;inset:0;pointer-events:none;opacity:.11;
        background-image:linear-gradient(to right, rgba(148,163,184,.25) 1px, transparent 1px),
                         linear-gradient(to bottom, rgba(148,163,184,.25) 1px, transparent 1px);
        background-size:44px 44px;
      }
      .glow{
        position:absolute;left:-80px;top:-80px;width:440px;height:440px;border-radius:999px;pointer-events:none;
        background:radial-gradient(circle, rgba(255,69,58,.14) 0%, rgba(255,69,58,0) 68%);
      }
      .left{position:relative;z-index:1;display:flex;flex-direction:column;gap:20px;}
      .brand{display:flex;align-items:center;gap:16px;}
      .brand-meta{display:flex;flex-direction:column;gap:4px;}
      .brand-name{font-size:34px;font-weight:800;letter-spacing:-0.04em;color:#ffffff;}
      .brand-name span{font-weight:500;color:#cbd5e1;}
      .brand-name i{font-style:normal;color:#ff453a;}
      .brand-sub{font-size:14.5px;font-weight:600;color:#94a3b8;letter-spacing:0.01em;}
      h1{font-size:41px;line-height:1.15;letter-spacing:-0.035em;font-weight:800;color:#f8fafc;}
      h1 em{font-style:normal;color:#ffffff;border-bottom:3px solid #ff453a;padding-bottom:2px;}
      .desc{font-size:18px;line-height:1.52;color:#b6c0d1;max-width:560px;}
      .pills{display:flex;flex-wrap:nowrap;gap:8px;margin-top:6px;}
      .pill{
        padding:7px 12px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;
        background:rgba(255,255,255,.06);border:1px solid rgba(148,163,184,.28);color:#e2e8f0;
      }
      .pill.ok{background:rgba(22,163,74,.14);border-color:rgba(74,222,128,.38);color:#bbf7d0;}
      .right{
        position:relative;z-index:1;background:#0e121b;border:1px solid rgba(255,255,255,.12);
        border-radius:18px;padding:20px;box-shadow:0 28px 70px rgba(0,0,0,.68);
        display:flex;flex-direction:column;gap:14px;
      }
      .win-bar{display:flex;align-items:center;justify-content:space-between;padding-bottom:12px;border-bottom:1px solid #1e2433;}
      .dots{display:flex;gap:7px;}
      .dots span{width:10px;height:10px;border-radius:999px;}
      .dots span:nth-child(1){background:#ff453a;}
      .dots span:nth-child(2){background:#f59e0b;}
      .dots span:nth-child(3){background:#22c55e;}
      .badge-live{font-size:12px;font-weight:700;color:#86efac;background:#052e16;border:1px solid #16a34a;padding:3px 10px;border-radius:999px;}
      .chips{display:flex;gap:8px;flex-wrap:wrap;}
      .chip{font-size:12.5px;font-weight:700;padding:4px 10px;border-radius:999px;background:#161d2e;border:1px solid #334155;color:#e2e8f0;}
      .chip.err{background:rgba(255,69,58,.16);border-color:rgba(255,69,58,.45);color:#fecaca;}
      pre{
        background:#05070c;border:1px solid #1e2433;border-radius:12px;padding:16px;
        font-family:'Cascadia Code','Consolas',monospace;font-size:13.5px;line-height:1.58;color:#e2e8f0;
      }
      .k{color:#93c5fd;} .s{color:#86efac;} .r{color:#fda4af;} .c{color:#64748b;}
      .foot{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#94a3b8;padding-top:4px;}
    </style></head><body>
      <div class="grid-bg"></div>
      <div class="glow"></div>
      <div class="left">
        <div class="brand">
          ${iconInline}
          <div class="brand-meta">
            <span class="brand-name">Repro<span>Snap</span><i>.</i></span>
            <span class="brand-sub">Chrome MV3 · Retroactive Rewind · Local-First</span>
          </div>
        </div>
        <h1>1-Click Browser Bug to<br/><em>AI Agent</em> &amp; Playwright.</h1>
        <p class="desc">Capture console errors, failed fetch/XHR payloads, and click trails locally — with automatic secret redaction and $0 AI token cost.</p>
        <div class="pills">
          <span class="pill ok">100% Local · Auto-Redacted</span>
          <span class="pill">Playwright .spec.ts</span>
          <span class="pill">activeTab Only</span>
        </div>
      </div>
      <div class="right">
        <div class="win-bar">
          <div class="dots"><span></span><span></span><span></span></div>
          <span class="badge-live">● Rewind Captured</span>
        </div>
        <div class="chips">
          <span class="chip err">1 Console Error</span>
          <span class="chip err">POST /checkout 500</span>
          <span class="chip">3 Click Steps</span>
        </div>
        <pre><span class="c">// Auto-generated Playwright spec ($0 AI tokens)</span>
<span class="k">test</span>(<span class="s">'repro checkout 500'</span>, <span class="k">async</span> ({ page }) =&gt; {
  <span class="k">await</span> page.goto(<span class="s">'https://app.example/cart'</span>);
  <span class="k">await</span> page.getByRole(<span class="s">'button'</span>, { name: <span class="s">'Pay Now'</span> }).click();
  <span class="c">// Redacted: Bearer [REDACTED_TOKEN]</span>
  <span class="r">expect(res.status()).toBeLessThan(500);</span>
});</pre>
        <div class="foot"><span>0 runtime deps · 0.13 ms redaction p50</span><span>Chrome Web Store</span></div>
      </div>
    </body></html>`,
    { waitUntil: "load" },
  );
  await ogPage.screenshot({ path: path.join(assetsDir, "og-card.png") });
  fs.copyFileSync(path.join(assetsDir, "og-card.png"), path.join(docsAssetsDir, "og-card.png"));
  await ogCtx.close();

  // 4. Render 440x280 Chrome Web Store Small Promo Tile (Obsidian Hardware)
  const promoCtx = await browser.newContext({ viewport: { width: 440, height: 280 }, deviceScaleFactor: 1 });
  const promoPage = await promoCtx.newPage();
  const iconPromo = icon128Svg.replace(/width="128"\s+height="128"/, 'width="74" height="74"');
  await promoPage.setContent(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
      *{box-sizing:border-box;margin:0;padding:0;}
      body{
        width:440px;height:280px;overflow:hidden;
        background:radial-gradient(circle at 22% 18%, #1f2536 0%, #0d1018 55%, #06070c 100%);
        color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,system-ui,sans-serif;
        display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;gap:14px;padding:24px;
      }
      .row{display:flex;align-items:center;gap:13px;}
      .title{font-size:30px;font-weight:800;letter-spacing:-0.04em;}
      .title span{font-weight:500;color:#cbd5e1;}
      .title i{font-style:normal;color:#ff453a;}
      .sub{font-size:15px;color:#b6c0d1;line-height:1.42;max-width:360px;}
      .tags{display:flex;gap:8px;flex-wrap:wrap;justify-content:center;}
      .tag{font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid rgba(148,163,184,.3);color:#e2e8f0;}
    </style></head><body>
      <div class="row">${iconPromo}<span class="title">Repro<span>Snap</span><i>.</i></span></div>
      <p class="sub">1-Click Browser Bug to AI Agent &amp; Playwright Repro</p>
      <div class="tags"><span class="tag">100% Local</span><span class="tag">Retroactive Rewind</span><span class="tag">$0 AI Cost</span></div>
    </body></html>`,
    { waitUntil: "load" },
  );
  await promoPage.screenshot({ path: path.join(cwsDir, "small-promo-440x280.png") });
  await promoCtx.close();

  for (const f of ["icon-16.png", "action-24.png", "action-32.png", "icon-32.png", "icon-48.png", "icon-128.png", "icon-128-rgb.png", "og-card.png"]) {
    const p = path.join(assetsDir, f);
    console.log(f.padEnd(18), fs.statSync(p).size, "bytes");
  }
} finally {
  await browser.close();
}
