# SLS-1-302 — 흙토람 새 일괄입력 양식(2026-12-17) 64열 대응 1단계

- 근거: sample-log-electron v1.18.1 `b080d2e`(SAMPL-1-196, PR #54)의 이식. 조사 보고는 `/tmp/heuktoram-new-form-research-2026-12-18.md`(electron 세션 산출물, 저장소 밖).
- 실물 양식: `tests/fixtures/heuktoram-soil-form.xlsx` — `검정자료엑셀서식 (1).xlsx`, electron origin/main fixture와 바이트 동일(sha1 `ceb8096d…`).
- 범위 밖(지시): `docs/` 재빌드, 버전 올림·릴리스, 머지·태그.

## 결정 (electron과 같음)

| 항목 | 값 |
| --- | --- |
| 열 | 64열 A~BL. 작물명·성토여부·분석값 13개 → AF~AT |
| 개인정보 열 T, U~AB, AC~AE, AU | 비움 (시험 업로드 전까지, 소유자 결정) |
| 동의 | AV·AX = `Y` 고정. AW = 레코드 `heuktoramOptionalConsent === 'Y'` 일 때만 `Y`, 아니면 `N` |
| 병합 | 35개 (A1:AT1·A2:AT2 포함) |
| 숨김 | BF~BL |
| 행 높이 | 31.5 / 351 / 33 / 33 |
| 데이터 검증 | F·G·AG. U 검증 제거(U가 경작자 시도가 됐다) |
| 안내문 | 새 원문에서 예시행 문장만 뺀다 |

## 포장 보정 확인

`finalizeXlsxPackage`(`src/shared/xlsx-package.js`, SLS-1-300 / v1.14.21)가 origin/main `31b39d8`에 이미 있고 흙토람·공익직불제·퇴비 흙토람 세 내보내기가 쓴다. 이식할 것이 없다. 이번 변경은 호출 경로(`XLSX.write → injectDataValidations → finalizeXlsxPackage → downloadBuffer`)를 건드리지 않았다.

## electron과 달라진 점 (soil 구조에 맞춤)

1. **헤더는 상수 맵**(`HEUKTORAM_WS_HEADER3/4`, `makeWsRow`)으로 둔다. electron은 함수 안 배열 대입이다.
2. **F·G 검증은 범례 셀 참조**(`$BG$3:$BJ$3`, `$BK$3:$BL$3`)다. electron은 인라인 목록이다. soil이 SLS-1-210부터 참조 방식이었고 실물도 참조다 — 시험이 실물 `formula1` 문자열과 그대로 대조한다.
3. **포장 보정은 공용 모듈**(`window.finalizeXlsxPackage`)이다. electron은 클래스 메서드다. 포장 계약 시험은 기존 `tests/unit/xlsx-package.test.js`가 맡고, 새 시험은 실제 내보내기 산출물에서 두 조건(CT 첫 엔트리, bin 선언 없음)을 본다.
4. 데이터 행 길이는 electron과 같이 50(A~AX)으로 했다 — 새 상수 `HEUKTORAM_WS_DATA_COLS`. 구 soil은 41(헤더와 같은 길이)이었다.
5. soil에는 farmerId 기능이 없어 electron의 SAMPL-1-190 시험 묶음은 옮기지 않았다.
6. soil에만 있는 갱신: e2e `heuktoram-export-golden.spec.js`(골든을 구 골든에서 열 이동 규칙으로 독립 변환), `heuktoram-export-real-output.spec.js`(행 높이·숨김·검증, 개인정보·동의 9번 추가), `soil-import-header-mapping.test.js` 20번(41 → 64).

## 2차 — PR #2 리뷰 대응 (소유자 결정: 이 PR에서 고친다)

리뷰 봇 보고서(`f457e48` 대상): R1 MAJOR · M1 MINOR · S1 SUGGESTION.

### R1 — 분할 경작자 주소가 시도만 저장된다 → 방향 (a) 조합

접수 가져오기(`src/soil/soil-result-importer.js`)가 U(시도) 한 칸을 `addressRoad`로 잡아 시도만 저장됐다.
(b) 제외+안내가 아니라 **(a) 조합**을 골랐다. 근거:

- 매핑 구조가 「필드 하나 = 열 하나」(UI select)라 여러 열을 받는 필드를 새로 만들면 select·미리보기·재매핑 전부를 바꿔야 한다. 조각을 합친 **가상 열**을 headers·rows 끝에 붙이면 기존 매핑·미리보기·저장 경로를 그대로 탄다.
- (b)는 주소를 통째로 버린다. 새 양식이 경작자 주소를 받는 칸을 주므로 사용자는 채워서 가져올 것이다.

구현:

| 부분 | 내용 |
| --- | --- |
| `detectSplitFarmerAddress(headers, subRow)` | ① 병합 머리글 `경작자 주소 시도`… 8칸 연속 ② 원본 3행 `경작자 주소` + 빈 칸 7개 + 아래 줄 소분류 8개 ③ ②에서 소분류 줄이 없고 뒤 칸이 `개인 (농업e지 조회용)` |
| `composeFarmerAddress` | `시도 시군구 읍면동 도로명 본번-부번 (참고항목)` → `addressRoad`, `동/층/호` → `addressDetail`. 소분류 줄(라벨)은 빈 주소 |
| `withFarmerAddress` | `_parseFile`·`_parsePaste`(머리글 있음)에서 가상 열 2개를 붙인다. 머리글 없음 모드는 붙이지 않는다 |
| `autoMapParsed` | 조각 8열 + 가상 2열을 키워드 추정에서 빼고(`computeAutoMapping(headers, excludeCols)`) 가상 열을 직접 건다. 다른 완성 주소 열이 이미 잡혔으면 그 열을 둔다. `_autoMap`·`_remapForNewHeaders` 둘 다 이 함수 하나를 쓴다 |
| `_syncFarmerAddrMapping` | 가상 열은 맨 끝이라 붙여넣기 편집으로 열 수가 바뀌면 밀린다. `_refresh` 첫머리에서 가상 열에 걸린 필드(`farmerAddrOwned`, 번호가 아니라 소유로 기록)만 새 위치로 옮기고, 가상 열이 사라지면 그 매핑을 지우고, 실제 열이 줄어 사라진 매핑도 지운다. 감지가 새로 생기면 다시 추정한다 |
| `addressDetail` 필드 | TARGET_FIELDS에 추가(키워드 없음 — `상세주소`를 넣으면 지금 `lotAddress`로 가는 서식이 바뀐다). `buildRecord`가 넘기고 `addImportedRecord`가 이미 저장한다 |

### S1 — AW 시험 보강

단위 AW 엄격 비교 루프에 `['Y']` 추가. e2e 골든 k3 레코드에 `heuktoramOptionalConsent: 'Y'` → 골든 3행 AW=`Y`. 실제 산출물 e2e에 k2(동의 Y) 시료를 넣어 6행 AV·AW·AX=`Y·Y·Y`, 6행 개인정보 열 공백, 이름·전화 미유출을 단언.

### M1 — 비차단 한계로 기록만 (이번에 고치지 않음)

열 너비는 64개 모두 원본과 다르다(`wch` 지정이 원본 OOXML width를 재현하지 않는다. 예: AF 원본 11.89 / 산출 22.83, 숨김 BL 0 / 12.83).
글꼴·채움도 다르다 — 원본은 T3·AW4 등에 맑은 고딕 11pt 파랑(`FF0000FF`)과 그룹별 채움, 산출은 Calibri 10/9pt와 공통 회색. electron `b080d2e` 출력과 같은 차이다.
데이터·헤더 문자열·병합·숨김·행 높이는 맞고, 이 차이로 흙토람이 거부한다는 증거는 없다. 서식 동일성을 주장하지 않는다.

## 남은 것 / 발견

- ~~결과 가져오기 자동 매핑이 경작자 주소의 시도만 저장~~ → 2차 R1에서 수정.
- 개인정보 열 채우기·동의 입력칸(`heuktoramOptionalConsent`)은 후속 티켓.
- 흙토람 실제 업로드 시험은 하지 않았다.
