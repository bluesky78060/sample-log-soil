**MAJOR 1건 — 수정 필요.** CRITICAL 0 / MAJOR 1 / MINOR 0 / SUGGESTION 0.

**붙여넣기 열 수가 바뀌면 가상 주소 열의 매핑이 어긋나 잘못 저장됩니다.**  
위치: [soil-result-importer.js:1606](/Users/leechanhee/orca/workspaces/sample-log-soil/shrimp/src/soil/soil-result-importer.js:1606), [붙여넣기 이벤트:1444](/Users/leechanhee/orca/workspaces/sample-log-soil/shrimp/src/soil/soil-result-importer.js:1444)

재현 순서:

1. 원본 머리글과 64열 데이터를 붙여넣고 자동 매핑합니다. 주소·상세주소는 인덱스 `64`, `65`에 매핑됩니다.
2. 데이터 행 끝에 탭과 `EXTRA_NOTE`를 추가합니다.
3. 가상 열은 `65`, `66`으로 이동하지만, input 이벤트는 `_refresh()`만 호출하여 매핑이 `64`, `65`에 남습니다.
4. 미리보기는 여전히 `신규`이며, 가져오면 아래처럼 저장됩니다.

```text
addressRoad   = "EXTRA_NOTE"
addressDetail = "경북 봉화군 봉화읍 행복로 302-9 (행복아파트)"
```

원래 상세주소 `101호`는 유실됩니다. Node/jsdom에서 실제 input 이벤트 → `_commit` → 실제 매니저 → localStorage까지 확인했습니다. 수동으로 가상 열을 선택한 경우에도 같은 문제가 생깁니다.

붙여넣기 구조가 바뀔 때 기존 가상 열 매핑을 새 인덱스로 옮기거나 무효화해야 합니다.

검증한 단위 테스트는 **9개 파일, 208개 모두 통과**했습니다. 파일의 머리글 없음 전환, 머리글 행 변경, 시트 변경, 상세주소 수동 매핑·해제도 별도로 통과했습니다. 그 밖의 검토 범위에서는 추가 결함을 발견하지 못했습니다. 파일은 수정하지 않았습니다.
