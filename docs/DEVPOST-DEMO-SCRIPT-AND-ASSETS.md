# Devpost Open Agentic Web Challenge — 90-Second Demo Script & Asset Pack

- **Hackathon**: Open Agentic Web Challenge (`https://cognizant-agenticweb.devpost.com/`, $10,000 prize pool, deadline `2027-01-11`)
- **Project**: `ReproSnap v0.3.0` (`https://github.com/jungkyuYang/reprosnap`, `https://jungkyuyang.github.io/reprosnap/`)
- **Included Verified Screenshots**:
  - `docs/screenshots/landing-live.png` — Live GitHub Pages landing page (`1280×800`)
  - `docs/screenshots/architecture-diagram.png` — Local-first MV3 capture → sanitizer → deterministic export diagram (`1280×720`)

---

## 90-Second Demo Video Shot List (Screen Recording Guide)

| Time | Scene | On-Screen Action | Narration (EN) |
| :--- | :--- | :--- | :--- |
| **0:00–0:15** | **Problem Hook** | Split screen: broken checkout button + messy DevTools Console/Network | "Every time a web app breaks, developers waste 15 minutes copying console errors, failing XHR payloads, and click steps into Claude Code or Cursor—often leaking JWTs along the way." |
| **0:15–0:35** | **1-Click Capture** | Click ReproSnap icon on a failing page → click trigger → 500 API error fires | "ReproSnap is a 100% local Chrome MV3 extension with zero `<all_urls>` permission. One click injects a strict-CSP-safe MAIN-world hook, correlates the 2.5-second causal click chain with failing fetch/XHR bodies, and annotates the screenshot." |
| **0:35–0:55** | **Privacy & Redaction** | Show `sanitizer.js` redacting Bearer token, JWT, cookie, email | "Before anything leaves the tab, our deterministic local sanitizer strips Bearer tokens, JWTs, cookies, API keys, and emails—at zero AI API cost." |
| **0:55–1:15** | **Zero-Copy Agent Bridge & Playwright** | Click `Send to Local Agent` (`127.0.0.1:49210`) → show `.reprosnap/latest/bug-context.md` and `repro.spec.ts` appearing in repo | "With one click, ReproSnap exports an injection-safe Playwright `.spec.ts` test and writes a clean Markdown bundle straight into `.reprosnap/latest/` via a localhost bridge for Claude Code or Cursor." |
| **1:15–1:30** | **Proof & Close** | Run `npm test` (8/8 pass) + show MIT GitHub repo & GitHub Pages | "ReproSnap is MIT open-source, verified by automated security and bridge tests, and submitted to the Chrome Web Store. Built for the open agentic web." |

---

## Pre-Submission Checklist (Before `2027-01-11`)
- [x] Public MIT GitHub repo (`https://github.com/jungkyuYang/reprosnap`)
- [x] Live landing page & privacy policy (`https://jungkyuyang.github.io/reprosnap/`)
- [x] Chrome Web Store review submitted (`elponamamiancmkbkmbaobllfbhmjccp`)
- [x] Architecture diagram + live landing screenshot (`docs/screenshots/`)
- [ ] Record 90-second screen video following the shot list above (after CWS approval so live install link is included)
- [ ] Submit Devpost entry using `docs/DEVPOST-SUBMISSION-READY.md`
