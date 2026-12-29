# SLS-1-333 플랜
대상: `src/soil/soil-script.js` `bindAreaUnitConversion`·`updateFirstCrop`.
1. 단위 버튼 클릭 끝에 `updateFirstCrop(parcelId)`.
2. 작물·면적 칸이 둘 다 비면 첫 작물을 지운다(`_vacantResultKey` 처리 유지, 다른 작물은 남긴다). 작물명만 있으면 면적 빈 값으로 저장한다.
   폼을 채우는 코드가 input 이벤트 없이 칸을 비우는 경로에서는 지워지지 않아야 한다(handler 에서만 호출되는지 확인).

## 리뷰 반영(필수)
플랜 2항 재설계:
- 작물이 2개 이상이면 입력 중에 지우지 말고 `crops[0]` 의 name·area 만 비워 `_resultKey`·`origLogId` 를 유지한다(지우면 다음 입력이 B 를 덮는다). 1개뿐이고 둘 다 비면 지운다.
- 이름 없는 작물은 저장 직전에 뺀다(단건·비분할 경로는 parcel.crops 를 거르지 않는다). 이름 없이 면적만 있으면 알리고 저장을 막는다.
- 단위 버튼 수정은 위 규칙과 함께 넣는다(버튼 클릭만으로 면적 없는 기존 작물이 지워지면 안 된다).
- 테스트: [A,B] 에서 A 를 비우고 C 입력.
