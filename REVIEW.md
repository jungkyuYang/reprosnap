# ReproSnap (`reprosnap`) — `REVIEW.md` & Feature Map 검증 정본

> 도입일: `2026-12-24` · 기준: `central-control` `LOOP-ENGINEERING-STANDARD.md` §2.5 (0–100 리스크 스코어 · Feature Map & Control CLI · `/interrogate` 실행 증명) + `product-ux-clarity` v2.58.0 (`DhPKyznFANf` 20대 표준 화면 인벤토리)
> 대상 서비스: `reprosnap` (Chrome MV3 Extension · CWS `elponamamiancmkbkmbaobllfbhmjccp` + GitHub Pages Landing + Local MCP Server)

---

## 1. 리뷰 실행 불변식 (Review Protocol)

1. **생성자 ≠ 검증자 (Cross-Model & Same-or-Higher Tier)**: 코드를 작성한 모델보다 하위 모델로 리뷰하지 않는다.
2. **실행 증명된 결함만 채택 (`/interrogate`)**: 추측성 코멘트를 배제하고 `npm test`·`npm run check:pages`·실브라우저 재현 로그로 증명된 결함만 채택한다.
3. **무인 Auto-Merge 금지 (Mixed-Initiative)**: Chrome Web Store 패키지 업로드(반드시 기존 `storeId` 업데이트만 허용, 신규 항목 추가 금지)·GitHub Pages 배포·권한(`manifest.json`) 변경은 사용자 확인을 거친다.

---

## 2. 결정론적 리스크 스코어링 매트릭스 (0–100점)

| 리스크 요인 | 가중치 | 구체 트리거 경로 | 필수 검증 조건 |
| :--- | :---: | :--- | :--- |
| **Zero-Leak 시크릿/PII 마스킹 · XSS 방어** | **+40** | `src/core`, `src/shared`, `landing/widget.js`, `landing/core` | `npm test` 전 통과 + PEM/2026 AI 키 6종·HAR `postData`·`data:image/png` XSS 차단 확인 |
| **Chrome MV3 권한 · Background 인가 · Content 스크립트** | **+35** | `manifest.json`, `src/background`, `src/content`, `src/injected` | `sender.url` 팝업 인가 검증 + `<all_urls>` 남용 0건 + `npm run pack` 정상 |
| **로컬 MCP stdio · Bridge 서버** | **+25** | `bin`, `scripts` | 다중 헤더 stdio 파싱 + 비신뢰 입력 격리 단위 테스트 통과 |
| **랜딩 시뮬레이터 · CWS ASO 다국어(`_locales`)** | **+15** | `landing/index.html`, `landing/shared.css`, `landing/404.html`, `_locales`, `assets` | `npm run check:pages` + `qa:aso` + 360/1440px 0px 오버플로 확인 |

- **🟢 Green (0–25점)**: 문서·카피·스타일 보정 → `npm test` + `npm run check:pages`.
- **🟡 Yellow (26–60점)**: 팝업·시뮬레이터·위젯·ASO 변경 → `npm test` + `npm run build:pages && npm run check:pages`.
- **🔴 Red (61–100점)**: 마스킹 코어·MV3 권한·Background 인가·MCP 변경 → 전체 테스트 + 반례 회귀 테스트 추가 + 사용자 명시 승인.

---

## 3. Feature Map & Control CLI (코드 경로 ↔ 사용자 과업 ↔ 검증 명령 1:1 매핑)

| 사용자 과업 (Feature) | 정본 코드 경로 | 절대 불변식 (Invariant) | 필수 실행 검증 명령 (Control CLI) |
| :--- | :--- | :--- | :--- |
| **Zero-Leak HAR/DOM 정제 · ~200토큰 AI 컨텍스트 · Playwright 내보내기** | `src/core`, `src/shared`, `src/popup` | 100% 로컬 처리(0-서버) · PEM/토큰/쿠키/PII 누출 0건 · HTML 속성 XSS 0건 | `npm test` |
| **Chrome MV3 캡처 · 인가 · 패키징** | `manifest.json`, `src/background`, `src/content`, `src/injected`, `_locales` | 팝업 `sender.url` 인가 강제 · `https:` 탭 가드 · EN/KO/JA 로케일 정합 | `npm test && npm run pack` |
| **GitHub Pages 시뮬레이터 · 위젯 · 404/AXO** | `landing/index.html`, `landing/widget.js`, `landing/shared.css`, `landing/404.html`, `landing/llms.txt`, `landing/privacy.html` | 무설치 2클릭 HAR 시뮬레이터 · `data-label` DOM XSS 0건 · AXO 100/100 | `npm run check:pages` |
| **로컬 MCP / Bridge CLI** | `bin`, `scripts` | 다중 Content-Length 헤더 정상 파싱 · 로컬 전용 경계 유지 | `npm test` |

---

## 4. 20대 표준 화면 인벤토리 전수 판정 (`product-ux-clarity` v2.58.0 · `DhPKyznFANf`)

| 여정 | 표준 화면 (한/영) | 판정 | 근거 코드 경로 / 의도적 제외 사유 |
| :--- | :--- | :---: | :--- |
| **① 진입 (5)** | `01 스플래시` · `02 온보딩` · `04 로그인` · `05 회원가입` | **의도적 제외 (Guest-First · 0-서버)** | 계정·클라우드 없는 100% 로컬 Chrome 확장 & 무설치 웹 시뮬레이터(로그인 벽 전면 배제) |
| **① 진입 (5)** | `03 권한 요청` | **포함 (최소 권한 · 적시)** | `manifest.json` 최소 MV3 권한 + 사용자 클릭 시 현재 탭 한정 캡처(`activeTab`) |
| **② 탐색 (5)** | `06 홈 피드` · `08 목록` · `09 상세` | **포함** | `landing/index.html`(랜딩+HAR 시뮬레이터) · `src/popup`(캡처 이벤트 목록·디버그 리포트 상세) |
| **② 탐색 (5)** | `07 검색` · `10 알림함` | **의도적 제외** | 단일 세션 버그 리포트 생성 도구(외부 검색·푸시 알림 불필요) |
| **③ 전환 (5)** | `11 장바구니` · `12 결제` · `13 주문 완료` · `14 주문 내역` · `15 마이페이지` | **의도적 제외** | MIT 오픈소스 무료 도구(결제·주문·계정 화면 없음; 내보내기 완료 토스트/다운로드로 완결) |
| **④ 예외·상태 (5)** | `16 설정` · `17 로딩` · `18 빈 화면` · `19 오류 화면` · `20 오프라인` | **전원 포함** | `src/popup`(옵트인 도메인 마스킹 프리셋 설정) · 캡처 진행 상태 · 빈 로그/HAR 안내 · 손상 HAR/권한 오류 안내 · 100% 로컬 오프라인 기본 동작 & `landing/404.html` |
