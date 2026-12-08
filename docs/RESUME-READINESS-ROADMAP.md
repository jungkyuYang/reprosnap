# ReproSnap — 이력서·포트폴리오 등재 퀄리티 업그레이드 명세서

> **작성일**: 2026-12-08  
> **목적**: Chrome Web Store 공개 출시 프로덕트인 **ReproSnap**을 이력서 6쪽·포트폴리오·면접의 **최상위 DX/테스트 자동화 대표작**으로 끌어올리기 위해, 현재 빠진 버전 정합성·실제 브라우저 E2E·CI·데모 근거를 명시한다.

---

## 1. 현재 이미 확보된 강점 (절대 훼손 금지)
- **실제 Chrome Web Store 공개 출시** + GitHub MIT 공개 + GitHub Pages 랜딩(`https://jungkyuyang.github.io/reprosnap/`).
- **자동화 테스트 실측 (2026-12-08)**: `npm test` **16 / 16 PASS** (204ms)
  - Popup 상태 머신(empty/recorded/restricted/failed), 탭/문서 단위 리셋 격리, in-flight 요청 격리
  - 8종+ 민감정보 로컬 마스킹(`Bearer`, `Basic`, URL creds, JWT, AWS/GitHub/API 키, 이메일 등)
  - Playwright `.spec.ts` 코드 인젝션 방지 + 시맨틱 로케이터(`getByTestId`, `getByRole`, `getByPlaceholder`)
  - MV3 최소 권한(`activeTab`, `scripting`, `storage`, `<all_urls>` 미사용) 검증
  - HTML 리포트 XSS 이스케이프 및 로컬 Zero-Copy Bridge(`bin/reprosnap-bridge.mjs`) `/ingest` 검증
- **현재 로컬 패키지 버전**: `manifest.json` & `package.json` **`v0.3.3`** (주의: `career-manager` 이력서는 아직 `v0.3.0 · 8/8 PASS`로 구버전 표기 중).

---

## 2. 이력서·면접 관점에서 현재 부족한 점 (Gap Analysis)

| 영역 | 현재 상태 (2026-12-08 실측) | 채용담당자·CTO가 봤을 때의 약점 |
|---|---|---|
| **버전 정합성 불일치** | 코드 `v0.3.3` vs README 배지 `v0.3.0` vs CWS 라이브 버전 동기화 확인 필요 | 이력서/README 버전과 스토어 버전이 다르면 관리가 멈춘 프로젝트로 보임 |
| **GitHub Actions CI 부재** | `.github/workflows/` 없음 | 오픈소스 프로젝트에 CI 녹색 배지가 없으면 "로컬에서만 돌린 테스트"로 보임 |
| **실제 Chromium 확장 E2E 부재** | `node --test` 단위 테스트 16건만 존재, 실제 MV3 확장 로드 E2E 없음 | "생성된 `.spec.ts`가 실제로 Playwright에서 돌아가나요?" 질문에 100% 실증 답변 필요 |
| **시각 데모(GIF/영상) & 벤치마크 부재** | README에 정적 아키텍처 이미지만 있고 실제 동작 GIF 및 오버헤드 실측치 없음 | 채용담당자가 5초 만에 제품의 가치를 체감하기 어려움 |
| **로컬 브릿지 보안 경계 문서화** | `bin/reprosnap-bridge.mjs` 존재하나 `127.0.0.1` 바인딩·Origin 제한·payload 상한 명시 부족 | 보안/백엔드 면접에서 로컬 서버 취약점(CSRF/DNS rebinding) 역질문 가능 |

---

## 3. 개발 작업 목록 (P0 → P1 → P2)

### 🔴 P0 — 이력서 `v1.3.5` 업데이트 전 필수 완료

#### P0-1. 버전 단일화 & Chrome Web Store `v0.3.3` 배포 동기화
- **구현 내용**:
  - `manifest.json`, `package.json`, `README.md` 배지, `landing/` 랜딩 페이지 버전을 모두 **`v0.3.3`**(또는 최신 CWS 승인 버전)으로 일치.
  - `npm run pack`으로 `dist/reprosnap-v0.3.3.zip` 빌드 후 Chrome Web Store 업데이트 심사 제출(또는 현재 CWS 라이브 버전과 README 배지 정확히 일치).
- **완료 기준**: GitHub README 배지 · `manifest.json` · Chrome Web Store 라이브 버전 100% 일치.

#### P0-2. GitHub Actions CI 구축 (`.github/workflows/ci.yml`)
- **구현 내용**:
  - `push` / `pull_request` 시 Node 22 환경에서 `npm test` + `npm run pack` 자동 실행.
  - README 상단에 GitHub Actions CI 통과 배지 추가.
- **완료 기준**: `main` 브랜치 최신 커밋 CI GREEN.

#### P0-3. 실제 Chromium MV3 확장 E2E + 생성 `.spec.ts` 실실행 검증
- **구현 내용**:
  - Playwright `chromium.launchPersistentContext`로 실제 `reprosnap` MV3 확장을 로드해 테스트 페이지의 의도적 `500` API 실패 + 클릭 흐름을 캡처.
  - 캡처로 생성된 `repro.spec.ts`를 **실제 Playwright로 실행해 버그 재현이 동작함(fail-on-bug / pass-on-fix)**을 자동 검증하는 스크립트 추가.
- **완료 기준**: "생성된 Playwright 코드가 실제로 실행된다"를 CI 또는 로컬 E2E 명령 1회로 재현 가능.

#### P0-4. 15초 동작 GIF 데모 & 핵심 수치 README 추가
- **구현 내용**:
  - 실제 브라우저에서 `오류 발생 → ReproSnap 1클릭 → AI Markdown & Playwright .spec.ts 출력` 과정을 담은 10~15초 GIF(`docs/screenshots/demo.gif`) 촬영 후 README 최상단 배치.
  - README에 검증 수치 표 추가: 테스트 **16/16 PASS**, CWS 번들 크기(KB), 최소 권한 3종(`activeTab`/`scripting`/`storage`), 민감정보 마스킹 패턴 수, 2.5초 인과 링 버퍼.
- **완료 기준**: README를 연 지 5초 안에 무엇을 하는 확장인지 시각적으로 이해 가능.

---

### 🟡 P1 — 사용자 획득·사용성 평가·생산성 실측 (면접 필살기)

#### P1-1. `bin/reprosnap-bridge.mjs` 보안 경계 강화 및 테스트 추가
- **구현 내용**:
  - `127.0.0.1` 전용 바인딩 확인, 허용 Origin(`chrome-extension://`) 검증, 요청 바디 크기 상한(예: 2MB), 경로 탈출 방지 테스트 추가 및 README 보안 섹션 명시.

#### P1-2. 실제 사용자 모집 · 설치/활성 지표 · 외부 피드백 반영
- **측정·실행 항목 (`docs/ADOPTION-METRICS.md`)**:
  - **사용자 모집 채널**: 개발자 커뮤니티(GeekNews, Disquiet, Reddit `r/webdev`·`r/playwright`, Product Hunt, 기술 블로그) 배포 후 **Chrome Web Store 누적 설치 수 · WAU · 평점/리뷰 · GitHub Stars/Forks**를 측정일과 함께 기록.
  - **사용성 평가(UT)**: 실제 FE/QA 개발자 3~5명에게 설치→버그 캡처→복사/브릿지 흐름을 시켜보고, 막힌 UX 지점(예: 팝업 안내 문구, 권한 설명, 단축키 등)을 개선한 **Before → After 사례** 1건 이상 기록.
  - **GitHub 피드백 반영**: 팝업 하단 `ReproSnap feedback on GitHub`을 통해 들어온 이슈·개선 요청 처리 이력을 릴리스 노트에 연결.

#### P1-3. 디버깅 시간 단축(Time-to-Repro) 실측 벤치마크
- **측정 내용**:
  - 실제 버그 3~5건(콘솔 에러, API 500, 폼 검증 실패 등)에 대해 **수동 재현·버그 리포트 작성 시간 vs ReproSnap 1클릭 생성 시간**을 실측해 비교표 작성(예: `평균 N분 → M초`).
  - *(수익화 실험 시)* 향후 Pro 기능(팀 공유·클라우드 보관 등) 수요가 있는지 랜딩 페이지 CTA 클릭률(CTR)로 가볍게 검증 가능.

---

## 4. 검증 명령어 (이력서 반영 전 최종 게이트)
```bash
npm test
npm run pack
```

## 5. P0 완료 시 `career-manager` 이력서에 반영할 검증 문장 (초안)
> **ReproSnap — 1-Click Browser Bug to Playwright & AI Context** (`JavaScript (ESM) · Chrome Extension (MV3) · Playwright · Node.js · node:test`)
> - Chrome Web Store 공식 출시(`v0.3.3`) 및 MIT 오픈소스 공개. strict CSP 환경 대응 `activeTab`·`world:MAIN` 최소 권한 + 2.5초 인과 링 버퍼 설계.
> - 로컬 민감정보 자동 마스킹(`sanitizer.js`) + Zero-Copy 로컬 브릿지 + 실행 가능한 Playwright `.spec.ts` 자동 생성을 **`node:test` 16/16 PASS · Chromium MV3 E2E · GitHub Actions CI**로 검증.
