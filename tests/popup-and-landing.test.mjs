import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const popupHtml = fs.readFileSync(path.join(root, "src/popup/popup.html"), "utf8");
const popupCss = fs.readFileSync(path.join(root, "src/popup/popup.css"), "utf8");
const landingHtml = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");

test("popup exposes all 3 core export CTAs outside <details id=\"more\"> and keeps secondary options inside", () => {
  const detailsIdx = popupHtml.indexOf('<details id="more">');
  assert.ok(detailsIdx > 0, "secondary <details id='more'> must exist");

  const beforeDetails = popupHtml.slice(0, detailsIdx);
  assert.match(beforeDetails, /id="primaryBtn"/, "AI bug report CTA must be above <details>");
  assert.match(beforeDetails, /id="copyPwBtn"/, "Playwright CTA must be above <details>");
  assert.match(beforeDetails, /id="sendAgentBtn"/, "Local agent CTA must be above <details>");
  assert.match(beforeDetails, /id="countChips"/, "event summary chips must be above <details>");

  const afterDetails = popupHtml.slice(detailsIdx);
  assert.match(afterDetails, /id="htmlBtn"/, "HTML download stays in secondary options");
  assert.match(afterDetails, /id="downloadBtn"/, "JSON download stays in secondary options");
  assert.match(afterDetails, /id="openGhBtn"/, "GitHub issue draft stays in secondary options");
});

test("popup CSS supports dark/light themes, 360-420px width, and 44px+ accessible touch targets", () => {
  assert.match(popupCss, /color-scheme:\s*dark light/);
  assert.match(popupCss, /@media \(prefers-color-scheme:\s*light\)/);
  assert.match(popupCss, /body\s*\{[^}]*width:\s*380px/);
  assert.match(popupCss, /min-height:\s*44px/);
  assert.match(popupCss, /:focus-visible/);
});

test("landing page includes SEO/JSON-LD, skip-link, theme/language toggles, and live bug simulator", () => {
  assert.match(landingHtml, /<link rel="canonical" href="https:\/\/jungkyuyang\.github\.io\/reprosnap\/"/);
  assert.match(landingHtml, /property="og:title"/);
  assert.match(landingHtml, /name="twitter:card"/);
  assert.match(landingHtml, /"@type":\s*"SoftwareApplication"/);
  assert.match(landingHtml, /"@type":\s*"FAQPage"/);
  assert.match(landingHtml, /<a[^>]*href="#main"[^>]*class="skip-link"|<a[^>]*class="skip-link"[^>]*href="#main"/);
  assert.match(landingHtml, /id="themeBtn"/);
  assert.match(landingHtml, /id="langBtn"/);
  assert.match(landingHtml, /id="simCrashBtn"/);
  assert.match(landingHtml, /id="copySampleBtn"/);
  assert.match(landingHtml, /id="compare"/);
  assert.match(landingHtml, /Jam\.dev/);

  // Golden Failure Case lock: GitHub Pages serves docs/index.html; it must stay in sync with landing/index.html
  const docsIndexHtml = fs.readFileSync(path.join(root, "docs/index.html"), "utf8");
  assert.equal(docsIndexHtml, landingHtml, "docs/index.html (GitHub Pages) must stay synced with landing/index.html");
  assert.equal(fs.existsSync(path.join(root, "docs/robots.txt")), true, "docs/robots.txt must exist");
  assert.equal(fs.existsSync(path.join(root, "docs/sitemap.xml")), true, "docs/sitemap.xml must exist");
  assert.match(landingHtml, /<link rel="icon" type="image\/svg\+xml" href="assets\/icon\.svg"/);
  assert.match(landingHtml, /property="og:image" content="https:\/\/jungkyuyang\.github\.io\/reprosnap\/assets\/og-card\.png"/);
  assert.equal(fs.existsSync(path.join(root, "docs/assets/icon.svg")), true, "docs/assets/icon.svg must exist");
  assert.equal(fs.existsSync(path.join(root, "docs/assets/og-card.png")), true, "docs/assets/og-card.png must exist");
  assert.equal(fs.existsSync(path.join(root, "assets/icon-32.png")), true, "assets/icon-32.png HiDPI icon must exist");
  assert.equal(fs.existsSync(path.join(root, "assets/action-24.png")), true, "assets/action-24.png toolbar fork must exist");
  assert.equal(fs.existsSync(path.join(root, "assets/action-32.png")), true, "assets/action-32.png toolbar fork must exist");
  assert.equal(fs.existsSync(path.join(root, "docs/BRAND-IDENTITY.md")), true, "docs/BRAND-IDENTITY.md brand spec must exist");
});

test("store metadata follows the published release while the simulator follows the local manifest", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const ver = manifest.version;
  const published = "0.3.5"; // Verified on the Chrome Web Store, 2026-12-17.
  assert.ok(ver, "manifest.json version must exist");
  assert.match(landingHtml, new RegExp(`"softwareVersion":\\s*"${published.replaceAll(".", "\\.")}"`));
  assert.ok(landingHtml.includes(`Chrome Web Store v${published} · Simulator v${ver}`), "EN pill must distinguish installation and simulator");
  assert.ok(landingHtml.includes(`스토어 설치판 v${published} · 시뮬레이터 v${ver}`), "KO pill must distinguish installation and simulator");
  assert.ok(landingHtml.includes(`ReproSnap v${ver}`), "simulator output header must match manifest version");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.ok(readme.includes(`Install%20v${published}`), "README CWS badge must match store version");
  assert.ok(readme.includes(`\`v${ver}\``), "README must identify the source version");
});
