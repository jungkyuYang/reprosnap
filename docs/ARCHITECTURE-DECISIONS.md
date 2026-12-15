# ReproSnap — Architecture Decision Records (설계 히스토리)

> **목적**: 이 문서는 ReproSnap을 Chrome Web Store 공식 출시(라이브 `v0.3.0` · 로컬 후보 `v0.3.3`)까지 만들면서 겪은 실제 제약, 검토한 대안, 선택한 이유, 그리고 검증 기준을 기록한다.

---

## ADR-001. `<all_urls>`·`chrome.debugger` 대신 `activeTab` + `world:MAIN` 최소 권한 채택
- **문제**: 운영 웹앱에서 콘솔 에러·실패 `fetch`/`XHR`·클릭 흐름을 잡으려면 페이지 컨텍스트에 훅을 걸어야 하지만, `<all_urls>` 상시 권한이나 `chrome.debugger`는 Chrome Web Store 심사가 까다롭고 사용자 신뢰 장벽이 높다. 또한 strict CSP 페이지에서는 인라인 `<script>` 주입이 차단된다.
- **검토한 대안**:
  1. `chrome.debugger` CDP 부착 — 강력하지만 브라우저 상단 노란 경고 배너가 뜨고 UX가 깨짐.
  2. `<all_urls>` content script 상시 주입 — 모든 사이트 접근 권한 경고로 설치 전환율 하락.
  3. **`activeTab` + `scripting` + `world:MAIN` 파일 주입 (채택)** — 사용자가 확장 아이콘을 눌렀을 때만 현재 탭에 안전하게 훅 주입, strict CSP 우회 및 최소 권한 3종(`activeTab`, `scripting`, `storage`) 유지.
- **검증**: `tests/reprosnap.test.mjs`에서 `manifest.json`의 `<all_urls>`·`web_accessible_resources` 부재를 자동 테스트로 잠금.

## ADR-002. 0 Runtime Dependencies (`< 25 KiB` ZIP) & 순수 ESM + `node:test` 선택
- **문제**: 팝업 UI와 코어 로직에 React/TypeScript/번들러를 얹으면 빌드 파이프라인이 무거워지고 확장 패키지 용량과 보안 감사 표면적이 커진다.
- **결정**: 프로덕션 런타임 외부 의존성을 **0개**로 제한하고 순수 JavaScript (ESM) + Node.js 내장 `node:test` + 자체 CRC32 ZIP 패키저(`scripts/pack-cws.mjs`, `25 KiB` 하드 상한 강제)를 사용했다.
- **결과**: CWS 배포 ZIP **24.5 KiB (`25,075 B`, 13개 파일)**, 전체 32개 자동 테스트 통과.

## ADR-003. 전체 DOM 녹화 대신 2.5초 인과 링 버퍼 + 결정적 시맨틱 로케이터
- **문제**: 세션 전체를 녹화하면 노이즈와 개인정보 노출 위험이 커지고, LLM으로 Playwright 코드를 생성하면 토큰 비용과 비결정적 출력 문제가 생긴다.
- **결정**: 에러 발생 직전 **2.5초 인과 윈도우 링 버퍼**만 추출하고, 로컬 `sanitizer.js`로 8종+ 민감정보(JWT·Bearer·Basic·AWS/GitHub/API 키·URL 자격증명·이메일)를 마스킹한 뒤, `$0` 토큰 비용으로 시맨틱 로케이터(`getByTestId`, `getByRole`, `getByPlaceholder`) 기반 `.spec.ts`를 결정적으로 생성한다.
- **검증**: `tests/reprosnap.test.mjs`에서 코드 인젝션 방지·XSS 이스케이프·8종 마스킹 자동 검증.

## ADR-004. 로컬 Zero-Copy Bridge 보안 경계 하드닝 (`Origin 403` · `2 MiB 413`)
- **계기 (2026-12-08 보안 감사)**: 초기 `bin/reprosnap-bridge.mjs`가 `Access-Control-Allow-Origin: *`와 5MB 소켓 강제 종료 방식을 써서, 악성 웹페이지가 로컬 개발자의 `.reprosnap/latest/repro.spec.ts`를 덮어쓸 수 있는 CSRF 위험이 발견됨.
- **결정**: `127.0.0.1` 전용 바인딩 유지 + `chrome-extension://<32자 ID>` 및 loopback Origin만 허용(`403 Forbidden`), `2 MiB` 페이로드 상한 초과 시 명시적 `413 Payload Too Large` 반환, `X-Content-Type-Options: nosniff`·`Cache-Control: no-store` 적용.
- **검증**: `tests/bridge-security.test.mjs` 4개 보안 테스트 추가 + `.github/workflows/ci.yml` CI 잠금 (`32/32 PASS`).
