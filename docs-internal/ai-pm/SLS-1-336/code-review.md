# SLS-1-336 코드 리뷰

- security-reviewer: CRITICAL 0 / MAJOR 1(기존 결함, SLS-1-344) / MINOR 4(3건 수정, 1건 SLS-1-344)
- 수정분 재리뷰: SUGGESTION 1, APPROVE. Windows·USB 실기 미확인
- 검증(최종본): build 성공, vitest 1728 통과, eslint 오류 0, playwright 797 통과
- codex 독립 리뷰(2차 전체): MAJOR 3 — 2건 수정(실패 테스트로 확인), 1건(date1904)은 SLS-1-345
- codex 지적 수정분 2건은 테스트로만 확인했고 재리뷰는 받지 않았다
- 적대적 검증(2026-12-30 실행): 변이 7개(보호 파일·1회용·읽기/쓰기 구분·폴더 직속·이름 제한·끊어진 링크·링크 풀기) 제거 시 모두 테스트 실패 확인
- codex challenge(2026-12-30, 종료코드 1이나 결론 출력됨): 임의 경로·settings.json 무단 쓰기 우회 못 함. firebase-auth.json 은 save/read/delete-auth-file 전용 핸들러로 렌더러가 접근 가능(설정 화면 설계)
