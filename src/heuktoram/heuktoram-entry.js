import '../shared/frame-guard.js'; // 클릭재킹 자기방어 (SLS-1-132)
import '../shared/dompurify-global.js'; // window.DOMPurify — 반드시 다른 shared 모듈보다 먼저 (SLS-1-320)
// npm packages
import * as XLSX from 'xlsx-js-style';
// 외부 엑셀 읽기 전용 보안 패치판 (SheetJS 0.20.x) — xlsx-js-style(0.18 기반)의
// 프로토타입 오염/ReDoS CVE를 읽기 경로에서 회피 (SLS-1-131 H-1)
import * as XLSXRead from 'xlsx';
import JSZip from 'jszip';
window.XLSX = XLSX;
window.XLSXRead = XLSXRead;
window.JSZip = JSZip;

// Shared modules
import '../shared/sanitize.js';
// 정적 시·군 데이터(bonghwaData.js) 제거 - juso API만 사용
import '../shared/constants.js';
import '../shared/utils.js';
import '../shared/toast.js';
import '../shared/address.js';
import '../shared/address-parser.js';
// SLS-1-265: 하위 지번 접수번호 계산을 접수 화면과 **같은 함수**로 한다.
// 이게 없으면 흙토람만 옛 계산식으로 떨어져 `503-1`이 두 번 나온다.
import '../soil/soil-log-record.js';
// 한 시료 묶음 (SLS-1-312) — 결과 복사·묶음 빈칸 채우기 판정 (heuktoram-script.js 전)
import '../soil/sample-bundle.js';
// 결과 행 키·비교 후 쓰기 — 접수 화면이 결과를 옮길 때와 같은 함수 (SLS-1-314)
import '../soil/soil-result-remap.js';
// 옛 하위필지 배정이 남은 접수를 알아보는 판정 (SLS-1-315 리뷰)
import '../soil/sublot-identity.js';
import '../shared/lot-address-parser.js';   // SLS-1-200: 지번 파서 공유 (SIDO_LIST 뒤)
import '../shared/theme.js';
import '../shared/tooltip.js';
import '../shared/logger.js';
import '../shared/xlsx-package.js';      // SLS-1-300: 흙토람 업로드 거부 방지 포장 보정

// 분석결과 영속 저장소(Dexie/IndexedDB) — window.AnalysisDB 노출
import '../shared/analysis-db.js';

// 결과 가져오기 모달 (Phase 1)
import './heuktoram-result-importer.js';

// Main script
import './heuktoram-script.js';
