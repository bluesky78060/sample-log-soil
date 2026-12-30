# SLS-1-339 플랜 v2 (1차 critic 반려 반영)

## 보류함 — 새 모듈 src/shared/cloud-outbox.js (firebase 없이 동작)
- localStorage `<module>CloudPending_<year>` = { id: {op:'up'|'del', base, token} }. id 당 하나(마지막 조작이 덮는다). 매번 읽고 고쳐 쓴다(여러 탭).
- base = 조작 직전 레코드의 서버 updatedAt, 본 적 없으면 null(모름).
- 적재는 isEnabled() 앞에서. 조건은 「클라우드 설정이 있는 PC」(init 에서 한 번 판정). 설정 없는 PC 에는 키가 생기지 않는다.
- 저장·삭제·재시도는 모두 「적재 → flush」 한 길. 완료 시 token 이 같을 때만 제거. 로컬에 없는 up id 는 버린다. 메모리에만 있는 id 는 넣지 않는다.
- flush: 오프라인이면 SDK 를 부르지 않는다. 시점: 저장 직후, 연도 로드(병합 분기 밖), online(필요하면 Firebase 재초기화 뒤 병합), 모든 연도 키. failed/fromCache 읽기면 충돌 판정을 미룬다.
- 충돌(클라우드가 base 보다 새로움, 또는 base 모름인데 클라우드에 있고 del): 삭제는 취소하고 토스트. up 은 클라우드를 남기고 토스트 — 단 로컬 사본은 화면에서 확인할 수 있게 덮기 전에 알림에 접수번호를 적는다. base 모름의 up 은 로컬 updatedAt 비교(현행 규칙).

## 업로드 대상
- Base: commitLogChange 의 _changedKeys(추가·수정·삭제)만. 재시도는 flush (saveLogs 재호출 제거).
- 토양: save/delete 호출과 두 재시도(777~815행, JSON 추가 6142행)를 flush 로. _pendingCloudDeletes(Years) 삭제. 연도 전체 업로드는 설정의 마이그레이션 버튼만.
- 퇴비 일괄 삭제의 직접 delete → 보류함.
- compost-analysis writeBackToLogs: updatedAt 갱신 + 보류함 up.
- 범위 밖(별도 티켓): JSON 「대체」의 클라우드 삭제(대량 삭제), Firebase 프로젝트 교체 시 syncedAt 대량 삭제.

## syncedAt
- batchSave/save 가 true 를 준 id 에만. 그 연도 키를 다시 읽어 그 id 에 syncedAt 만 붙인다(지워진 id 는 되살리지 않음; 현재 연도는 _writeStoredLogs). 뒤에 자동저장 한 번.
- batchSave 는 청크별 성공 id 를 콜백으로 알린다. migrateFromLocalStorage 는 false 를 success:false 로.
- 업로드/삭제 완료 때 그 연도 _firebaseCache 삭제.

## 병합
- del id 는 클라우드 목록에서 빼고, up id 는 로컬 유지(충돌 규칙 적용). 조회 시작 시점 보류함과 현재 보류함의 합집합.
- syncedAt 이 새 버전이 붙인 표시이고 up 에 없으면 신뢰 읽기에서 클라우드 우선.

## 그 밖
- (16) 토양 _forCloud 만 cropIndex/cropSplitCount 없으면 null. _body 는 이 두 키의 null 을 없음으로. Base localOnly 재업로드도 _forCloud.
- 연도 삭제: settings purgeKeys 에 soilCloudPending, compostCloudPending.
- 릴리스 노트: 동기화하는 PC 를 모두 업데이트해야 한다.

## 테스트 (먼저 실패시킨다)
분석 창 저장 후 다른 접수 수정 / 삭제 후 JSON 복원 / 마이그레이션 둘째 청크 실패 / 오프라인 시작 후 online / 삭제와 원격 수정 엇갈림 / 업로드 중 재수정 / 토양 삭제 재시도가 무관한 레코드를 올리지 않음 / 설정 없는 PC 에 키 없음 / cropSplitCount 잔존.

## v3 — 2차 반려 반영 (위 내용과 다르면 이 절이 우선)
- R1: base = 레코드의 새 필드 cloudAt(마지막으로 본 서버 updatedAt, nanoseconds 까지). SYNC_META_KEYS 에 넣고 업로드 사본에서는 뺀다. 클라우드를 읽을 때 채운다(로컬이 이긴 레코드도; 기존 보류 항목의 base 는 유지). 업로드 성공 뒤 그 문서를 다시 읽어 갱신하고, 그사이 token 이 바뀌었으면 새 항목의 base 도 올린다. 모름은 업그레이드 뒤 온라인 로드를 한 번도 안 한 레코드뿐.
- flush 는 한 번에 하나(창 안 Promise 락, 창 사이 navigator.locks 가 있으면 사용).
- R2: replace(퇴비·토양 JSON 「대체」)면 삭제 키를 적재하지 않는다.
- 그 밖: 레코드를 고치면 새 표시(syncedAt 신뢰 표시)를 함께 지운다(보류함 쓰기 실패 대비). 합집합에서 같은 id 는 현재 항목이 이김. 같은 id 가 목록에 남아 있으면 del 을 넣지 않는다. 버린 up 의 사본은 토스트에 번호를 알린다(내용은 보존하지 않음). 다른 PC 가 지운 접수를 이 PC 가 고쳤으면 다시 올라가는 것은 의도.
- 테스트 추가: 등록→업로드→즉시 삭제 / 수정→업로드→재수정(시계 1분 느림) / 업로드 중 재수정 — 셋 다 충돌 토스트 없이 마지막 조작이 남는다. 대체가 del 을 만들지 않는다.
