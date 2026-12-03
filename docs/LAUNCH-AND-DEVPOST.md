# ReproSnap — Chrome Web Store & Devpost Launch Kit

## 1. Chrome Web Store Listing Copy
- **Name**: `ReproSnap — Bug to AI Agent & Playwright Repro`
- **Short Summary (<=132 chars)**:
  `Capture console errors, failed fetch/XHR payloads & click trails locally — export 1-click Claude/Cursor prompts & Playwright specs.`
- **Category**: Developer Tools
- **Privacy Policy URL**: `<YOUR_VERCEL_URL>/privacy.html`
- **Package File**: `dist/reprosnap-v0.3.0.zip`

## 2. Devpost Submission Draft (Open Agentic Web Challenge / Cloud9 x JetBrains)
- **Tagline**: *Zero-copy browser bug capture to AI coding agent & executable Playwright repro — $0 AI API cost, 100% local-first.*
- **Inspiration**: Developers waste 15–30 minutes reproducing UI bugs and pasting scattered console/network logs into Claude Code or Cursor, while legacy QA tools (Marker.io $149/mo, Jam.dev $14/seat) lock console logs behind expensive paywalls and output human prose instead of executable tests.
- **What it does**:
  1. Injects an MV3 native MAIN-world hook on demand (zero `<all_urls>`, strict CSP safe) capturing console errors, `fetch` + `XMLHttpRequest` 4xx/5xx error bodies, and semantic interactions.
  2. Locally redacts Bearer/Basic auth, JWTs, cloud/VCS keys, OAuth hash tokens, and emails.
  3. Deterministically correlates a 2.5s **Causal Trigger Chain** (`Click -> Failed XHR -> Console Error`), renders a click-annotated `<canvas>` screenshot, and generates a semantic Playwright `.spec.ts` (`getByTestId` / `getByRole` / `getByPlaceholder`).
  4. Sends the bundle via the zero-copy local bridge (`127.0.0.1:49210`) directly into `.reprosnap/latest/` so AI coding agents reproduce, patch, and verify regressions in a closed loop.
- **Demo Video Checklist (2 min)**:
  - 0:00–0:20: Trigger a real 500 error + console error on a demo web app
  - 0:20–0:50: Click ReproSnap → show annotated screenshot + causal chain + masked token proof
  - 0:50–1:30: Click **Send to Local Coding Agent (Bridge)** → show `.reprosnap/latest/repro.spec.ts` fail → agent fixes bug → Playwright passes
  - 1:30–2:00: Show offline HTML report export & $0 AI API cost architecture
