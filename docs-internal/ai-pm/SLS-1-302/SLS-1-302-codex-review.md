**CRITICAL 0 / MAJOR 1 / MINOR 0 / SUGGESTION 0.** 내보내기 변경 자체는 요구사항을 충족합니다. 연관 가져오기 경로에서 다음 문제를 재현했습니다.

- **MAJOR — 새 경작자 주소의 시도만 전체 농가주소로 저장됩니다.**  
  [soil-result-importer.js:125](/Users/leechanhee/orca/workspaces/sample-log-soil/shrimp/src/soil/soil-result-importer.js:125)의 자동 매핑이 U열을 `addressRoad`로 선택합니다. 새 fixture를 접수 가져오기로 읽으면 실제 데이터 2건이 `status: 'new'`로 통과하면서 주소는 `'전북특별자치도'`만 남습니다. V~AB의 시군구·도로명·번지 등은 빠집니다.  
  [갱신된 매핑 시험:179](/Users/leechanhee/orca/workspaces/sample-log-soil/shrimp/tests/unit/soil-import-header-mapping.test.js:179)은 `lotAddress`와 면적만 검사하므로 이를 잡지 못합니다. 분할 주소를 조합하거나 자동 매핑에서 제외하고, 생성 레코드의 `addressRoad`까지 검사해야 합니다. **내보내기 범위 밖이지만 새 양식과의 호환성 문제입니다.**

나머지는 다음과 같이 확인했습니다.

- fixture 원본 XML과 헤더·병합 35개·숨김 BF~BL·행높이·안내문이 일치합니다. 검증은 F·G·AG와 올바른 범례를 참조합니다. 검증 범위를 5행부터 마지막 행까지 통일한 차이는 코드에 명시돼 있습니다.
- 실제 `exportToHeuktoram()`을 메모리에서 실행해 개인정보 열 공백, 동의값과 엄격 비교, `finalizeXlsxPackage` 호출 및 최종 ZIP 보정을 확인했습니다.
- E2E 골든은 구 골든을 요구된 열 이동 규칙으로 독립 변환한 결과와 정확히 같습니다. 공익직불제 골든도 유지됩니다.
- 내보내기 시험은 fixture와 실제 출력 바이트를 대조하므로 단순 자기 확인 시험이 아닙니다. 공익직불제·퇴비 내보내기에는 실행에 영향을 주는 41열 가정을 찾지 못했습니다. 남은 “41열” 표기는 주석입니다.

파일은 수정하지 않았습니다. 정식 Vitest는 읽기 전용 환경의 임시 디렉터리 생성 제한으로 실행되지 않았으며, 브라우저 E2E와 실제 흙토람 업로드는 미실행입니다.
