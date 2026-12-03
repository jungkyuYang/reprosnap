# ReproSnap — One-Click Bug Capture to AI Agent & Playwright Repro

**ReproSnap** is a local-first Chrome Manifest V3 extension that captures console errors, failed HTTP requests (`4xx`/`5xx`), and sanitized DOM click trails with **zero AI API token cost**, exporting:

1. **AI-Agent-Ready Markdown Bundle** (paste straight into Claude Code, Cursor, or Codex)
2. **Executable Playwright Reproduction Spec (`.spec.ts`)** generated deterministically from the user's real click trail
3. **Pre-filled GitHub Issue** & **Sanitized JSON Evidence Bundle** (Bearer tokens, JWTs, API keys, emails automatically redacted locally)

## Load Locally in Chrome (30 seconds)
1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right)
3. Click **Load unpacked** and select this folder (`C:\Users\didwj\Desktop\code\personal\reprosnap`)

## Run Automated Tests
```bash
npm test
```
