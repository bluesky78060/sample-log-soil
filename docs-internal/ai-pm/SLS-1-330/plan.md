# SLS-1-330 플랜
대상: `src/index.js`. `electron-squirrel-startup` 블록 뒤에 `if (!app.requestSingleInstanceLock()) app.exit(0);`, `second-instance` 에서 기존 창 restore·focus.
Squirrel 설치 이벤트 처리보다 뒤에 둔다. `--user-data-dir` 이 다르면 잠금도 달라 개발·스모크에 지장 없음. 테스트: 소스 배선 단언(기존 popup-window-wiring 방식).

## 리뷰 반영(필수)
`second-instance`: 메인 창이 없거나 `isDestroyed()` 면 `app.whenReady().then(createWindow)`, 있으면 restore·focus. (메인 창만 닫고 팝업이 남는 경우) 배선 단언에 이 분기도 넣는다.
