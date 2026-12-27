# ReproSnap — One-Click Bug Capture to AI Agent & Playwright Repro

[![Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20v0.3.6-0f766e?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/reprosnap/elponamamiancmkbkmbaobllfbhmjccp)
[![CI](https://github.com/jungkyuYang/reprosnap/actions/workflows/ci.yml/badge.svg)](https://github.com/jungkyuYang/reprosnap/actions/workflows/ci.yml)
[![Live Landing](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-1e293b?style=for-the-badge)](https://jungkyuyang.github.io/reprosnap/)
[![Zero Dependencies](https://img.shields.io/badge/Runtime%20Deps-0%20(51.4%20KiB%20CWS%20Zip)-2563eb?style=for-the-badge)](./package.json)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue?style=for-the-badge)](./package.json)

**ReproSnap** is a 100% local-first Chrome Manifest V3 extension + zero-install browser `.har`/cURL/fetch sanitizer that captures console errors, failed `fetch`/`XMLHttpRequest` payloads (`4xx`/`5xx` + HTTP 200 GraphQL errors), and sanitized DOM click trails with **$0 AI API token cost**, exporting:

1. **Zero-Install Browser `.har` / cURL / `fetch()` Sanitizer** — drop Chrome DevTools `.har`/`.log` files (up to 10 MB) or paste raw `cURL`/`fetch()` right in the browser (0 bytes uploaded) to scrub 9 default secret classes + opt-in domain presets (`KR PII`, `Fintech`, `SaaS Webhooks`) + custom domains, and download a **Clean `.har`**
2. **AI-Agent-Ready Markdown Bundle & Fix Prompt** — paste straight into Claude Code, Cursor, or Codex (or send directly to `.reprosnap/latest/` via the local bridge / stdio MCP server)
3. **Executable Repro & API Exports** — deterministic **Playwright (`.spec.ts`)**, **Cypress (`.cy.ts`)**, **Postman Collection v2.1 (`.json`)**, **GitHub Actions CI Workflow (`.yml`)**, Safe cURL, and pre-filled GitHub Issue / offline HTML report

![ReproSnap MV3 Architecture](docs/screenshots/architecture-diagram.png)

## Try & Install (1-Click)
- **Try First (Zero Install · 10 Seconds)**: [Interactive 2-Click Checkout 500 Bug Simulator](https://jungkyuyang.github.io/reprosnap/#demo) — see local secret redaction + ~200-token Markdown + Playwright `.spec.ts` right in your browser
- **Chrome Web Store (Recommended)**: [Install ReproSnap v0.3.6 from Chrome Web Store](https://chromewebstore.google.com/detail/reprosnap/elponamamiancmkbkmbaobllfbhmjccp)
- **MV3 Architecture Deep Dive**: [How to Turn Any Browser Bug into a Runnable Playwright Test and AI Debug Context](https://trendsbehind.blogspot.com/2026/12/how-to-turn-any-browser-bug-into.html)
- **Local Unpacked (Development)**:
  1. Clone this repository (`git clone https://github.com/jungkyuYang/reprosnap.git`)
  2. Open `chrome://extensions` and enable **Developer mode**
  3. Click **Load unpacked** and select the cloned repository directory

## Capture your first report
- **Already hit a failed API call?** Open ReproSnap on the tab — `v0.3.6` uses browser-standard `PerformanceResourceTiming` (**Retroactive Rewind**) to recover recent failed `4xx`/`5xx` requests without `<all_urls>`.
- **Capturing click trails & console errors too:** Open ReproSnap on the page, return to the page and repeat the failing step, then reopen ReproSnap and choose **Copy bug report** (or **Playwright `.spec.ts`**). Honest limit: a full page reload starts a new tab session. Downloadable HTML/JSON reports, GitHub/Linear drafts, and the optional local bridge are under **More report options**.

To report another problem on the same page, choose **Start next report** after copying. This clears the recorded steps and errors for that page and returns you to it. If automatic copying is unavailable, ReproSnap selects the report text for you to copy with Ctrl+C or ⌘C.

## Give feedback on ReproSnap
Use **ReproSnap feedback on GitHub** at the bottom of the popup. The public issue draft asks what you tried and what worked or got in the way. It includes the extension version. You choose what to write and submit. You can also [open product feedback on GitHub](https://github.com/jungkyuYang/reprosnap/issues/new?title=%5BProduct%20feedback%5D%20).

## Why Local-First? (ReproSnap vs. Cloud Recorders vs. Manual DevTools)
| Capability | **ReproSnap (Local-First MIT)** | Cloud Recorders (e.g. Jam.dev) | Manual F12 + HAR |
|---|---|---|---|
| **Data Residency** | 100% local in Chrome (zero cloud upload) | Uploaded to vendor cloud links | Local, manual file handling |
| **Secret Redaction** | Automatic local masking (JWT, Bearer, AWS/GitHub keys, emails) | Plan / cloud setting dependent | None (HAR leaks raw tokens) |
| **AI Coding Agent Export** | 1-click Cursor / Claude Code Markdown + local repo bridge | Cloud summary link | Manual copy-paste |
| **Executable Playwright Spec** | Deterministic semantic `.spec.ts` ($0 AI tokens) | Paid add-on / not default | Manual authoring |
| **Permissions & Cost** | `activeTab` only (no `<all_urls>`) · Free MIT | Broad host access · Freemium SaaS | Built-in · high friction |

## Engineering Highlights (Verified)
| Dimension | Measured Implementation |
|---|---|
| **Release & Live** | Chrome Web Store **`v0.3.6`** live for installation (**51.4 KiB** zip, 0 runtime npm dependencies; `v0.3.7` listing update in review) |
| **Security & Privacy** | Minimal MV3 permissions (`activeTab`, `scripting`, `storage`, no `<all_urls>`); local redaction of 9 default secret patterns (Bearer/Basic, JWT, PEM keys, 15+ API keys, URL/query/JSON secrets, emails) + opt-in presets (`KR PII`, `Fintech`, `SaaS Webhooks`) |
| **Local Bridge Boundary** | Binds exclusively to `127.0.0.1`, enforces `chrome-extension://` / loopback Origin guard (`403`), `2 MiB` payload cap (`413`), and `nosniff` / `no-store` headers |
| **Automated Verification** | `npm test` **73 / 73 PASS** (`node:test`) · Populated Benchmark **p50 0.129ms / p95 0.275ms** (`0` secret leaks) · GitHub Actions CI |
| **Product Story & ADRs** | [Product Story & Evidence](docs/PRODUCT-STORY-AND-EVIDENCE.md) · [Architecture Decision Records](docs/ARCHITECTURE-DECISIONS.md) |

## Zero-Install Client Bug Widget (`widget.js` · Marker.io Alternative)
Non-technical clients and PMs don't want to install a Chrome extension. Drop **1 script line** on any staging or QA site to mount an isolated Shadow DOM bug widget with visual element picking, 8-pattern local redaction, Playwright `.spec.ts` export, and GitHub/Linear/Webhook delivery (zero vendor cloud):
```html
<script src="https://jungkyuyang.github.io/reprosnap/widget.js"
        data-repo="your-org/your-app"
        data-position="bottom-right"></script>
```

## Standard Local MCP Server (Claude Code · Cursor · Codex)
Connect your AI coding agent directly to `.reprosnap/latest/` captures via zero-dependency stdio JSON-RPC 2.0 (`protocolVersion: "2025-03-26"`) — **no repo clone required**:
```json
{
  "mcpServers": {
    "reprosnap": {
      "command": "npx",
      "args": ["-y", "--package=github:jungkyuYang/reprosnap", "reprosnap-mcp"]
    }
  }
}
```
Exposes 4 tools (`get_latest_bug_report`, `get_playwright_repro`, `get_bug_snapshot`, `sanitize_raw_log`) and 2 resources (`reprosnap://latest/report`, `reprosnap://latest/playwright`).

## Local Zero-Copy Bridge (Optional)
Run the local bridge inside your project (zero clone) so 1 click in ReproSnap writes `.reprosnap/latest/bug-context.md` and `.reprosnap/latest/repro.spec.ts` directly for your coding agent (and MCP server):
```bash
npx -y --package=github:jungkyuYang/reprosnap reprosnap-bridge
```

## Run Automated Tests & Package for CWS
```bash
npm test      # Automated tests: popup flow, reset isolation, redaction, exports, MV3 manifest, bridge security, MCP server, widget.js, Pages sync & CTA guards
npm run pack  # Chrome Web Store zip -> dist/reprosnap-v0.3.6.zip
```
