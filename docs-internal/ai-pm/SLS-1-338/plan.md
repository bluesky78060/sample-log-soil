# SLS-1-338 플랜

- 면적의 천 단위 쉼표 제거, 숫자 문자열 엑셀 날짜 변환(excel-import-manager parseExcelDate), 「평」 면적은 unit pyeong 유지. soil·compost 가져오기 모두 확인.

검증: 수정 전 실패하는 유닛 테스트 → 수정 → build·unit·lint·E2E.
롤백: 커밋 되돌리기.

## 리뷰 반영(필수)

plan-review.md 의 SLS-1-338 절에 있는 「필수 변경」·「테스트」를 모두 반영한다.
