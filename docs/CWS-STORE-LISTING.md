# ReproSnap — Chrome Web Store ASO Listing Master (EN / KO / JA)

- **Store Item ID**: `elponamamiancmkbkmbaobllfbhmjccp` (Update existing item only — NEVER add a new item)
- **Category**: Developer Tools
- **Locales**: `en` (default), `ko`, `ja`
- **Privacy Policy**: `https://jungkyuyang.github.io/reprosnap/privacy.html`
- **Support / Live Zero-Install Demo**: `https://jungkyuyang.github.io/reprosnap/`
- **Source (MIT)**: `https://github.com/jungkyuYang/reprosnap`

---

## 1. English (`en` — Default)

- **Name (44/75 chars)**: `ReproSnap — Local HAR & Playwright Bug Repro`
- **Short Name (9/12 chars)**: `ReproSnap`
- **Summary (128/132 chars)**: `Capture console errors, HAR/cURL & failed APIs locally — auto-redact secrets & export Playwright, Cypress, Postman & AI prompts.`

### Detailed Description (Copy-Paste to CWS Developer Dashboard)

ReproSnap turns browser bugs, DevTools .har files, and cURL/fetch snippets into secret-redacted AI debugging prompts and runnable test scripts in 1 click — 100% locally in your browser with $0 AI API cost and zero cloud upload.

BUILT FOR AI-NATIVE DEVELOPERS & QA TEAMS
• Stop manually stripping Authorization headers, cookies, JWTs, and API keys before pasting bug logs into Claude Code, Cursor, Codex, or GitHub Copilot.
• Stop uploading staging .har traces to third-party cloud viewers or paying $149/mo just for console and network evidence.
• Minimal Chrome Manifest V3 permissions (activeTab, scripting, storage only — zero <all_urls> host access), lightweight ~53 KiB package with zero runtime dependencies.

KEY CAPABILITIES
1. 1-Click Runtime Bug Capture (Chrome Extension):
   - Captures console.error (circular-safe), window.onerror, unhandledrejection, and failed fetch/XHR requests (4xx/5xx + sanitized response snippets).
   - Retroactive Rewind recovers failed requests that occurred right before you opened the popup.
   - Deterministic Causal Trigger Chain correlates Click -> Failed API -> Console Error with zero LLM tokens.

2. Local .har Sanitizer, cURL & Copy-as-fetch Converter (Companion Web Tool):
   - Drop DevTools .har files (up to 10 MB) or paste cURL / Copy as fetch / console logs.
   - Detects HTTP 4xx/5xx failures AND HTTP 200 GraphQL errors across multi-request traces.
   - Downloads a scrubbed clean .har file with an itemized Zero-Leak audit log.

3. Automatic Local Secret & PII Redaction:
   - Strips Bearer/Basic auth, Cookie/Set-Cookie headers, JWTs, cloud/AI keys (OpenAI, Anthropic, GitHub, AWS, Google, Slack), OAuth query/hash tokens, and emails locally.
   - Optional opt-in presets for KR PII, Fintech, and SaaS webhook patterns.

4. Multi-Framework Deterministic Exports ($0 AI Tokens):
   - Compact ~200-token Markdown prompt for Claude Code, Cursor, and Codex
   - Runnable Playwright (.spec.ts) reproduction test with semantic locators
   - Header/body-preserving Cypress (.cy.ts) reproduction test
   - Multi-request Postman Collection v2.1 (.json) export
   - 1-click GitHub Actions CI workflow (.yml) & self-contained offline HTML report
   - Optional local stdio MCP server & localhost bridge (127.0.0.1) for zero-copy IDE handoff

PRIVACY & HONEST BOUNDARIES
• 100% local execution — ReproSnap never transmits captured data to external servers.
• Because ReproSnap intentionally avoids <all_urls>, a full page reload resets the active tab capture buffer.

Try the zero-install live demo before installing: https://jungkyuyang.github.io/reprosnap/
Open-source (MIT): https://github.com/jungkyuYang/reprosnap

---

## 2. Korean (`ko`)

- **Name (35/75 chars)**: `ReproSnap — 로컬 HAR·Playwright 버그 재현`
- **Summary (75/132 chars)**: `콘솔 오류·실패 API·HAR/cURL을 로컬에서 민감정보 마스킹 후 Playwright·Cypress·Postman·AI 프롬프트로 1클릭 변환.`

### Detailed Description (KR)

ReproSnap은 브라우저 버그, Chrome DevTools .har 파일, cURL·Copy as fetch 로그에서 민감정보를 100% 로컬로 자동 마스킹한 뒤, Claude Code·Cursor용 디버깅 프롬프트와 바로 실행 가능한 Playwright·Cypress·Postman 코드로 1클릭 변환해 주는 무료 오픈소스(MIT) 도구입니다.

주요 기능
1. 1클릭 브라우저 버그 캡처: 콘솔 에러, 4xx/5xx fetch/XHR 실패 응답, 사용자 클릭 흐름을 인과 체인으로 자동 정리합니다.
2. 로컬 .har 세정기 & GraphQL 200 에러 탐지: Cookie·Authorization·JWT·API 키·이메일을 로컬에서 마스킹하고 세정된 Clean .har와 항목별 감사 로그를 제공합니다.
3. 멀티 프레임워크 결정론적 출력(AI 토큰 $0): Playwright(.spec.ts), Cypress(.cy.ts), Postman Collection v2.1(.json), GitHub Actions CI(.yml), 오프라인 HTML 리포트, 로컬 MCP 연동을 지원합니다.
4. 최소 권한 & Zero-Leak 프라이버시: `<all_urls>` 없이 `activeTab`·`scripting`·`storage`만 사용하며 외부 서버로 단 1바이트도 전송하지 않습니다.

---

## 3. Japanese (`ja`)

- **Name (35/75 chars)**: `ReproSnap — ローカルHAR・Playwrightバグ再現`
- **Summary (78/132 chars)**: `コンソールエラーや失敗API・HAR/cURLをローカルで機密マスクし、Playwright・Cypress・Postman・AIプロンプトへ1クリック出力。`

### Detailed Description (JA)

ReproSnapは、ブラウザのバグ・DevToolsの.harファイル・cURL/fetchログからトークンやCookie・JWT・APIキーを100%ローカルで自動マスクし、Claude CodeやCursor向けプロンプトおよびPlaywright(.spec.ts)・Cypress(.cy.ts)・Postman Collection v2.1(.json)へ1クリック変換するMITオープンソース拡張機能です。`<all_urls>`を使わない最小権限設計(`activeTab`/`scripting`/`storage`)で、外部サーバーへ一切データを送信しません。

---

## 4. Visual Assets Mapping (7 Files in `assets/cws/`)

| Slot | File | Dimensions | Conversion Role |
| :--- | :--- | :---: | :--- |
| Screenshot 1 | `01-live-bug-simulator-1280x800.png` | `1280x800` | 0.5s core value: Live bug capture to AI & Playwright repro |
| Screenshot 2 | `02-popup-one-click-exports-1280x800.png` | `1280x800` | Real MV3 popup UI & 1-click export actions |
| Screenshot 3 | `03-har-curl-sanitizer-1280x800.png` | `1280x800` | DevTools .har / cURL / Copy-as-fetch sanitizer + GraphQL 200 |
| Screenshot 4 | `04-multi-framework-exports-1280x800.png` | `1280x800` | Playwright + Cypress + Postman v2.1 + GitHub Actions CI hub |
| Screenshot 5 | `05-zero-leak-privacy-1280x800.png` | `1280x800` | Zero-upload privacy, minimal permissions (`activeTab`), MIT OSS |
| Small Promo Tile | `small-promo-440x280.png` | `440x280` | Store search & category card tile |
| Marquee Promo Tile | `marquee-promo-1400x560.png` | `1400x560` | Chrome Web Store Featured / Editors' Choice eligibility banner |
