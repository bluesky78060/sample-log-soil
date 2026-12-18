# SLS-1-302 검증 기록 (2026-12-18)

## 1차 (`f457e48`)

모두 이 워크트리에서 실제로 돌렸다. `docs/`는 검증용으로만 빌드했고 커밋하지 않았다.

| 게이트 | 결과 |
| --- | --- |
| `npm run build` | 성공 (`✓ built in 1.88s`). sync-version이 바꾼 `src/manual/index.html`(월 표기)은 되돌렸다 — 릴리스 범위 |
| `npm run lint` | 0 errors, 6 warnings (`--max-warnings 6` 이내, 전부 compost-script·soil-result-importer 기존 경고) |
| `npm run test:unit` | 64 files, 1027 passed |
| `npx playwright test` (격리 포트 8932) | 507 passed |
| typecheck | 이 저장소에 없음 (SLS-1-166에서 무의미 스크립트 제거) |

## 변이 시험 (`tests/unit/heuktoram-soil-form.test.js`)

소스를 한 곳씩 깨고 시험이 죽는지 봤다. 16종 모두 실패로 잡혔고 소스는 원복했다.

AW 느슨한 비교(truthy) · AW trim/대소문자 무시 · AW 읽기 삭제 · AV=N · 성토 검증 U로 복귀 · 경작자명 채움 · 휴대전화 채움 · 1행 병합 AX까지 · 작물명 구 T열 · 암모니아태질소 한 칸 밀림 · 포장 보정 호출 삭제 · 숨김 한 칸 밀림 · G 검증 구 범례 참조 · 행 높이 구 값 · 안내문 예시 문장 잔존 · AU 헤더 누락.

포장 보정 두 조건(`src/shared/xlsx-package.js`)도 따로 깼다 — bin 선언 유지만 / CT 마지막 엔트리만. 둘 다 `xlsx-package.test.js` + 새 내보내기 시험에서 실패한다(각 5·6건).

## 리뷰

codex(독립 diff 리뷰, `SLS-1-302-codex-review.md`): CRITICAL 0 / MAJOR 1 / MINOR 0 / SUGGESTION 0.
MAJOR는 결과 가져오기 자동 매핑(`soil-result-importer.js`)이 새 양식의 U열 '경작자 주소 시도'를 `addressRoad`로 잡는 문제다. 이번 diff가 바꾼 경로가 아니고(새 공식 양식과 기존 importer의 호환성) electron에는 이 모듈이 없다. 후속 티켓 후보로 남겼다.

## 하지 않은 것

- 흙토람 실제 업로드 시험
- Electron 패키지 실기 확인
- `docs/` 재빌드 커밋·버전 올림·릴리스 노트

## 2차 — PR #2 리뷰(R1·S1·M1) 대응

모두 이 워크트리에서 실제로 돌렸다. `docs/`는 검증용 빌드 뒤 되돌렸고, `src/manual/index.html`(sync-version 월 표기)도 되돌렸다.
최종 게이트 숫자는 아래 「최종 게이트」 표다(수정이 라운드마다 바뀌어 매번 다시 돌렸다).

### 최종 게이트 (최종 소스로 다시 실행)

| 게이트 | 결과 |
| --- | --- |
| `npm run lint` | 0 errors, 6 warnings (`--max-warnings 6` 이내, 1차와 같은 기존 경고 6건) |
| `npm run test:unit` | 65 files, 1043 passed (1차 1027 → 새 파일 16건) |
| `npm run build` | 성공 (`✓ built in 1.90s`) |
| `npx playwright test` (격리 포트 8932) | 507 passed (2.5m) |

### R1 — 실제 파일 → 저장 시험 (`tests/unit/soil-import-farmer-address.test.js`, 16건)

실물 서식 fixture의 1~4행 머리글 + 합성 T/U~AB 값으로 xlsx를 만들고 `_handleFile` → 자동 매핑 → `_commit` → 실제 `addImportedRecord` → localStorage `soilSampleLogs_2026`까지 돈다.
원본 4행 머리글 / 2단 병합 한 줄 머리글 / 소분류 줄 없는 원본 / 뒤 열을 자른 파일(소분류 줄로 감지) / U 공백 / 붙여넣기 / 붙여넣기 편집 4종 / 단일 `농가주소` 회귀 / 서식 아닌 `경작자 주소`는 묶지 않음 / 조합 규칙.
기대 주소는 `SYNTH_SIDO SYNTH_SIGUNGU SYNTH_EUP SYNTH_ROAD 302-9 (SYNTH_BUILDING)`, 상세주소 `SYNTH_DETAIL` — U·V·X·AA가 각각 다른 값이라 어느 조각이 빠져도 드러난다.

### 독립 리뷰 라운드 (codex, `codexa exec`)

수정본을 매번 다시 넣었다. 원문은 `SLS-1-302-codex-review-r2.md` ~ `-r4.md`.

| 라운드 | 대상 | 결과 | 조치 |
| --- | --- | --- | --- |
| r2 | R1 첫 수정(가상 열 조합) | MAJOR 1 — 붙여넣기 칸에 열을 더하면 끝에 붙은 가상 열이 밀리는데 매핑이 옛 번호(실제 데이터 열)에 남아 엉뚱한 값이 주소로 저장 | `_refresh` 첫머리에서 가상 열 매핑을 새 위치로 옮김 |
| r3 | r2 수정 | MAJOR 1 — 번호로 소유를 추정해, 실제 열을 지웠다 되살리면 그 열 매핑이 가상 열 매핑으로 오인·이동(조합 주소가 비고로 저장) | 소유를 번호가 아니라 `farmerAddrOwned`로 기록. 가상 열이 있는데 실제 열이 줄어 사라진 매핑은 삭제. 감지가 새로 생기면 다시 추정(자체 발견 — 소분류 줄을 뒤늦게 붙이면 U 매핑이 남아 시도만 저장) |
| r4 | r3 수정 | **CRITICAL 0 / MAJOR 0 / MINOR 0 / SUGGESTION 0.** r2·r3 재현이 닫혔고, 편집 120회 연속 변경 뒤 저장까지 새 결함 없음 | — |

r4가 pre-existing으로 구분한 것: 실제 열을 수동 매핑한 뒤 붙여넣기에서 같은 열 수로 넣고 빼면 번호가 남는다(수정 전 HEAD와 같다). 이번 범위가 아니다.

변이(소스를 깨고 시험이 죽는지, 끝나고 원복):

| 변이 | 결과 |
| --- | --- |
| importer를 수정 전(HEAD)으로 | 9 실패 (1차 당시 동작 = 시도만 저장 재현) |
| 조각 열 제외(`excludeCols`) 무시 | 6 실패 |
| 조합을 시도만으로 | 6 실패 |
| `buildRecord`의 `addressDetail` 삭제 | 3 실패 |
| `_parseFile`의 소분류 줄 전달 삭제 | 처음엔 **살아남았다** — 실물 서식은 ③ 꼬리 판정으로도 잡힌다. 뒤 열을 자른 파일 시험(4-1)을 넣어 1 실패 |
| `_refresh`의 가상 열 동기화 호출 삭제 | 3 실패 |
| 옮기지 않고 항상 삭제 | 2 실패 |
| r3 직전(번호로 소유 추정) 버전 | 12-1 실패 |
| 사라진 실제 열 매핑 삭제 분기 제거 | 12-1 실패 |
| select 변경 시 소유 기록 제거 | 12 실패 |
| 감지 출현 시 재추정 제거 | 12-2 실패 |

### S1 변이

| 변이 | 결과 |
| --- | --- |
| AW `=== 'Y'` → `== 'Y'` | 단위 `AW는 … 정확히 'Y'일 때만 Y다` 실패 (`['Y']` 케이스) |
| AW 항상 `'N'` (빌드 후 e2e) | 골든 64열 시험 + 실제 산출물 9번, 2 실패 |

### M1

비차단 한계로 기록만 했다 — 열 너비 64개 전부, 글꼴·채움이 원본과 다르다(`SLS-1-302-plan.md` 2차 M1 절).

### 알고 둔 동작 (결함으로 보지 않음)

- 붙여넣기에서 가상 열이 있는데 실제 열이 줄면 그 열의 매핑은 **지워진다** — 되살려도 자동으로 돌아오지 않는다. 틀린 값을 저장하는 것보다 다시 고르게 둔다.
- 감지가 사라지면(머리글 있음 해제 등) 주소·상세주소 매핑이 지워진다. 다시 켜면 다시 추정한다.
- 미리보기 표에 상세주소 열은 없다(저장은 된다).
- 조합 주소에 참고항목 괄호가 붙는다. JUSO 자동조회가 실패하면 주소는 그대로 남고 우편번호만 빈다(`applyAddrLookup`).

### 하지 않은 것 (2차)

- 흙토람 실제 업로드, Electron 패키지 실기
