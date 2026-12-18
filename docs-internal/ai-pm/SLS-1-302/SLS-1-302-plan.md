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

## 남은 것 / 발견

- **결과 가져오기 자동 매핑**: 새 64열 헤더로 `computeAutoMapping`을 돌리면 `addressRoad ← '경작자 주소 시도'`, `name ← '경작자명'`, `phoneNumber ← '신청인 휴대전화번호'`가 잡힌다(구 41열에는 없던 매핑). 사용자가 경작자 주소를 채운 새 양식 파일을 가져오면 도로명주소에 시도만 들어갈 수 있다. 이번 범위(내보내기) 밖이라 고치지 않았다 — 후속 티켓 후보.
- 개인정보 열 채우기·동의 입력칸(`heuktoramOptionalConsent`)은 후속 티켓.
- 흙토람 실제 업로드 시험은 하지 않았다.
