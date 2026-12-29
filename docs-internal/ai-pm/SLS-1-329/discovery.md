# SLS-1-329 방향
- 목표: Dependabot critical 6건(#138 #210 #232 #235 #237 #240)을 닫는다. 사용자 지시 2026-12-29 「티켓 발행해서 critical 6건 수정해줘」.
- 범위: 해당 4개 패키지 버전만. high 이하와 electron(SLS-1-297)은 제외. 릴리스 없음.
- 위험: lock 재해석으로 다른 패키지가 따라 움직임, CI(windows, npm ci) 실패, 빌드 산출물 변화.
- 검증: npm ls, npm ci, 빌드, 유닛, E2E, lint.
