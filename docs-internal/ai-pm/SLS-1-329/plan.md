# SLS-1-329 플랜
1. package.json overrides: websocket-driver ^0.7.5 → ^0.8.0 (faye-websocket 은 >=0.5.1 을 요구, firebase database 경로뿐이고 앱은 compat app/firestore/auth 만 import).
2. `npm update vite cross-spawn concurrently` — vite 6.4.6·8.3.7+, cross-spawn 6.0.7+·7.1.0+, concurrently 9.2.5+(shell-quote 1.12.0).
3. lock diff 에서 의도한 패키지와 그 하위 의존성 외의 변화를 확인한다. package.json 의 direct 범위 하한은 수정 버전으로 올린다.
4. npm ci → npm ls → build → unit → lint → E2E. docs/ 는 커밋하지 않는다(릴리스 아님, 동작 변화 없음).
롤백: 커밋 되돌리기.

## 리뷰 반영 (2단계 교체)
`npm update vite …` 는 npm 10.9.8 에서 `edgesOut` 오류로 죽는다. 대신:
하한 변경(vite ^6.4.6, concurrently ^9.2.5, override websocket-driver ^0.8.0) → `npm install` → `npm update cross-spawn concurrently`
→ lock 의 `node_modules/vitest/node_modules/vite` 항목 삭제 → `npm install`.
예상 변화: vitest 도 vite 6.4.6 을 쓰고 rolldown 계열이 lock 에서 빠진다. 4단계에 `npm run package` 추가.
