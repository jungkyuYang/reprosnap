# ReproSnap v0.3.0 — Global Launch & English SEO Package (Ready for Post-Approval)

> Trigger: Execute immediately upon Chrome Web Store approval (`elponamamiancmkbkmbaobllfbhmjccp`).
> Links:
> - Chrome Web Store: `https://chromewebstore.google.com/detail/reprosnap/elponamamiancmkbkmbaobllfbhmjccp` (verify live URL upon approval)
> - Landing Page: `https://jungkyuyang.github.io/reprosnap/`
> - GitHub Repo (MIT): `https://github.com/jungkyuYang/reprosnap`

---

## 1. Show HN preparation

Write the submission and replies yourself. HN requires human-written posts and comments. Prepare a bug you encountered, the steps ReproSnap captured, what still required a manual explanation, and a link people can try. [HN guidelines](https://news.ycombinator.com/newsguidelines.html) · [Show HN guidelines](https://news.ycombinator.com/showhn.html)

---

## 2. Reddit (`r/webdev` — Showoff Saturday / `r/SideProject`)
- **Title**: `I got tired of manually writing bug repro steps for Claude Code / Cursor, so I built a 100% local Chrome extension that exports a Playwright .spec.ts + AI debug bundle in 1 click`
- **Body**:
```text
Every time QA or a teammate says "this button broke," I spend 15 minutes asking for console logs, Network tab payloads, and exact click steps—then copy-pasting all of it into my AI coding agent.

So I built **ReproSnap** (open-source, MIT, zero backend):
- **1-click capture**: records the last user interaction, failing `fetch`/`XHR` (4xx/5xx + response snippet), `console.error`, and a click-annotated screenshot.
- **Outputs**:
  - Runnable Playwright `.spec.ts` repro test
  - Clean Markdown prompt for Claude Code / Cursor (with optional zero-copy localhost bridge)
  - Offline single-file `.html` bug report
- **Privacy-first**: No `<all_urls>` permission (`activeTab` only), and `sanitizer.js` strips JWTs, Bearer tokens, cookies, and API keys locally.

Repo: https://github.com/jungkyuYang/reprosnap
Overview: https://jungkyuyang.github.io/reprosnap/

Would love brutal feedback on what else you'd want in the captured bundle (e.g., React/Next.js hydration mismatch details, HAR export, or custom redaction rules).
```

---

## 3. X (Twitter) — 4-Post Launch Thread
1. `Stop pasting screenshots + vague "it's broken" messages into Claude Code or Cursor. I built ReproSnap: a 100% local Chrome extension that turns any browser bug into a runnable Playwright .spec.ts + AI debug context in 1 click. 🧵👇`
2. `What it captures (locally, zero backend): • Click-annotated screenshot • 2.5s causal trigger chain • Failing fetch/XHR 4xx/5xx + 1KB response body • Circular-safe console.error • Auto-redacted JWTs, cookies, Bearer tokens & API keys`
3. `Built for strict MV3 security: • Zero <all_urls> permission (activeTab + chrome.scripting MAIN world) • Strict CSP safe • Optional localhost bridge (127.0.0.1:49210) for zero-copy handoff straight to your coding agent`
4. `Open-source (MIT) and free to try: GitHub: https://github.com/jungkyuYang/reprosnap Landing: https://jungkyuyang.github.io/reprosnap/ Chrome Web Store: [INSERT LIVE CWS LINK] Feedback & PRs welcome!`

---

## 4. Google Blogger (`blogger_en`) — English SEO Article #1 Outline (Original English, Non-Duplicate)
- **Target Query**: `convert browser bug to playwright test automatically`, `claude code frontend debugging workflow`
- **Title**: `How to Turn Any Browser Bug into a Runnable Playwright Test and AI Debugging Context (Without Leaking Secrets)`
- **Angle**: Practical engineering breakdown of the 3 failure modes when handing frontend bugs to AI coding agents (missing network payload, non-deterministic click sequence, accidental secret leakage) + MV3 `world: "MAIN"` CSP-safe architecture walkthrough using ReproSnap as the concrete open-source reference.
