# SLS-1-328 플랜

## 원인
`BaseSampleManager.findYearWithData()` 가 올해 데이터가 없으면 데이터가 있는 가장 최근 연도를 고른다. 호출처는 `init()` 한 곳이고 토양·퇴비가 같이 쓴다.

## 수정
1. `init()`: `this.selectedYear = String(this.getCurrentYear())`. `findYearWithData` 삭제.
2. 토양·퇴비 `initViews` 의 옛 키(`soilSampleLogs`, `compostSampleLogs`) 이전을 base `migrateYearlessData()` 하나로 합치고,
   **연도별 키(2020~올해)가 하나도 없을 때만** 올해로 옮긴다. `initViews` 는 연도 선택보다 먼저 돌아 늘 올해를 쓰므로,
   옛 키가 새해마다 올해로 복사되는 문제는 지금도 있다. 옛 키는 지우지 않는다(지금과 같음).
3. 버전 1.17.1, 릴리스 노트(data-popup), 빌드.

## 테스트
- `tests/unit/base-initial-year.test.js`: 1월 2일 + 2026 데이터만 → 2027 로드. 옛 키 이전 조건.
- `release-notes-privacy.test.js` 이력 개수 78→79, `compost-import-flow.spec.js` 주석 정정.
- 전체 유닛, E2E. 작년 자동 선택에 기대던 E2E 가 있으면 연도를 명시하도록 고친다.

## 영향·남는 것
- 흙토람 화면은 이미 올해가 기본. 폴더 선택 버튼이 시작 시 연도를 고정하는 기존 결함은 후속 티켓감이다.
- 앱을 켠 채 해를 넘기면 선택 연도는 작년 그대로다(이번 범위 밖, 릴리스 노트에 「다시 켜기」 안내).
- 옛 버전에서 이미 작년 대장에 들어간 새해 접수는 자동으로 옮기지 않는다(노트에 확인 방법 안내).
