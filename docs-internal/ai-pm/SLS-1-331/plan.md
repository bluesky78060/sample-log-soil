# SLS-1-331 플랜
대상: `src/compost-analysis/compost-analysis-script.js`, `src/compost/compost-script.js`(분석창 저장, updateMoisture/updateMaturity).
1. 격자 `handleCellEdit`: 없는 값과 빈 문자열을 같게 본다. 저장 직전 저장소를 다시 읽어 **편집한 행의 편집한 필드만** 패치하고 대장에도 그 필드만 반영한다(SLS-1-326 순서·실패 처리 유지).
2. 격자 표시: 결과에 함수율·부숙도가 없으면 대장 값을 보여 준다. storage 이벤트로 다시 읽는다(편집 중이면 미룸).
3. 분석창 저장: 이전 결과의 finalOpinion 을 보존한다.
4. 목록에서 함수율·부숙도를 고치면 결과 저장소에 그 항목이 있을 때 같이 맞춘다.

## 리뷰 반영(필수)
- CRITICAL: 분석창은 결과에 moisture·maturity 키가 없으면 대장 값을 보여 준다(`existing[key] ?? log[key]`). 아니면 저장 시 대장 값이 '' 가 된다.
- 격자 `loadData` 에서 키가 없고 해당 항목이면 대장 값을 `this.results` 에 메모리로만 채운다(표시·흙토람 내보내기·가져오기 충돌 검사 공통). 그 칸을 비우면 삭제가 저장돼야 한다.
- `save()` 를 쓰는 네 경로(셀 편집·붙여넣기·일괄 일자·가져오기)가 공통 dirty(행→필드)에 기록하고, save 는 다시 읽은 저장본에 dirty 만 패치한다. 결과와 대장이 모두 성공한 뒤에만 dirty 를 비운다.
- 「편집 중」 판정은 document.activeElement. storage 이벤트 외에 창 focus 때도 다시 읽는다.
- 목록의 함수율·부숙도 수정은 결과에 **키가 존재**하면(값이 '' 여도) 같이 맞춘다. 목록 재렌더 때 낡은 값이 blur 로 되써지지 않는지 확인.
- 테스트: 일자만 있는 결과로 분석창 저장, 대장 쓰기 실패 후 재저장.
