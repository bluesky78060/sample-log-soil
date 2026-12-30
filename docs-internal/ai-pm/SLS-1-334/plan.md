# SLS-1-334 플랜

- settings-script.js 전체 내보내기: localStorage 의 모든 연도 + extraKeys + 토양 검정결과(AnalysisDB)를 담는다. 복원 기능은 만들지 않는다. 화면·설명서 문구를 실제 동작에 맞춘다.
- purgeYearData: 토양 검정결과(AnalysisDB.deleteYear)도 지운다. 클라우드 조회 실패(getAll 이 빈 배열로 삼킴)를 구분해 삭제를 중단하고 알린다.

검증: 수정 전 실패하는 유닛 테스트 → 수정 → build·unit·lint·E2E.
롤백: 커밋 되돌리기.

## 리뷰 반영(필수)

plan-review.md 의 SLS-1-334 절에 있는 「필수 변경」·「테스트」를 모두 반영한다.
