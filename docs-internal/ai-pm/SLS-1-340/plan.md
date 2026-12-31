# SLS-1-340 플랜
1. `compost-heuktoram-export.js` buildRow: copper/zinc/salinity(AG~AI)는 `CompostFields.appliesTo(key, sampleType||'가축분퇴비', 축종)` 일 때만 쓴다. 규칙은 검정결과 화면과 같은 것.
2. 축종 `소·젖소` 는 ANIMAL_MAP 이 이미 소로 내보내므로 판정에도 `소` 로 넘긴다.
3. 함수율·부숙도·N·P·K 는 전 축종 공통이라 그대로.
4. 테스트: 축종 변경(소→돼지, 돼지→소, 퇴비돼지→액비), 소·젖소, 기타. 먼저 실패 확인.

## 리뷰 반영
- 기존 테스트 6c(실물 5행 예시: 돼지인데 염분 5.9)는 AI 한 칸만 의도적으로 '' 가 된다. fixture 는 두고 테스트에 명시.
- sampleType·animalType 은 원문으로 판정한다(화면과 동일). compost-pair 의 canonical 함수를 쓰지 않는다 — `가축분액비`+소의 염분이 빠진다. 예외는 `소·젖소` 하나(화면은 숨기지만 파일에는 남긴다).
- 테스트 추가: 퇴비 소→액비 소(염분 빔), 퇴비돼지→액비(구리 유지), 가축분액비+소, 시료종류 빈값, results 원본 불변.
