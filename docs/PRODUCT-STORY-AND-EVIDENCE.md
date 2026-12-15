# ReproSnap — Product Story, Process & Verified Evidence

> **한 줄 요약**: 현업에서 버그가 날 때마다 콘솔·네트워크·클릭 경로를 수동으로 모아 AI 에이전트에 넘기던 반복 고통을 해결하기 위해 직접 설계해 **Chrome Web Store에 공식 출시(라이브 `v0.3.0` · 로컬 후보 `v0.3.3`)**한 로컬-퍼스트 버그 재현 확장 프로그램입니다.

---

## 1. 왜 만들었는가 (Problem Origin)
- 현업에서 결제·키오스크 웹 서비스를 운영하면서, 버그가 터질 때마다 **① 콘솔 에러 복사 → ② DevTools 네트워크 `4xx`/`5xx` 페이로드 복사 → ③ 재현 클릭 순서 정리 → ④ JWT·Bearer·이메일 등 민감정보 수동 삭제**까지 매번 5~10분씩 걸렸습니다.
- 특히 AI 코딩 에이전트(Claude Code, Cursor, Codex)에 디버깅을 맡길 때 **민감정보를 실수로 붙여넣을 위험**과, 재현 코드가 없어 **AI가 추측으로 수정했다가 회귀를 내는 문제**를 해결하고 싶었습니다.

## 2. 어떻게 만들고 진화시켰는가 (Process & Iterations)
1. **1단계 — 최소 권한 MV3 설계**: 처음엔 상시 백그라운드 캡처를 고려했으나, `<all_urls>` 권한과 `chrome.debugger` 배너가 사용자 신뢰와 CWS 심사를 해친다는 점을 확인하고 **`activeTab` + `scripting` + `world:MAIN`**으로 방향을 틀었습니다.
2. **2단계 — 2.5초 인과 링 버퍼 + `$0` 토큰 결정적 생성**: 전체 DOM 녹화의 노이즈와 LLM 토큰 비용을 없애기 위해, 에러 직전 **2.5초 인과 윈도우**만 추출해 시맨틱 로케이터(`getByTestId`, `getByRole`, `getByPlaceholder`) 기반 Playwright `.spec.ts`를 100% 로컬·결정적으로 생성했습니다.
3. **3단계 — Zero-Copy 로컬 브릿지 & 보안 하드닝**: 복사-붙여넣기조차 없애기 위해 `127.0.0.1:49210` 로컬 브릿지를 만들었고, 자체 보안 점검에서 와일드카드 CORS(`*`)의 CSRF 위험을 발견해 **`chrome-extension://`·loopback 전용 Origin 가드(`403`) + `2 MiB` 페이로드 상한(`413`) + `nosniff`/`no-store`**로 즉시 잠갔습니다.
4. **4단계 — 0-Dependency 경량화 & CI 자동화**: 런타임 외부 의존성을 0개로 유지해 CWS 배포 ZIP을 **24.5 KiB (13개 파일, `< 25 KiB` 상한 자동 검증)**로 압축하고, GitHub Actions CI + `node:test` 32개 자동 테스트로 매 변경을 검증합니다.

## 3. 증명된 성과 & 차별화 포인트 (Verified Evidence)
- **실제 공개 출시**: Chrome Web Store 공식 심사 통과(`v0.3.0` 라이브) 및 MIT 오픈소스 공개(`v0.3.3` 후보 패키징 완료).
- **검증된 보안·안정성**: `npm test` **32 / 32 PASS** (팝업 상태 머신, 실제 `popup.html` DOM ID 계약, 탭/문서 격리, 8종+ 민감정보 마스킹, XSS/코드 인젝션 차단, MV3 최소 권한, 브릿지 Origin `403`/용량 `413`, `landing/`↔`docs/` 무드리프트).
- **초경량·초고속**: 런타임 의존성 **0개**, CWS 패키지 **24.5 KiB (`25,075 B`)**, 로컬 마스킹+3종 리포트 생성 지연시간 `< 1ms` (`scripts/benchmark-capture.mjs` 실측).
- **다음 확장 (P1)**: 개발자 커뮤니티 배포를 통한 CWS 설치/WAU·3~5명 UT 개선 사례 및 수동 vs 1클릭 Time-to-Repro 실측 수집 예정 (`docs/RESUME-READINESS-ROADMAP.md`).
