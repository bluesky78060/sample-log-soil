# SLS-1-324 — 퇴비 접수 「액비도 함께 접수」

소유자 결정(2026-12-28): 체크 한 번으로 가축분퇴비 N번 + 가축분뇨발효액 N+1번 2건. 수정·삭제는 건별.

## 설계
- 규칙은 `src/shared/compost-pair.js`(DOM 없음): 번호 쌍, 중복 판정, 액비 레코드 조립, 액비 축종 안내.
- 화면 연결은 `compost-script.js`의 `setupLiquidCompanion` 등. 폼 분기는 신규 접수 + 체크 + 가축분퇴비일 때만 `_submitWithLiquid` 로 간다 — 끄면 기존 단건 경로 그대로.
- 두 건은 `pairId`(UUID)만 공유한다. 읽는 코드는 없다(토양 `groupId` 와 이름을 달리해 토양 그룹 경로와 섞이지 않는다).
- 액비 칸은 퇴비 값을 따라가다가 사용자가 고친 칸만 따로 쓴다. 값이 입력칸에 실제로 채워져 있어 접수 전에 보인다.

## 이 저장소에는 없는 것
- 「농가 ID 연결」(`linkFarmerRecordsInteractive`, `farmerId`)은 이 저장소에 없다(메인 저장소 기능). 대신 두 건이 같은 `pairId` 를 갖는다.

## 액비에 허용되지 않는 축종
- 흙토람 양식 A2: 「액비처방용」일 때만 축종 돼지·소·젖소·기타. 앱은 용도구분을 `검사결과통보용`으로 고정 내보내므로 접수를 막지 않고 닭·오리 등에 안내만 한다.
- 검정 판정 기준(`compost-fields.js`): 액비는 모든 축종에 공통 항목이 있고 돼지만 구리·아연이 추가된다. 금지 축종은 없다.

## 통계 키 불일치 (재현만, 수정 안 함)
- 통계의 시료종류 키는 `가축분액비`, 저장값은 `가축분뇨발효액` → 「가축분액비 0」 막대와 별도 「가축분뇨발효액」 막대가 함께 나온다. 축종도 집계 키 `닭/오리` vs 저장값 `닭·오리 등`. 재현: `tests/e2e/compost-liquid-companion.spec.js` 마지막 describe.

## 검증
- 유닛 `tests/unit/compost-pair.test.js`, E2E `tests/e2e/compost-liquid-companion.spec.js`. 변이 검증(액비 번호·중복 판정·체크 경로·숨은 칸 disabled 제거)에서 모두 실패 확인.
- 코드 리뷰(opus code-reviewer) 1차 MAJOR 1·MINOR 4 → 수정 → 2차 APPROVE.

## 확인 못 한 것
- Electron 패키징 앱 실기, 실제 흙토람 서버 업로드, 설명서 스크린샷 재촬영(`npm run capture:manual` 미실행), 클라우드(Firebase) 동기화 실경로.
