# ReproSnap — One-Click Bug Capture to AI Agent & Playwright Repro

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20v0.3.0-0f766e?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/reprosnap/elponamamiancmkbkmbaobllfbhmjccp)
[![Live Landing](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-1e293b?style=for-the-badge)](https://jungkyuyang.github.io/reprosnap/)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](./package.json)

**ReproSnap** is a 100% local-first Chrome Manifest V3 extension that captures console errors, failed `fetch`/`XMLHttpRequest` payloads (`4xx`/`5xx`), and sanitized DOM click trails with **$0 AI API token cost**, exporting:

1. **AI-Agent-Ready Markdown Bundle** — paste straight into Claude Code, Cursor, or Codex (or send directly to `.reprosnap/latest/` via the local bridge)
2. **Executable Playwright Reproduction Spec (`.spec.ts`)** — generated deterministically with semantic locators (`getByTestId`, `getByRole`, `getByPlaceholder`)
3. **Pre-filled GitHub Issue & Offline HTML Report** — Bearer/Basic auth, JWTs, cloud/VCS API keys, OAuth hash tokens, and emails automatically redacted locally

![ReproSnap MV3 Architecture](docs/screenshots/architecture-diagram.png)

## Install (1-Click)
- **Chrome Web Store (Recommended)**: [Install ReproSnap from Chrome Web Store](https://chromewebstore.google.com/detail/reprosnap/elponamamiancmkbkmbaobllfbhmjccp)
- **MV3 Architecture Deep Dive**: [How to Turn Any Browser Bug into a Runnable Playwright Test and AI Debug Context](https://trendsbehind.blogspot.com/2026/12/how-to-turn-any-browser-bug-into.html)
- **Local Unpacked (Development)**:
  1. Clone this repository (`git clone https://github.com/jungkyuYang/reprosnap.git`)
  2. Open `chrome://extensions` and enable **Developer mode**
  3. Click **Load unpacked** and select the cloned repository directory

## Local Zero-Copy Bridge (Optional)
Run the local bridge inside your project so 1 click in ReproSnap writes `.reprosnap/latest/bug-context.md` and `.reprosnap/latest/repro.spec.ts` directly for your coding agent:
```bash
node bin/reprosnap-bridge.mjs
```

## Run Automated Tests & Package for CWS
```bash
npm test      # 8/8 unit & security tests (sanitizer, Playwright injection, MV3 manifest, local bridge)
npm run pack  # deterministic POSIX-path Chrome Web Store zip -> dist/reprosnap-v0.3.0.zip
```
