# SLS-1-297 코드 리뷰
- code-reviewer(opus): REQUEST CHANGES — MAJOR 4(모두 수동 점검 경로: 버전 올리기가 빌드 실패·1.99.0 배포 위험, Release 조건, 거짓 실패) / MINOR 5. MAJOR 4 모두 수정. m1(실제 업데이트 경로)·m2(시험 DB)·m5(무관한 미추적 파일)는 코드 수정 없음.
- codex review: MAJOR 2 — 같은 두 건(수정). MINOR 종료 코드 단언 반영. 미반영: 고정 CDP 포트, 설치 폴더 문자열 정렬(빈 러너라 무해), 점검이 실제 `SampleAnalysisDB` 대신 시험 DB 를 씀(저장 엔진 수준 확인).
- 적대적 검증: critic 플랜 반증 + 39→45→39 실측(되돌리면 IndexedDB 값이 사라짐).
- 수정분 재리뷰(code-reviewer): APPROVE, CRITICAL 0 / MAJOR 0 / MINOR 2(실기용 산출물이 공개 1.17.2 와 번호로 구분 안 됨 — 실행 번호를 기록, 기록 갱신).
- Windows 점검: 실행 52956567236 성공 — `old 39.8.10 new 45.8.3`, `OK: 덮어 설치 후 데이터 유지`, Release 안 만듦.
- 미확인: 사용자 Windows 실기, 앱 안에서 electron-updater 가 Setup 을 띄우는 업데이트 경로. 태그 전 필수.
