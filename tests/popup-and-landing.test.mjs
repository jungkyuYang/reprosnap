import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const popupHtml = fs.readFileSync(path.join(root, "src/popup/popup.html"), "utf8");
const popupCss = fs.readFileSync(path.join(root, "src/popup/popup.css"), "utf8");
const landingHtml = fs.readFileSync(path.join(root, "landing/index.html"), "utf8");

test("popup exposes all 3 core export CTAs outside <details id=\"more\"> and keeps secondary options inside", () => {
  const detailsIdx = popupHtml.search(/<details\s+id="more"(?=[\s>])/);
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

test("landing page version metadata, pills, simulator header, and README stay synced with live CWS manifest", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  const ver = manifest.version;
  assert.ok(ver, "manifest.json version must exist");
  assert.match(landingHtml, new RegExp(`"softwareVersion":\\s*"${ver.replaceAll(".", "\\.")}"`));
  assert.ok(landingHtml.includes(`v${ver} · 100% Local-First`), "EN pill must match manifest version");
  assert.ok(landingHtml.includes(`v${ver} · 100% 로컬 처리`), "KO pill must match manifest version");
  assert.ok(landingHtml.includes(`ReproSnap v${ver}`), "simulator output header must match manifest version");
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.ok(readme.includes(`Install%20v${ver}`), "README CWS badge must match live store version");
  assert.ok(readme.includes(`\`v${ver}\``), "README live version row must match manifest version");
});

test("simulator conversion CTA bar, Retroactive Rewind FAQ, and README simulator-first funnel stay intact", () => {
  assert.match(landingHtml, /id="simNextStep"/);
  assert.match(landingHtml, /id="simInstallCta"[^>]*chromewebstore\.google\.com\/detail\/reprosnap\/elponamamiancmkbkmbaobllfbhmjccp/);
  assert.match(landingHtml, /id="simStarCta"[^>]*github\.com\/jungkyuYang\/reprosnap/);
  assert.match(landingHtml, /data-i18n="q5"/);
  assert.match(landingHtml, /PerformanceResourceTiming/);
  assert.match(landingHtml, /simInstallCta:/);
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  assert.match(readme, /jungkyuyang\.github\.io\/reprosnap\/#demo/);
  assert.match(readme, /Retroactive Rewind/);
});

test("landing page ships zero-install Paste-Your-Own-Log utility with full 8-pattern local redaction", () => {
  const coreSanitizer = fs.readFileSync(path.join(root, "landing/core/sanitizer.js"), "utf8");
  assert.match(landingHtml, /id="modeDemoBtn"/);
  assert.match(landingHtml, /id="modePasteBtn"/);
  assert.match(landingHtml, /id="pasteLogInput"/);
  assert.match(landingHtml, /id="pasteSampleBtn"/);
  assert.match(landingHtml, /function parsePastedLog\(/);
  assert.match(landingHtml, /REDACTION_PATTERNS[\s\S]*from "\.\/core\/sanitizer\.js"/);
  assert.match(coreSanitizer, /\[REDACTED_CREDS\]/);
  assert.match(coreSanitizer, /\[REDACTED_API_KEY\]/);
  assert.match(coreSanitizer, /\[REDACTED_JWT\]/);
  assert.match(coreSanitizer, /\[REDACTED_EMAIL\]/);
  assert.match(landingHtml, /modePaste:/);
  assert.match(landingHtml, /pasteSampleBtn:/);
});

test("landing page ships B2B Team QA ROI & Privacy Savings calculator with contextual Team Pilot CTA", () => {
  assert.match(landingHtml, /id="roiCalc"/);
  assert.match(landingHtml, /id="roiSeats"/);
  assert.match(landingHtml, /id="roiBugs"/);
  assert.match(landingHtml, /id="roiTool"/);
  assert.match(landingHtml, /id="roiAnnualSaaS"/);
  assert.match(landingHtml, /id="roiHoursMo"/);
  assert.match(landingHtml, /id="teamPilotCta"/);
  assert.match(landingHtml, /function renderRoi\(/);
  assert.match(landingHtml, /Team Pilot Inquiry/);
  assert.match(landingHtml, /roiTitle:/);
});
