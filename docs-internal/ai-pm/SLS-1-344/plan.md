# SLS-1-344 플랜
1. file-access.js 에 순수 함수 isInside(url, root): fileURLToPath 결과가 root 아래면 true. host 있는 URL·파싱 실패는 false.
2. index.js app.whenReady: session.defaultSession.webRequest.onBeforeRequest({urls:['file://*/*','file:///*']}) 로 __dirname/../docs 밖은 cancel. 창을 만들기 전에 등록.
3. m2: file-access check() — UNC 경로(\\ 또는 // 시작)는 대화상자 승인분이거나 userData·자동저장 폴더 아래가 아니면 realpath 전에 거부(SMB 접속 방지).
4. 검증: 유닛(Windows 경로 포함, path.win32 주입), 빌드, E2E, 패키징 앱(asar)을 임시 --user-data-dir 로 띄워 전 페이지 로딩·콘솔 오류·차단 확인. Windows 실기는 불가.

## 반영 (critic)
- 5. 헤더 CSP 에 worker-src 'none' — 워커의 file: 요청은 webRequest 를 타지 않는다(임시 앱 실측: 차단만으로는 읽힘, 추가하면 막힘). 앱은 워커를 쓰지 않는다.
- root 는 __dirname/../docs(realpath 전), 비교는 p.relative, host 규칙 없음. UNC 판정은 p.resolve 결과, 승인 소모가 먼저.
