# SLS-1-297 플랜
조사: 40~45 breaking changes 대조 — preload 는 contextBridge/ipcRenderer 만(45 의 Buffer/Node shim 제거 무관), 렌더러는 Electron clipboard 미사용(44), 권한 핸들러·safeStorage·BrowserView 미사용, ia32 제거(44)는 x64 빌드라 무관(확인할 것), macOS 13+ (개발용), 43 의 대화상자 기본 폴더 Downloads(저장 창은 파일명만 주므로 시작 위치가 바뀔 수 있음), 42 부터 postinstall 다운로드 없음(CI 의 forge make 는 자체 다운로드 — 워크플로우로 확인).

1. package.json electron "45.8.3" 고정, npm install 로 lock 갱신. 다른 의존성은 올리지 않는다(빌드가 요구할 때만).
2. 빌드·유닛·린트·E2E.
3. **데이터 유지**: 임시 user-data-dir 에 39 로 토양·퇴비 접수(localStorage), 설정, IndexedDB 를 만든 뒤 45 로 같은 폴더를 열어 값 비교.
4. macOS 패키징 앱(45, 임시 프로필): 전 페이지 로드·콘솔 오류, 팝업, CSP, file: 차단(SLS-1-344)·워커 차단, 화면 이동 차단, IPC 파일 저장/읽기·자동저장, 앱 중복 실행 차단(SLS-1-330), 외부 링크.
5. Windows 빌드: build.yml 수동 실행(Release 없음). 산출물 아키텍처·fuses 확인.
6. 리뷰: code-reviewer + codex + 반증(critic).
롤백: 배포 전이면 커밋 revert. 배포 후에는 낮은 Chromium 으로 내리면 프로필을 못 읽을 수 있어, 되돌리기보다 45 위에서 고친다.
확인 불가: Windows 실기, 설치본 → 자동 업데이트 → 첫 실행. 배포 전 실기 확인을 요청한다.

## 리뷰 반영 (위 내용보다 우선)
- **롤백 금지**: 45 가 쓴 IndexedDB 를 39 가 열면 손상으로 보고 지운다(V8 직렬화 15→16). 39 설치본 재설치 금지. 배포 안내에 업데이트 전 「전체 데이터 내보내기」를 넣는다. 3단계에 폴더 사본으로 39→45→39 확인 추가. 시험 데이터는 실제 `SampleAnalysisDB` 스키마 포함.
- **태그 전 필수 조건**: Windows 덮어 설치 → 기동 → 데이터 유지. CI 러너 스모크(v1.17.2 Setup 설치 → 데이터 → 새 Setup)와 사용자 실기. 통과 전에는 태그를 만들지 않는다.
- 43: 열기·폴더 선택 창이 Downloads 에서 시작한다. 자동저장 폴더 선택에는 현재 폴더를 defaultPath 로 준다. 열기 창은 수용하고 노트에 적는다.
- Node 24: 주소 검색(juso)·지번 검증(vworld) 실호출을 4단계에 추가.
- asar fs.open 변경(45): 앱은 existsSync/readFileSync 만 써 무관.
- fuses 기대값: 끔 RunAsNode·NodeOptions·NodeCliInspect / 켬 CookieEncryption·AsarIntegrity·OnlyLoadFromAsar·GrantFileProtocolExtraPrivileges.
- 배포 버전은 1.17.3 이상(이 티켓에서는 올리지 않는다).
