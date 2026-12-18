# SLS-1-302 검증 기록 (2026-12-18)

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
