# 구조 참고 — 폴더·시료 종 패턴·공통 모듈·저장소 (CLAUDE.md 에서 분리, SLS-1-294)

> 코드에서 직접 볼 수 있는 구조를 정리한 참고다. 원문은 CLAUDE.md 「Architecture」 절이었다.

### Folder Structure

```text
src/
├── index.js, preload.js, index.html, main-entry.js
├── main-stats.js          # 메인 페이지 통계 패널 (ES 모듈, CSP 정책 준수)
├── shared/                # 공통 모듈 (~26개, window.* 전역 노출)
├── styles/                # Tailwind input
├── soil/                  # 토양 시료 페이지
├── compost/               # 가축분뇨 퇴비(퇴·액비 부숙도) 페이지
├── heuktoram/             # 흙토람 검정결과 가져오기 (토양 페이지에서 진입)
└── {settings,label-print,manual,release}/

docs/                      # GitHub Pages 배포용 (Vite 빌드 결과)
tests/{e2e,unit}/          # Playwright + vitest
.github/workflows/build.yml  # 태그 push 시 Windows installer 자동 빌드
```

### Sample Type Pattern (토양 / 퇴비 2종)

```text
src/soil/                     src/compost/
├── index.html                ├── index.html
├── soil-script.js            ├── compost-entry.js   # vite entry (frame-guard 최상단 import)
└── soil-style.css            ├── compost-script.js  # BaseSampleManager 상속
                              └── compost-style.css
```

스크립트 필수 상수:
```javascript
// soil                                  // compost
const SAMPLE_TYPE = '토양';              const SAMPLE_TYPE = 'compost';
const STORAGE_KEY = 'soilSampleLogs';    const STORAGE_KEY = 'compostSampleLogs';
const AUTO_SAVE_FILE = 'soil-autosave.json';  const AUTO_SAVE_FILE = 'compost-autosave.json';
```

**완료 필드 규약**: 두 종 모두 `isComplete`를 쓴다. base의 `migrateCompletedField`는 `completed`를
채우므로 soil은 자체 오버라이드로, compost는 **no-op 오버라이드**로 우회한다. 그대로 두면
`loadYearData`마다 무의미한 `completed:false`가 주입되어 Firestore 문서까지 오염된다.

초기화: `DOMContentLoaded` → FileAPI → Firebase/자동저장 병렬 init → UI.

**접수 대장 쓰기 규칙 (SLS-1-325)** — 새 저장 경로를 만들 때 지킨다.
- 연도 키에 `localStorage.setItem`을 직접 하지 않는다. `BaseSampleManager._writeStoredLogs()`(또는 `saveLogs`)가
  쓰기 직전에 다시 읽어 「이 창이 마지막으로 읽거나 쓴 값」과 3방향으로 합친다 — 직접 쓰면 다른 창의 접수를 지운다.
- 사용자가 결과를 믿는 조작(접수·수정·삭제·완료·일괄·가져오기)은 `beginLogChange()` → 메모리 수정 →
  `commitLogChange(change)`가 `false`면 성공 안내·입력 초기화·클라우드 호출을 하지 않는다(메모리는 이미 되돌아가 있다).
  토양은 `persistRecords(records, change)`가 같은 일을 한다.
- 같은 레코드를 양쪽 창이 고치면 다른 창의 것을 남기고 알린다. 다른 PC(저장소가 따로)와의 충돌은 아래 보류함이 가린다.
- 「고쳤다」는 업무 값으로 본다 — 키 순서와 `syncedAt`·`updatedAt`·`cloudAt`(클라우드 동기화가 바꾸는 칸)은 비교에서 뺀다.
- 목록을 통째로 바꾸는 조작(JSON 「대체」)은 `commitLogChange(change, { replace: true })` — 합치면 다른 창의 새 접수가 남는다.
- 수정 폼을 여는 곳은 `_rememberEditSnapshot(records)`, 저장은 `absorbStoredLogs({ requireBase: true })` 뒤
  `_editWouldOverwrite(next)`가 참이면 쓰지 않고 알린다 — 연 뒤 들인 다른 창의 변경은 병합이 「이 창이 고쳤다」로 본다.
  기다림(await) 뒤에는 다시 들이고 다시 확인한다 — 그사이 지워진 접수를 되살리지 않게.
- **읽는 자리에서 id를 저장소에 쓰지 않는다.** ID 없는 옛 접수는 `_giveMemoryIds()`가 메모리에서만 무작위 id를 붙이고(`_memoryOnlyIds`), 그 id는 이 창의 다음 저장과 함께 들어간다.
  그 전에 저장소가 바뀌었으면 `_writeStoredLogs`는 합치지 않고 `'legacy'`로 거부한 뒤 다시 읽는다 — ID 없는 기록은 저쪽 기록과 짝을 지을 수 없어 합치면 두 건이 된다.
  내용 해시 id는 쓰지 않는다 — 같은 백업을 복원한 다른 PC 사본이 같은 id를 받아 클라우드 한 문서에 겹쳐 쓴다.
- 클라우드 병합 캐시(`_cacheMergedLogs`)는 옛 접수가 있어도 쓴다 — 메모리에서만 붙인 id만 빼고. 건너뛰면 서버 삭제를 확인한 접수가 저장소에 남아 오프라인 재읽기(삭제 보류)에서 되살아나 다시 올라간다.
- 클라우드에 올리는 경로는 `_withoutMemoryOnlyIds()`를 거친다 — 로컬에 써지기 전의 id가 먼저 올라가면 다음에 읽는 창이 같은 접수에 다른 id를 붙인다.
- JSON 「추가」(`mergeJSONDataDetailed`)는 이미 있는 id(`String` 비교)를 불러오지 않는다 — 내용이 같으면 건너뛰고, 다르면 지금 것을 두고 건수·접수번호로 알린다.
  새 id 사본으로 더하지 않는다: 사본은 원본과 같은 접수번호·그룹·묶음이라 그룹 수정·흙토람 결과 연동이 원본을 바꾸고, 같은 백업을 다시 추가할 때마다 는다.
- 기다린 뒤(await) 클라우드에 올리면 시작할 때의 연도를 넘긴다(`_enqueueCloud(year, logs)`) — 그사이 연도를 바꿀 수 있다.

**클라우드 보류함 (SLS-1-339, `src/shared/cloud-outbox.js`)** — 클라우드 설정이 있는 PC 만 쓴다(`_usesCloud()`).
- 클라우드 쓰기는 `commitLogChange`가 바뀐 접수를 `<module>CloudPending_<연도>`에 넣고 `_flushCloud()`가 올린다. `firestoreDb.save/delete/batchSave`를 직접 부르지 않는다 — 실패분을 잃고, 다른 PC 의 수정을 확인 없이 덮는다.
- 연도 전체 업로드는 설정의 마이그레이션 단추뿐이다.
- 올리기 직전에 서버 문서를 읽어 `base`보다 새것이면 클라우드를 남기고 접수번호로 알린다. 레코드를 고치는 새 경로는 `syncedAt`을 지워야 한다(`commitLogChange`는 스스로 한다).

### Shared Modules (src/shared/)

| 모듈                       | 역할                                           |
| -------------------------- | ---------------------------------------------- |
| `BaseSampleManager.js`     | 시료 타입 공통 CRUD 베이스 클래스              |
| `firestore-db.js`          | Firestore CRUD (compat SDK)                    |
| `cloud-outbox.js`          | 클라우드 보류함 — 못 올린 수정·삭제와 충돌 판정 |
| `storage-manager.js`       | 듀얼 스토리지: localStorage + Firestore 싱크   |
| `excel-import-manager.js`  | 엑셀 가져오기 공통 모듈                        |
| `file-api.js`              | Electron/Web 파일 시스템 추상화                |
| `constants.js`             | 전역 상수 (`APP_VERSION` 포함, sync-version 대상) |
| `sanitize.js`              | XSS 방지, HTML/JSON 새니타이징                 |
| `path-security.js`         | 경로 검증, traversal 공격 방지                 |

### Data Storage

```text
localStorage (Primary, 오프라인 우선)
├── soilSampleLogs_{year}       → 연도별 토양 시료 데이터 (JSON 배열)
├── compostSampleLogs_{year}    → 연도별 퇴비 시료 데이터
├── compostTestResults_{year}   → 연도별 퇴비 검정결과
├── soilItemsPerPage            → 페이지 설정
└── firebase_config             → Firebase 설정

Firestore (Optional Sync)
├── soilSamples_{year}          → 연도별 컬렉션
├── compostSamples_{year}
└── compostTestResults_{year}

JSON File (Auto-save, Electron only)
├── auto-save-soil-{year}.json
└── auto-save-compost-{year}.json
```

