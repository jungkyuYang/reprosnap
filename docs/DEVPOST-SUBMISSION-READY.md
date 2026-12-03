# ReproSnap — Devpost Submission Ready Pack (Open Agentic Web Challenge)

- **Project Name**: `ReproSnap`
- **Tagline (<=60 chars)**: `1-click browser bug to AI Agent prompt & Playwright repro`
- **Live Landing URL**: `https://jungkyuyang.github.io/reprosnap/`
- **Privacy Policy URL**: `https://jungkyuyang.github.io/reprosnap/privacy.html`
- **Public GitHub Repo**: `https://github.com/jungkyuYang/reprosnap`
- **Chrome Web Store ID**: `elponamamiancmkbkmbaobllfbhmjccp` *(submitted, pending review)*
- **Built With**: `chrome-manifest-v3`, `javascript`, `typescript`, `playwright`, `nodejs`, `html5-canvas`, `github-pages`

## 2-Minute Demo Video Shot-by-Shot Script (녹화 10분 컷)
1. **0:00–0:20 (Hook & Problem)**:
   - Screen: Show a web app triggering a real `500 Internal Server Error` + `console.error`.
   - Voice/Caption: *"Developers waste 15–30 minutes reproducing UI bugs and pasting logs into Claude Code or Cursor — and legacy QA tools charge $149/mo just for console logs."*
2. **0:20–0:55 (1-Click Local Capture + Privacy Proof)**:
   - Screen: Click the **ReproSnap** Chrome icon → show live counts (`Console Errors`, `Failed HTTP`, `Steps`), the **click-annotated `<canvas>` screenshot**, and masked `Bearer [REDACTED]` / `[REDACTED_JWT]`.
   - Caption: *"100% local Chrome MV3 MAIN-world hook. Works on strict-CSP sites. Zero AI API token cost."*
3. **0:55–1:35 (Closed-Loop Agentic Web Demo)**:
   - Screen: Click **Send to Local Coding Agent (Bridge)** → terminal shows `.reprosnap/latest/bug-context.md` & `.reprosnap/latest/repro.spec.ts` written instantly → show `Trigger Chain (Click -> POST 500 -> TypeError)` and semantic Playwright locators (`getByRole`, `getByPlaceholder`).
   - Caption: *"Zero-copy bridge drops an executable Playwright repro straight into your repo for Claude Code, Cursor, or Codex."*
4. **1:35–2:00 (Offline Report + Closing)**:
   - Screen: Click **Offline HTML Report** → open the generated standalone `.html` file → end on `https://jungkyuyang.github.io/reprosnap/` + `npm test` (8/8 PASS).
