/**
 * @fileoverview 흙토람 토양검정 일괄입력 서식 내보내기
 * 토양 접수 데이터(soilSampleLogs)를 읽어와 검정 결과를 입력하고
 * 흙토람 서식(.xlsx)으로 내보내는 페이지 스크립트
 */

import { hasPhone, heuktoramMobile } from '../shared/heuktoram-phone.js';

// ========================================
// 상수 정의
// ========================================

const PYEONG_TO_SQM = 3.3058;

// 시군구 → 시도 추론 테이블
// SIGUNGU_TO_SIDO는 src/shared/lot-address-parser.js로 이동 (SLS-1-200)

// ========================================
// 흙토람 일괄입력 양식 — 헤더 템플릿 (64열 A~BL, 2026-12-17 흙토람 서식 기준)
// 데이터 A~AX(0~49), 빈 열 AY~BF(50~57), 코드 범례 BG~BL(58~63).
// 컬럼 인덱스→값 맵으로 헤더를 정의(매직 인덱스 가시화). buildWorksheetData가 재사용.
// ========================================
const HEUKTORAM_WS_COLS = 64;
const HEUKTORAM_WS_DATA_COLS = 50; // A~AX — 데이터 행 길이, 헤더 스타일 범위
const HEUKTORAM_WS_TITLE = '토양검정 일괄입력 양식';
// ⚠️ 실물 서식(tests/fixtures/heuktoram-soil-form.xlsx)의 A2를 그대로 옮기되
//    **예시행 문장만 뺀다**(SLS-1-210 코드리뷰 HIGH).
//    실물은 사용자가 직접 채우는 빈 템플릿이라 5행에 예시가 들어 있지만,
//    우리가 내보내는 파일은 **5행부터 사용자의 실제 시료**다.
//    "5번 행의 예시내용을 삭제"를 그대로 두면 안내를 따른 사용자가 자기 첫 시료를 지운다.
const HEUKTORAM_WS_GUIDE = "아래 형식과 같이 입력되어야만 일괄입력을 할 수 있습니다. \n"
    + "  - 필지구분은 \"필지\" 또는 \"하위필지\" 로 입력하며, 필수 입력\n"
    + "    * 하위필지는 반드시 대표필지 아래에 연속으로 입력하고 채취년도,경지구분,시료번호,검정대상지 시도 및 시군구 주소를 대표필지와 일치\n"
    + "  - 채취년도는 숫자(4자리)를 입력하며, 필수 입력\n"
    + "  - 분석의뢰일(접수일자)은 숫자(4)-숫자(2)-숫자(2) 형태로 입력하며, 필수 입력\n"
    + "  - 경지구분은 1차와 2차를 나눠 입력하며, 필수 입력\n"
    + "  - 용도구분은 필수 입력하며, 코드를 [일반적인토양검정-0] 선택 시에는 시행(재배) 전후를 선택 하지 마세요.\n"
    + "  - 시료번호는 숫자로 입력하며, 필수 입력\n"
    + "  - 검정 대상지 주소는 시도, 시군구, 읍면동, 리를 나눠 입력하며, 필수 입력\n"
    + "  - 지번구분은 일반은 빈공백으로 산은 산이라고 명시하며 검정대상지번은 지번1과 지번2로 나눠 입력하며, 지번1은 필수 입력, 지번2가 없을 경우 비워놓음\n"
    + "  - 주소매핑여부는 자동으로 체크 됩니다. 작성하지 마세요.\n"
    + "  - 면적의 단위는 ㎡로, 숫자 형태로 입력하며, 필수 입력\n"
    + "  - 토양검정일은 채취년도보다 이후 날짜로 작성, 현재 날짜보다 이전으로 작성, 숫자(4)-숫자(2)-숫자(2) 형태로 입력하며, 필수 입력\n"
    + "  - 작물명 또는 작물코드를 입력할 시에는 작물명 또는 숫자 5자리로 이루어진 작물코드 입력하며, 필수 입력\n"
    + "  - 성토여부는 미해당, 해당으로 입력하며, 필수 입력\n"
    + "  - 화학성 분석값 입력 시 \"유효범위보기\" 참고하여 입력\n"
    + "  - 경작자명~신청인휴대전화번호는 선택사항으로 필요시 입력\n"
    + "  - 농업e지 조회용 개인/법인 정보는 경영체등록번호나 농업인번호 조회가 필요한 경우 입력, 개인(경작자명, 생년월일 모두 입력) 또는 법인(법인번호) 중 한 개의 항목만 입력  * 생년월일은 숫자(8자리), 법인번호는 숫자(13자리)를 입력\n"
    + "  - 생년월일, 법인번호 항목은 조회 목적으로만 사용함 (흙토람에 저장하지 않는 정보임)\n"
    + "  - 신청인 휴대전화번호는 '-' 없이 입력(예:01023456789), 모바일처방서 발급시 필수 입력\n"
    + "  - 개인정보 수집·이용·제공 동의는 동의 시 ‘Y’ 또는 미동의 시 ‘N’으로 입력하며, 필수 입력   ※ 개인정보 수집 이용 제공 동의 내용은 저장 후 수정 불가\n"
    + "    * 흙토람 제공 동의(필수) 미동의시 : 흙토람에 자료 등록 불가,   * 흙토람 제공 동의(선택) 미동의시 : 경작자명, 휴대전화번호, 주소, 경영체등록번호, 농업인번호 등 개인정보 등록 불가\n"
    + "    * 제3자 제공 동의(필수) 미동의시 : 직불제 이행점검, 액비살포비 지원, 친환경 인증심사 등을 위한 관계기관에 연계되지 않아 해당 서비스를 제공받을 수 없음.\n"
    + "\n"
    + "원활한 일괄입력을 위하여 1회당 300건 이하의 자료 입력을 권장드립니다.";

// 3행: 대분류 헤더
const HEUKTORAM_WS_HEADER3 = {
    0: " *필지구분",
    1: " *채취년도",
    2: "*분석의뢰일\n(접수일자)",
    3: " *경지구분",    // D3:E3
    5: "*용도구분",     // F3:G3
    7: "*시료번호",
    8: "*대상지 주소",  // I3:L3
    12: "지번 구분",
    13: "*지번",        // N3:O3
    15: "주소매핑여부",
    16: "기타주소",
    17: "*면적(㎡)",
    18: "*토양검정일",
    19: "경작자명",
    20: "경작자 주소",             // U3:AB3
    28: "개인 (농업e지 조회용)",   // AC3:AD3
    30: "법인 (농업e지 조회용)",   // AE3 (실물도 AE3:AE4를 병합하지 않는다)
    31: " *작물명 또는\n작물코드",
    32: "*성토여부",
    33: "점토함량",
    34: " pH",
    35: " 유기물",
    36: "유효인산",
    37: "교환성 칼륨",
    38: "교환성 칼슘",
    39: "교환성\n마그네슘",
    40: "유효규산",
    41: "전기전도도",
    42: "석회소요량",
    43: "질산태질소",
    44: "양이온\n치환용량",
    45: "암모니아태\n질소",
    46: "신청인 휴대전화번호",
    47: "개인정보 수집 이용 제공 동의", // AV3:AX3
    // 코드 범례 (BG=58 ~ BL=63) — 데이터 검증 F·G가 이 셀을 참조한다
    58: "일반적인토양검정-0",
    59: "토양개량제 규산-1",
    60: "토양개량제 석회질-2",
    61: "녹비작물-3",
    62: "전-N",
    63: "후-Y"
};

// 4행: 소분류 헤더
const HEUKTORAM_WS_HEADER4 = {
    3: '1차', 4: '2차', 5: '코드', 6: '시행(재배)전후',
    8: '시도', 9: '시군구', 10: '읍면동', 11: '리', 13: '지번1', 14: '지번2',
    20: '시도', 21: '시군구', 22: '읍면동', 23: '도로명', 24: '본번', 25: '부번',
    26: '동/층/호', 27: '(법정동, 공동주택명)',
    28: '경작자명', 29: '생년월일', 30: '법인번호',
    47: '흙토람 제공 동의(필수)', 48: '흙토람 제공 동의(선택)', 49: '제3자 \n제공동의(필수)'
};

// 용도코드 → 라벨 (데이터 행 [6])
const HEUKTORAM_WS_USAGE_LABELS = {
    '0': '일반적인토양검정-0',
    '1': '토양개량제 규산-1',
    '2': '토양개량제 석회질-2',
    '3': '녹비작물-3'
};

/**
 * 64열 행 생성 + 컬럼 인덱스→값 맵 적용.
 * 외부(흙토람) 양식이 컬럼 수에 민감하므로, 0~63 범위를 벗어난 키는 무시하고 경고한다.
 */
function makeWsRow(map) {
    const r = new Array(HEUKTORAM_WS_COLS).fill('');
    if (map) {
        for (const k in map) {
            const i = Number(k);
            if (Number.isInteger(i) && i >= 0 && i < HEUKTORAM_WS_COLS) {
                r[i] = map[k];
            } else {
                (window.logger?.warn || console.warn)(`[흙토람양식] 컬럼 인덱스 범위 초과 무시: ${k}`);
            }
        }
    }
    return r;
}

// ========================================
// 공익직불제 이행점검 일괄입력 양식 — 헤더 템플릿
// 데이터는 C열(절대 인덱스 2)부터 시작. 헤더맵 키는 C 기준 상대 인덱스(0=C, 1=D, ...).
// ========================================
const GONGIK_WS_TOTAL_COLS = 40;  // 데이터 열 수 (C~AN)
const GONGIK_WS_C = 2;            // 데이터 시작 절대 인덱스(C열) — A,B는 빈 열(숨김)
const GONGIK_WS_GUIDE = '* 아래 형식과 같이 입력되어야만 일괄입력을 할 수 있습니다.\n'
    + '  - 경영체등록번호는 10자리 숫자로 입력하세요.\n'
    + '  - 신청자 전화번호는 \'-\' 없이 입력하세요(예: 01023456789).\n'
    + '  - 대상지면적의 단위는 ㎡(제곱미터)로 숫자만 입력하세요.\n'
    + '  - 기준년도는 \'직불제 - 이행점검 적합기준 보기\' 메뉴의 \'이행점검명\'을 입력하세요.\n'
    + '  - 원활한 일괄입력을 위하여 1회당 300건 이하의 자료 입력을 권장드립니다.';

// 2행: 대분류 헤더 (C 기준 상대 인덱스)
const GONGIK_WS_HEADER2 = {
    0: '차수', 1: '시료채취일자', 2: '토양검정일', 3: '분석의뢰일(접수일자)', 4: '용도구분',
    6: '채취자명', 7: '시료번호', 8: '경영체등록번호', 9: '경작자명', 10: '대상지',
    17: '상세주소', 18: '경지구분', 20: '경작자 주소', 21: '신청자 전화번호', 22: '대상지면적(㎡)',
    23: '작물명 또는 작물코드', 24: '기준년도', 25: '화학성분값'
};

// 3행: 소분류 헤더 (C 기준 상대 인덱스)
const GONGIK_WS_HEADER3 = {
    4: '구분', 5: '시행전후', 10: '시도', 11: '시군구', 12: '읍면동', 13: '리', 14: '일반·산',
    15: '지번 1', 16: '지번 2', 18: '1차', 19: '2차',
    25: '점토함량', 26: 'pH', 27: '유기물', 28: '유효인산', 29: '교환성칼륨', 30: '교환성칼슘',
    31: '교환성마그네슘', 32: '유효규산', 33: '전기전도도', 34: '석회소요량', 35: '질산태질소',
    36: '양이온치환용량', 37: '암모니아태질소'
};

/**
 * 경작자 주소 → 흙토람 U~AB 8칸 [시도, 시군구, 읍면동, 도로명, 본번, 부번, 동/층/호, (법정동, 공동주택명)].
 * 시도~읍면동은 parseAddressParts, 나머지는 끝의 괄호(→AB)와 끝의 숫자(→본번-부번)를 떼어 낸다.
 * ⚠️ 모양이 맞지 않으면 남은 문자열을 통째로 도로명(X)에 둔다 — 쪼개다 잃느니 한 칸에 두는 쪽이 낫다.
 * 구 주소(우편번호 접두 `(12345) …`만 있는 address)도 addressRoad가 비었을 때 받는다.
 * 재보지 않은 것: 흙토람이 이 8칸을 서버에서 어떻게 검증하는지(실물 업로드는 확인하지 못했다).
 */
function heuktoramFarmerAddress(road, detail) {
    const out = ['', '', '', '', '', '', '', ''];
    const text = typeof road === 'string' ? road.normalize('NFKC').trim() : '';
    if (typeof detail === 'string') out[6] = detail.trim();
    if (!text || text === '-') return out;
    const p = window.parseAddressParts ? window.parseAddressParts(text) : { sido: '', sigungu: '', eupmyeondong: '', rest: text };
    out[0] = p.sido; out[1] = p.sigungu; out[2] = p.eupmyeondong;
    let rest = p.rest;
    const ref = rest.match(/\s*\(([^)]*)\)\s*$/);
    if (ref) { out[7] = ref[1].trim(); rest = rest.slice(0, ref.index); }
    const num = rest.match(/^(.*\S)\s+(\d+)(?:-(\d+))?$/);
    if (num) { out[3] = num[1]; out[4] = num[2]; out[5] = num[3] || ''; } else out[3] = rest.trim();
    return out;
}

/**
 * 공익직불제 양식 행 생성. 맵 키는 C 기준 상대 인덱스 → C 오프셋 적용해 절대 인덱스에 배치.
 * 0~39 범위를 벗어난 키는 무시하고 경고(외부 양식 열 수 보호).
 */
function makeGongikRow(map) {
    const r = new Array(GONGIK_WS_TOTAL_COLS + GONGIK_WS_C).fill('');
    if (map) {
        for (const k in map) {
            const i = Number(k);
            if (Number.isInteger(i) && i >= 0 && i < GONGIK_WS_TOTAL_COLS) {
                r[GONGIK_WS_C + i] = map[k];
            } else {
                (window.logger?.warn || console.warn)(`[공익직불양식] 컬럼 인덱스 범위 초과 무시: ${k}`);
            }
        }
    }
    return r;
}

// ========================================
// HeuktoramManager 클래스
// ========================================

class HeuktoramManager {
    constructor() {
        this.selectedYear = new Date().getFullYear().toString();
        this.sampleLogs = [];      // 토양 접수 데이터
        this.testResults = {};     // { [rowKey]: { testDate, soiling, clay, pH, ... } }
        this.flatRows = [];        // 테이블에 표시할 flat 행 목록
        this.selectedKeys = new Set();
        this.focusedCell = null;   // { rowIdx, colIdx } 붙여넣기 시작점

        // 검정 결과 필드 정의 (순서 중요)
        this.resultFields = [
            'testDate', 'soiling', 'clay', 'pH', 'organicMatter', 'availableP',
            'exK', 'exCa', 'exMg', 'silica', 'ec', 'limeReq', 'NO3N', 'cec', 'NH4N', 'usageCode'
        ];

        // 검정 결과 유효 범위 (흙토람 기준)
        this.fieldRanges = {
            pH: { min: 3.5, max: 9.5, label: 'pH', unit: '' },
            organicMatter: { min: 1, max: 300, label: '유기물', unit: 'g/kg' },
            availableP: { min: 1, max: 9999, label: '유효인산', unit: 'mg/kg' },
            exK: { min: 0.01, max: 15, label: '교환성 칼륨', unit: 'cmol+/kg' },
            exCa: { min: 0.1, max: 35, label: '교환성 칼슘', unit: 'cmol+/kg' },
            exMg: { min: 0.1, max: 25, label: '교환성 마그네슘', unit: 'cmol+/kg' },
            silica: { min: 5, max: 2000, label: '유효규산', unit: 'mg/kg' },
            ec: { min: 0.01, max: 30, label: '전기전도도', unit: 'dS/m' }
        };

        // 기본 숨김 필드
        this.hiddenFields = new Set(['soiling', 'clay', 'NO3N', 'NH4N']);
        this.showAllColumns = false;

        this.init();
    }

    // ========================================
    // 초기화
    // ========================================

    async init() {
        this.cacheElements();
        this.setDefaultYear();
        this.restoreFromSoilPage();  // 토양 접수 대장에서 전달된 데이터 복원
        this.bindEvents();
        // 분석결과 IDB 초기화 + localStorage 자동 마이그레이션(멱등)
        try { await window.AnalysisDB?.init(); } catch (e) {
            (window.logger?.warn || console.warn)('AnalysisDB 초기화 실패(LS 폴백):', e);
        }
        await this.loadData();
        this.render();
        this.setupResultImporter();

        // 테마 초기화
        if (typeof ThemeManager !== 'undefined') {
            ThemeManager.init();
            this.setupThemeToggle();
        }
    }

    /**
     * 엑셀 결과 가져오기 모달 (Phase 1 — 텍스트 붙여넣기) 연결
     * 설계: docs-internal/HEUKTORAM_RESULT_EXCEL_IMPORT_MODAL_DESIGN.md
     */
    setupResultImporter() {
        if (!window.HeuktoramResultImporter) return;

        const fieldLabels = {
            pH: 'pH', organicMatter: '유기물', availableP: '유효인산',
            exK: '치환성칼륨(K)', exCa: '치환성칼슘(Ca)', exMg: '치환성마그네슘(Mg)',
            silica: '유효규산', ec: 'EC', limeReq: '석회요구량', cec: 'CEC',
        };

        // 흙토람 결과값 소수점 자리수 default (사용자가 모달에서 변경 가능)
        // 0 = 정수 (반올림), 1/2/3 = 해당 소수점 자리수까지
        const fieldDecimals = {
            pH: 1,             // 5.3, 6.7
            organicMatter: 0,  // 29 g/kg (정수)
            availableP: 0,     // 234 mg/kg (정수)
            exK: 2,            // 0.45 cmolc/kg
            exCa: 2,           // 4.20 cmolc/kg
            exMg: 2,           // 1.05 cmolc/kg
            silica: 0,         // 132 mg/kg (정수)
            ec: 2,             // 0.25 dS/m
            limeReq: 0,        // 350 kg/10a (정수)
            cec: 0,            // 13 cmolc/kg (정수)
        };

        // 모달 매핑 UI에서 제외할 필드
        // - testDate: 도구바의 "토양검정일" 일괄적용을 사용
        // - NO3N/NH4N/usageCode/soiling/clay: 흙토람 결과 입력 대상 외
        const IMPORTER_EXCLUDED_FIELDS = new Set(['testDate', 'NO3N', 'NH4N', 'usageCode', 'soiling', 'clay']);
        const importerFields = this.resultFields.filter(f => !IMPORTER_EXCLUDED_FIELDS.has(f));

        this.resultImporter = new window.HeuktoramResultImporter({
            resultFields: importerFields,
            fieldLabels,
            fieldDecimals,
            fieldRanges: this.fieldRanges,
            getFlatRows:    () => this.flatRows,
            getTestResults: () => this.testResults,
            applyResult:    (rowKey, field, value) => {
                if (!this.testResults[rowKey]) this.testResults[rowKey] = {};
                this.testResults[rowKey][field] = value;
            },
            syncToSiblings: (rowKey, field, value) => this.syncToSiblings(rowKey, field, value),
            // 묶음 충돌 판정용 — 화면에 없는 행까지 (SLS-1-312)
            getSiblingRows: (row) => this.siblingRowsOf(row),
            bundleOf: (row) => window.SampleBundle.bundleIdOf(row?.log),
            saveTestResults: () => this.saveTestResults(),
            getGeneration: () => this._generation,
            rerender: () => {
                this.render();
                this.validateAllRanges();
            },
        });
        this.resultImporter.init();
    }

    cacheElements() {
        this.yearSelect = document.getElementById('yearSelect');
        this.collectYearInput = document.getElementById('collectYear');
        this.collectorInput = document.getElementById('collector');
        this.bulkTestDateInput = document.getElementById('bulkTestDate');
        this.bulkUsageCodeSelect = document.getElementById('bulkUsageCode');
        this.bulkBeforeAfterSelect = document.getElementById('bulkBeforeAfter');
        this.exportFormatSelect = document.getElementById('exportFormatSelect');
        this.selectAllCheckbox = document.getElementById('selectAll');
        this.selectAllBtn = document.getElementById('selectAllBtn');
        this.applyBulkBtn = document.getElementById('applyBulkBtn');
        this.exportBtn = document.getElementById('exportBtn');
        this.toggleColumnsBtn = document.getElementById('toggleColumnsBtn');
        this.tableBody = document.getElementById('tableBody');
        this.emptyState = document.getElementById('emptyState');
        this.recordCount = document.getElementById('recordCount');
    }

    /**
     * 토양 접수 대장에서 넘어온 경우 sessionStorage에서 연도/선택 ID 복원
     */
    restoreFromSoilPage() {
        // localStorage 임시 키에서 데이터 복원 (팝업 방식 호환)
        const year = localStorage.getItem('heuktoram_year');
        const selectedIdsJson = localStorage.getItem('heuktoram_selected_ids');

        if (year) {
            this.selectedYear = year;
            if (this.yearSelect) this.yearSelect.value = year;
            if (this.collectYearInput) this.collectYearInput.value = year;
            localStorage.removeItem('heuktoram_year');
        }

        if (selectedIdsJson) {
            try {
                const ids = JSON.parse(selectedIdsJson);
                this.preSelectedLogIds = Array.isArray(ids) && ids.length > 0 ? new Set(ids) : null;
            } catch (e) {
                this.preSelectedLogIds = null;
            }
            localStorage.removeItem('heuktoram_selected_ids');
        }

        // 뒤로가기/닫기 버튼 설정
        const backBtn = document.getElementById('backBtn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                window.close();
            });
        }
    }

    setDefaultYear() {
        const year = new Date().getFullYear().toString();
        this.selectedYear = year;
        if (this.yearSelect) {
            this.yearSelect.value = year;
        }
        if (this.collectYearInput) {
            this.collectYearInput.value = year;
        }
    }

    setupThemeToggle() {
        const btn = document.getElementById('themeToggleBtn');
        if (!btn) return;
        const current = document.documentElement.getAttribute('data-theme');
        if (current === 'dark') btn.classList.add('dark');

        btn.addEventListener('click', () => {
            const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
            ThemeManager.setTheme(isDark ? 'light' : 'dark');
            btn.classList.toggle('dark', !isDark);
        });
    }

    bindEvents() {
        // 연도 변경
        this.yearSelect?.addEventListener('change', async () => {
            this.selectedYear = this.yearSelect.value;
            this.preSelectedLogIds = null;  // 연도 변경 시 필터 초기화 (전체 표시)
            this._shownFilter = null;
            await this.loadData();
            this.render();
        });

        // 전체 선택 체크박스
        this.selectAllCheckbox?.addEventListener('change', () => {
            this.toggleSelectAll(this.selectAllCheckbox.checked);
        });

        // 전체 선택 버튼
        this.selectAllBtn?.addEventListener('click', () => {
            const allSelected = this.selectedKeys.size === this.flatRows.length;
            this.toggleSelectAll(!allSelected);
            if (this.selectAllCheckbox) {
                this.selectAllCheckbox.checked = !allSelected;
            }
        });

        // 토양검정일 선택 시 모든 행에 자동 입력
        this.bulkTestDateInput?.addEventListener('change', () => {
            const testDate = this.bulkTestDateInput.value;
            if (!testDate) return;
            // 직접 입력과 같은 경계로 화면 밖 묶음 구성원에도 쓴다 (SLS-1-312)
            for (const row of this.flatRows) {
                if (!this.testResults[row.key]) this.testResults[row.key] = {};
                this.testResults[row.key].testDate = testDate;
                this.writeToSiblings(row.key, 'testDate', testDate);
            }
            const n = this.flatRows.length;
            const saved = this.saveTestResults();
            this.render();
            saved.then(ok => ok && window.showToast?.(`검정일이 전체 ${n}건에 적용되었습니다.`, 'info'));
        });

        // 검정일 일괄 삭제
        document.getElementById('clearTestDateBtn')?.addEventListener('click', () => {
            if (!confirm('모든 행의 검정일을 삭제하시겠습니까?')) return;
            // 화면 밖 묶음 구성원에 날짜가 남으면 다음에 열 때 묶음 빈 칸 채우기가 되살린다 (SLS-1-312)
            for (const row of this.flatRows) {
                if (this.testResults[row.key]) {
                    this.testResults[row.key].testDate = '';
                }
                this.writeToSiblings(row.key, 'testDate', '');
            }
            if (this.bulkTestDateInput) this.bulkTestDateInput.value = '';
            const n = this.flatRows.length;
            const saved = this.saveTestResults();
            this.render();
            saved.then(ok => ok && window.showToast?.(`검정일이 전체 ${n}건에서 삭제되었습니다.`, 'info'));
        });

        // 일괄 적용
        this.applyBulkBtn?.addEventListener('click', () => this.applyBulkValues());

        // 내보내기
        // 내보내기 버튼: 선택된 양식으로 분기
        this.exportBtn?.addEventListener('click', () => {
            const fmt = this.exportFormatSelect?.value || 'heuktoram';
            if (fmt === 'gongik') {
                this.exportToGongik();
            } else {
                this.exportToHeuktoram();
            }
        });

        // 전체 보기 토글
        this.toggleColumnsBtn?.addEventListener('click', () => this.toggleHiddenColumns());
        // 초기 숨김 적용
        this.applyColumnVisibility();

        // 붙여넣기 핸들러 (테이블 영역)
        document.addEventListener('paste', (e) => this.handlePaste(e));

        // 키보드 네비게이션
        document.addEventListener('keydown', (e) => this.handleKeydown(e));

        // 셀을 떠나면(blur 저장 뒤) 미뤄 둔 다시 열기를 한다 — 다음 셀로 옮겼으면 계속 미룬다
        this.tableBody?.addEventListener('focusout', () => setTimeout(() => {
            if (this._reloadAfterEdit && !document.activeElement?.isContentEditable) {
                this._reloadAfterEdit = false;
                this.reloadFromStorage();
            }
        }, 0));

        // 토양 접수 창에서 수정하면 행 구성과 결과 키가 바뀐다 — 옛 행에 입력하지 않게 다시 연다 (SLS-1-314)
        window.addEventListener('storage', (e) => {
            const y = this.selectedYear;
            if (e.key === `soilSampleLogs_${y}` || e.key === `soilTestResults_${y}` || e.key === window.SoilResultRemap.moveKey(y)) {
                this.reloadFromStorage();
            }
        });
    }

    // ========================================
    // 데이터 로드/저장
    // ========================================

    async loadData() {
        this._install(await this._readSnapshot());
    }

    /**
     * 접수와 결과(행 배치 표지 포함)를 같은 때의 것으로 읽는다 (SLS-1-314).
     * 토양 창은 결과를 먼저 옮기고 접수를 나중에 쓴다 — 그 사이에 읽으면 옛 접수에 새 표지가 붙어
     * 옛 행 키로 쓴 입력이 비교 후 쓰기를 통과한다. 옮기는 중이거나 읽는 동안 접수가 바뀌었으면 다시 읽는다.
     */
    async _readSnapshot() {
        const R = window.SoilResultRemap;
        const year = this.selectedYear;
        const key = `soilSampleLogs_${year}`;
        for (let tries = 0; ; tries++) {
            const raw = localStorage.getItem(key);
            const results = await this.loadTestResults();
            const settled = !R.moveInProgress(year) && localStorage.getItem(key) === raw;
            // 끝내 안 가라앉으면 보여 주되 저장은 막는다 — 옛 접수에 새 표지가 붙었을 수 있다
            if (settled || tries >= 100) return { raw, logs: this.loadSampleLogs(raw), ...results, unsettled: !settled };
            await new Promise(r => setTimeout(r, 100));
        }
    }

    /** 읽은 것을 화면 상태로 들인다. 행을 다시 짰으니 세대를 올린다 — 옛 세대의 미리보기는 저장하지 않는다. */
    _install(snap) {
        this.sampleLogs = snap.logs;
        this._logsRaw = snap.raw;
        this._layout = snap.layout;
        // 저장소에 있다고 알고 있는 값 — 저장은 이것과 달라진 행만, 저장소가 아직 이 값일 때만 쓴다
        this._synced = JSON.parse(JSON.stringify(snap.rows));
        this.testResults = snap.rows;
        this._generation = (this._generation || 0) + 1;
        this._unsettled = !!snap.unsettled;

        // flat rows 생성
        this.buildFlatRows();

        // 옛 하위필지 배정은 토양 접수 화면이 결과와 함께 옮긴다 — 여기서는 옮기지 않는다(접수를 클라우드에 쓰지 못한다)
        const legacy = (this.sampleLogs || []).filter(l => window.SubLotIdentity?.needsMigration?.(l?.parcels));
        if (legacy.length > 0) {
            window.showToast?.(`하위필지 배정이 아직 옮겨지지 않은 접수 ${legacy.length}건(${legacy.slice(0, 3).map(l => l.receptionNumber).join(', ')}${legacy.length > 3 ? ' 등' : ''})은 상위 지번 행에 나옵니다. 토양 접수 화면을 한 번 열면 하위필지로 옮겨집니다.`, 'warning');
        }

        // 묶음에 나중에 넣은 지번의 빈 칸을 채우고, 값이 갈린 칸은 알린다 (SLS-1-312)
        // IDB 를 못 읽고 LS 사본으로 연 화면은 기준값이 IDB 와 다를 수 있다 — 채우지 않는다.
        // 채운 값은 저장을 건너뛰어도 다음 사용자 저장의 차이에 섞여 들어간다.
        const rec = snap.fallback || snap.unsettled ? { filled: 0, conflicts: [] } : this.reconcileBundleResults();
        if (rec.filled > 0) this.saveTestResults();
        if (rec.conflicts.length > 0) {
            const head = rec.conflicts.slice(0, 3)
                .map(c => `묶음 ${c.label} ${c.field === 'landClass1' ? '경지구분' : (this.fieldRanges?.[c.field]?.label || c.field)}`).join(', ');
            const tail = rec.conflicts.length > 3 ? ` 외 ${rec.conflicts.length - 3}건` : '';
            window.showToast?.(`⚠️ 한 시료 묶음 안에 값이 서로 다른 칸이 있습니다: ${head}${tail}. 확인 후 한 번 다시 입력하세요.`, 'warning');
        }
    }

    loadSampleLogs(data = localStorage.getItem(`soilSampleLogs_${this.selectedYear}`)) {
        try {
            if (!data) return [];
            const parsed = JSON.parse(data);
            if (!Array.isArray(parsed)) return [];
            // 접수번호 오름차순 정렬 (숫자 우선, F접두사 포함, -N 접미사 포함)
            return parsed.sort((a, b) => {
                const toNum = s => {
                    if (!s) return Infinity;
                    const str = String(s).replace(/^F/i, '');
                    const match = str.match(/^(\d+(?:\.\d+)?)-(\d+)$/);
                    if (match) return parseFloat(match[1]) + parseInt(match[2]) * 0.001;
                    const n = parseFloat(str);
                    return isNaN(n) ? Infinity : n;
                };
                return toNum(a.receptionNumber) - toNum(b.receptionNumber);
            });
        } catch (e) {
            (window.logger?.error || console.error)('토양 접수 데이터 로드 실패:', e);
            return [];
        }
    }

    /** 결과와 행 배치 표지를 읽는다 — 상태는 바꾸지 않는다(_install 이 들인다). */
    async loadTestResults() {
        // IDB 우선 (init에서 마이그레이션 완료 보장)
        const lsKey = `soilTestResults_${this.selectedYear}`;
        // 진행 중 저장이 끝난 뒤 읽는다 — 끝나기 전 값을 기준으로 삼으면 다음 저장이 충돌로 오판한다
        if (this._saveChain) { await this._saveChain.catch(() => {}); }
        let map = null;
        const idb = window.AnalysisDB?.isReady?.();
        if (idb) {
            try {
                map = (await window.AnalysisDB.getMap('soil', this.selectedYear)) || {};
                window.SoilResultRemap.healMirror(this.selectedYear, map);
            } catch (e) {
                (window.logger?.warn || console.warn)('IDB 검정 결과 로드 실패, LS 폴백:', e);
            }
        }
        const fallback = idb && !map;
        if (!map && window.SoilResultRemap.mirrorStale(this.selectedYear)) {
            // 사본이 결과 이동 전 배치일 수 있다 — 보여 주면 다른 작물의 결과가 붙는다
            window.showToast?.('검정결과 기본 저장소를 읽지 못했고 백업 사본은 최신이 아니라 결과를 표시하지 않습니다. 화면을 다시 열어 주세요.', 'error');
            map = {};
        }
        if (!map) {
            try { map = JSON.parse(localStorage.getItem(lsKey) || '{}') || {}; }
            catch (e) {
                (window.logger?.error || console.error)('검정 결과 로드 실패:', e);
                map = {};
            }
        }
        // 행 구성 표지는 결과 행이 아니다 — 떼어 두고 저장할 때 그대로인지 본다 (soil-result-remap.js)
        return { ...window.SoilResultRemap.splitLayout(map), fallback };
    }

    /**
     * 검정 결과 저장: 바뀐 행만 비교 후 쓰기로 저장한다 (SLS-1-314).
     * 통째로 덮어쓰면 다른 창(토양 접수 수정)이 옮겨 둔 결과를 이 창의 옛 값이 되돌린다.
     * 다른 창이 그사이 바꿨으면 다시 불러온 뒤 입력을 새 자리에 다시 얹는다(_reapplyAfterConflict).
     * 동기 호출 호환을 위해 inner는 fire-and-forget, 저장끼리는 순서대로 잇는다.
     * @returns {Promise<boolean>} 이번 입력과 진행 중이던 앞 저장을 모두 썼는지 — false 면 안내는 여기서 띄웠다.
     *   바뀐 칸이 없어도 앞 저장이 진행 중이면 그 성패를 따른다 — 같은 값이 그 저장에 실려 있다 (SLS-1-326)
     */
    saveTestResults(attempt = 0) {
        const R = window.SoilResultRemap;
        let current;
        try { current = JSON.parse(JSON.stringify(this.testResults || {})); }
        catch { current = { ...(this.testResults || {}) }; }
        const synced = this._synced || {};
        const expected = {};
        const patch = { deletes: [], puts: {} };
        for (const k of new Set([...Object.keys(synced), ...Object.keys(current)])) {
            if (R.stableJson(synced[k]) === R.stableJson(current[k])) continue;
            expected[k] = synced[k];
            if (current[k] === undefined) patch.deletes.push(k);
            else patch.puts[k] = current[k];
        }
        const copied = new Map([...(this._copiedFields || [])].filter(([k]) => k in expected));
        this._copiedFields = new Map();
        if (Object.keys(expected).length === 0) return this._pendingOk || Promise.resolve(true);
        const year = this.selectedYear;
        const layout = this._layout;
        // 다음 저장이 이 저장을 기준으로 삼도록 바로 갱신한다 — 실패하면 다시 불러와 되돌린다
        this._synced = current;
        if (this._unsettled) { // 접수와 표지가 어긋났을 수 있어 새 자리를 셈할 수 없다
            this._afterRejectedSave(year, { expected, patch, layout, attempt, copied, rebase: false,
                reason: '다른 창의 접수 저장이 끝나지 않아' });
            return Promise.resolve(false);
        }
        const logsRaw = this._logsRaw;
        let saved = false;
        this._saveChain = (this._saveChain || Promise.resolve())
            .then(async () => {
                // 읽은 뒤 접수가 바뀌어 쓰려는 행 키가 다른 작물을 가리키면 쓰지 않는다.
                // 표지가 그대로인데 대상이 바뀌었으면 읽은 화면이 옛 접수 + 새 표지였다 — 표지로 옮길 수 없다
                const nowRaw = localStorage.getItem(`soilSampleLogs_${year}`);
                const same = nowRaw === logsRaw ? 'same' : this._sameRowTargets(logsRaw, nowRaw, Object.keys(expected));
                if (same === 'siblings') return { conflict: true }; // 묶음 등 형제 관계만 바뀜 — 복사본을 다시 셈한다
                if (same !== 'same') {
                    const { map } = await R.readResults(year);
                    const moved = map && R.stableJson(map[R.LAYOUT_KEY]) !== R.stableJson(layout);
                    return { conflict: true, rebase: !!moved };
                }
                // 읽을 때 IDB 가 잠깐 실패했어도 저장은 IDB 로 — LS 에만 쓰면 다음에 IDB 를 읽을 때 사라진다
                // 표지도 비교한다 — 접수 수정으로 행 자리가 바뀌었으면 옛 배치의 키로 쓰지 않는다
                return R.commit(year, window.AnalysisDB?.isReady?.() ? 'idb' : 'ls', { ...expected, [R.LAYOUT_KEY]: layout }, patch);
            })
            .then((res) => {
                if (res.ok) { saved = true; return; }
                if (!res.conflict) {
                    (window.logger?.error || console.error)('검정 결과 저장 실패:', res.error);
                    window.showToast?.('검정 결과를 저장하지 못했습니다. 다시 불러옵니다.', 'error');
                    if (year === this.selectedYear) this.reloadFromStorage();
                    return;
                }
                // 체인 밖에서 — 다시 읽기는 이 체인이 끝나기를 기다린다
                this._afterRejectedSave(year, { expected, patch, layout, attempt, copied, rebase: res.rebase !== false });
            })
            .catch((e) => {
                (window.logger?.error || console.error)('검정 결과 저장 실패:', e);
                window.showToast?.('검정 결과를 저장하지 못했습니다.', 'error');
            });
        const mine = this._saveChain.then(() => saved);
        const all = this._pendingOk ? Promise.all([this._pendingOk, mine]).then(([a, b]) => a && b) : mine;
        this._pendingOk = all;
        all.then(() => { if (this._pendingOk === all) this._pendingOk = null; });
        return all;
    }

    /**
     * 저장이 막힌 입력을 다시 불러온 화면에 얹는다. 옛 배치의 키는 표지의 moves 로 새 키가 되고,
     * 그 자리가 입력 전 값 그대로일 때만 얹는다 — 지워진 작물이거나 다른 창이 같은 칸을 고쳤으면 버리고 알린다.
     * 형제 복사본은 버리고 지금의 형제 관계로 다시 복사한다(묶음이 풀렸으면 복사하지 않는다).
     * 다시 읽기는 셀을 떠난 뒤에 한다 — 다음 셀에 입력하던 값이 다시 그리기로 사라지지 않게.
     */
    async _afterRejectedSave(year, { expected, patch, layout, attempt, copied, rebase, reason = '다른 창에서 검정결과나 접수가 바뀌어' }) {
        const R = window.SoilResultRemap;
        if (!rebase) {
            window.showToast?.(`⚠️ ${reason} 방금 입력은 저장하지 않았습니다. 다시 불러옵니다.`, 'warning');
            this.reloadFromStorage();
            return;
        }
        await this._reloadWhenIdle();
        const moves = attempt < 3 && year === this.selectedYear && !this._unsettled
            ? R.movesBetween(layout, this._layout) : null;
        const rows = new Set((this.allRows || []).map(r => r.key));
        // 직접 입력한 칸만 — 복사한 값 그대로인 칸은 버리고 아래에서 지금의 형제에게 다시 복사한다.
        // 복사 값과 같은 값을 직접 넣었으면 구분할 수 없다 — 원본 작물이 지워지면 그 칸은 버려진다
        const directFields = (k) => {
            if (!(k in patch.puts)) return null; // 행 삭제
            const before = expected[k] || {};
            const marks = copied.get(k);
            return Object.entries(patch.puts[k]).filter(([f, v]) =>
                R.stableJson(before[f]) !== R.stableJson(v) && marks?.get(f) !== R.stableJson(v));
        };
        const direct = Object.keys(expected).filter(k => { const d = directFields(k); return d === null || d.length > 0; });
        let applied = 0;
        for (const k of direct) {
            const nk = moves ? (k in moves ? moves[k] : k) : null;
            if (!nk || !rows.has(nk)) continue;
            const fields = directFields(k);
            // 다른 창이 같은 칸을 고쳤으면 버린다 — 같은 행의 다른 칸만 바뀌었으면 그 위에 얹는다
            const now = this._synced?.[nk];
            const rowDeleted = expected[k] !== undefined && now === undefined;
            const untouched = fields === null
                ? R.stableJson(now) === R.stableJson(expected[k])
                : !rowDeleted && fields.every(([f]) => R.stableJson(now?.[f]) === R.stableJson(expected[k]?.[f]));
            if (!untouched) continue;
            if (fields === null) {
                delete this.testResults[nk];
            } else {
                // 지금 값(= 입력 전 값 + 앞 행이 방금 복사한 칸) 위에 얹는다
                this.testResults[nk] = { ...(this.testResults[nk] || {}), ...Object.fromEntries(fields) };
                fields.forEach(([field, value]) => this.writeToSiblings(nk, field, value));
            }
            applied++;
        }
        if (applied > 0) {
            this.render();
            this.validateAllRanges?.();
            this.saveTestResults(attempt + 1);
        }
        if (applied < direct.length) {
            window.showToast?.(`⚠️ 다른 창에서 검정결과나 접수가 바뀌어 방금 입력 중 ${direct.length - applied}행(지워졌거나 다른 창이 고친 행)은 저장하지 않았습니다. 확인 후 다시 입력하세요.`, 'warning');
        } else if (applied > 0) {
            window.showToast?.('다른 창의 수정에 맞춰 방금 입력을 다시 저장했습니다.', 'info');
        }
    }

    /** 셀에 입력 중이 아니게 된 뒤의 다시 읽기가 끝나면 풀린다 */
    _reloadWhenIdle() {
        return new Promise((resolve) => {
            (this._afterReload ||= []).push(resolve);
            this.reloadFromStorage()?.catch((e) => (window.logger?.error || console.error)('검정 결과 다시 읽기 실패:', e));
        });
    }

    /**
     * 두 접수본에서 행 키들이 같은 곳을 가리키는가.
     * 'same' / 'siblings' = 필지·하위 지번·작물은 같고 결과를 함께 쓰는 관계(묶음·접수번호·경지구분)만 다름 / 'different'
     */
    _sameRowTargets(rawA, rawB, keys) {
        const R = window.SoilResultRemap;
        const SB = window.SampleBundle;
        const targets = (raw) => {
            const m = new Map();
            let logs = [];
            try { logs = JSON.parse(raw || '[]'); } catch { /* 깨진 접수본은 아무 행도 없는 것으로 본다 */ }
            for (const log of Array.isArray(logs) ? logs : []) {
                const kin = R.stableJson([SB.bundleIdOf(log), String(log.receptionNumber || '').replace(/-\d+$/, ''), SB.landClassOf(log)]);
                for (const r of R.rowsOf(log)) {
                    m.set(r.key, { at: R.stableJson([r.parcel?.lotAddress ?? null, r.subLot?.lotAddress ?? null, r.crop]), kin });
                }
            }
            return m;
        };
        const a = targets(rawA), b = targets(rawB);
        let result = 'same';
        for (const k of keys) {
            if (k === R.LAYOUT_KEY) continue;
            const x = a.get(k), y = b.get(k);
            if (x?.at !== y?.at) return 'different';
            if (x?.kin !== y?.kin) result = 'siblings';
        }
        return result;
    }

    /**
     * 다른 창이 접수나 결과를 바꿨을 때 — 화면에 보이던 레코드(와 같은 접수의 새 레코드)를 그대로 다시 연다.
     * 셀에 입력하는 중이면 그 셀을 떠난 뒤에 한다 — 다시 그리면 입력 중인 값이 저장되지 않고 사라진다.
     * force = 저장이 막혀 이미 알린 경우.
     */
    reloadFromStorage({ force = false } = {}) {
        const typing = () => document.activeElement?.isContentEditable && this.tableBody?.contains(document.activeElement);
        if (typing() && !force) { this._reloadAfterEdit = true; return null; }
        if (this._reloading) { this._reloadAgain = true; return this._reloading; }
        this._reloading = (async () => {
            do {
                this._reloadAgain = false;
                const snap = await this._readSnapshot();
                // 읽는 사이 셀에 들어갔으면 들이지 않는다 — 화면은 옛 행인데 상태만 바뀌면 입력이 엉뚱한 행에 간다
                if (typing() && !force) { this._reloadAfterEdit = true; return; }
                const f = this._shownFilter;
                if (f) {
                    this.preSelectedLogIds = new Set(snap.logs
                        .filter(l => f.ids.has(l.id) || (l.groupId && f.groups.has(l.groupId)))
                        .map(l => l.id));
                }
                this._install(snap);
                this._reloadAfterEdit = false;
                this.render();
                this.validateAllRanges?.();
            } while (this._reloadAgain);
        })().finally(() => {
            this._reloading = null;
            // 읽기가 실패해도 기다리는 쪽을 푼다 — 다시 얹기는 옛 표지로 다시 시도하다 한도에서 알리고 멈춘다
            if (!this._reloadAfterEdit) {
                const waiting = this._afterReload || [];
                this._afterReload = [];
                waiting.forEach(resolve => resolve());
            }
        });
        return this._reloading;
    }

    /**
     * 접수 데이터를 필지 단위로 flat 행 목록으로 변환
     */
    buildFlatRows() {
        // 결과 복사(syncToSiblings)는 화면에 없는 행에도 닿아야 한다 — 토양 목록에서 묶음의 일부만
        // 골라 열어도 나머지 번호에 같은 결과가 들어가야 한다 (SLS-1-312). 그래서 전체 행을 따로 둔다.
        // 행 key는 레코드 id·필지·작물 위치로 정해지므로 화면 행과 전체 행의 key가 같다.
        const preselected = this.preSelectedLogIds && this.preSelectedLogIds.size > 0 ? this.preSelectedLogIds : null;
        this.allRows = [];
        for (const log of this.sampleLogs) this.allRows.push(...this._rowsForLog(log));
        this._bundleIndex = window.SampleBundle.indexBundles(this.sampleLogs);
        // 토양 접수 대장에서 선택된 ID가 있으면 해당 로그만 표시
        this.flatRows = preselected ? this.allRows.filter(r => preselected.has(r.log.id)) : [...this.allRows];
        if (preselected) {
            this._shownFilter = {
                ids: new Set(preselected),
                groups: new Set(this.sampleLogs.filter(l => preselected.has(l.id) && l.groupId).map(l => l.groupId))
            };
        }
        this.preSelectedLogIds = null;
    }

    /** 레코드 1건 → 흙토람 행들 (필지·작물·하위필지 펼침) */
    _rowsForLog(log) {
        const rows = [];
        if (!log.parcels || log.parcels.length === 0) {
            // 접수번호에 '-숫자' 패턴이 있으면 하위필지로 인식 (예: 468-1)
            const rNum = String(log.receptionNumber || '');
            const subLotMatch = rNum.match(/^(.+)-(\d+)$/);
            rows.push({
                key: window.SoilResultRemap.bareKey(log.id),
                displayNumber: log.receptionNumber,
                baseReceptionNumber: subLotMatch ? subLotMatch[1] : rNum,
                log: log,
                parcel: null,
                parcelIdx: 0,
                subLot: null,
                subLotIdx: -1,
                isSubLot: !!subLotMatch
            });
            return rows;
        }

        // 첫 번째 필지 첫 작물이 '필지', 이후 모든 항목(다른 필지 포함)은 '하위필지'
        // 접수번호에 '-숫자' 패턴이 있으면 (예: 468-1) 전체가 하위필지
        // 화면 번호는 목록·대장과 같은 `SoilLogRecord.subLotNumberAt`이다 (SLS-1-315) — 상위 작물은 접수번호,
        // 하위 지번 작물은 그 지번의 번호. 전에는 작물마다 +1이라 목록 `5-1`이 여기서는 `5-2`·`5-3`이 됐다.
        // ⚠️ `key`(결과 저장 키)·`isSubLot`(필지구분)은 종전 그대로다 — 번호만 바꾼다.
        const hasSubLotNumber = /^.+-\d+$/.test(String(log.receptionNumber || ''));
        let entryCounter = 0; // isSubLot 판정용 (0 = 첫 필지 첫 작물)
        for (let pi = 0; pi < log.parcels.length; pi++) {
            const parcel = log.parcels[pi];
            // 상위 작물을 모두 하위필지로 보내도 대표 지번 행은 남긴다 — `[] || …`는 []라 폴백이 안 걸린다 (SLS-1-315)
            const crops = (parcel.crops && parcel.crops.length > 0) ? parcel.crops : [{ name: '', area: '', code: '' }];

            for (let ci = 0; ci < crops.length; ci++) {
                rows.push({
                    key: window.SoilResultRemap.mainKey(log.id, pi, ci),
                    displayNumber: log.receptionNumber,
                    log: log,
                    parcel: parcel,
                    parcelIdx: pi,
                    crop: crops[ci],
                    cropIdx: ci,
                    subLot: null,
                    subLotIdx: -1,
                    isSubLot: hasSubLotNumber || entryCounter > 0
                });
                entryCounter++;
            }

            // 하위필지 (실제 하위 지번)
            if (parcel.subLots) {
                for (let si = 0; si < parcel.subLots.length; si++) {
                    // string 형식으로 저장된 subLot 정규화
                    const rawSub = parcel.subLots[si];
                    const sub = typeof rawSub === 'string'
                        ? { lotAddress: rawSub, crops: [] }
                        : rawSub;
                    const subCrops = (sub.crops && sub.crops.length > 0) ? sub.crops : [{ name: '', area: '', code: '' }];
                    const displayNumber = window.SoilLogRecord.subLotNumberAt(log, pi, si);

                    for (let sci = 0; sci < subCrops.length; sci++) {
                        rows.push({
                            key: window.SoilResultRemap.subKey(log.id, pi, si, sci),
                            displayNumber,
                            log: log,
                            parcel: parcel,
                            parcelIdx: pi,
                            crop: subCrops[sci],
                            cropIdx: sci,
                            subLot: sub,
                            subLotIdx: si,
                            isSubLot: true
                        });
                        entryCounter++;
                    }
                }
            }
        }
        return rows;
    }

    // ========================================
    // 렌더링
    // ========================================

    render() {
        if (!this.tableBody) return;

        if (this.flatRows.length === 0) {
            this.tableBody.innerHTML = '';
            if (this.emptyState) this.emptyState.style.display = 'flex';
            if (this.recordCount) this.recordCount.textContent = '0건';
            return;
        }

        if (this.emptyState) this.emptyState.style.display = 'none';
        if (this.recordCount) this.recordCount.textContent = `${this.flatRows.length}건`;

        const fragment = document.createDocumentFragment();

        for (let ri = 0; ri < this.flatRows.length; ri++) {
            const row = this.flatRows[ri];
            const tr = this.createTableRow(row, ri);
            fragment.appendChild(tr);
        }

        this.tableBody.innerHTML = '';
        this.tableBody.appendChild(fragment);

        // 기존 검정결과 범위 검증
        this.validateAllRanges();
    }

    createTableRow(row, rowIdx) {
        const tr = document.createElement('tr');
        tr.setAttribute('data-log-id', row.log.id);
        if (row.isSubLot) tr.classList.add('sublot-row');
        if (row.log.isComplete) tr.classList.add('row-completed');

        this._appendHeuktoramFixedCells(tr, row);
        this._appendHeuktoramResultCells(tr, row, rowIdx);
        return tr;
    }

    /** 고정 정보 셀(체크박스·접수번호·성명·주소·작물·경지구분·용도·면적·접수일자)을 tr에 추가 */
    _appendHeuktoramFixedCells(tr, row) {
        const isChecked = this.selectedKeys.has(row.key);

        // 체크박스
        const tdCheck = document.createElement('td');
        tdCheck.className = 'col-checkbox sticky-col';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = isChecked;
        cb.addEventListener('change', () => {
            if (cb.checked) {
                this.selectedKeys.add(row.key);
            } else {
                this.selectedKeys.delete(row.key);
            }
            this.updateSelectAllState();
        });
        tdCheck.appendChild(cb);
        tr.appendChild(tdCheck);

        // 접수번호
        const tdNum = document.createElement('td');
        tdNum.className = 'col-num sticky-col';
        tdNum.textContent = row.displayNumber || row.log.receptionNumber || '';
        // 한 시료 묶음 표시 (SLS-1-312) — 결과가 함께 바뀌는 이유를 화면에서 알 수 있게
        const bundle = this._bundleIndex?.get(window.SampleBundle.bundleIdOf(row.log));
        if (bundle) {
            tdNum.title = `한 시료로 묶음 ${bundle.label} — 검정결과가 함께 입력됩니다`;
            tdNum.classList.add('is-bundled');
            tdNum.dataset.bundle = bundle.label;
        }
        tr.appendChild(tdNum);

        // 성명
        const tdName = document.createElement('td');
        tdName.className = 'col-name sticky-col';
        tdName.textContent = row.log.name || '';
        tr.appendChild(tdName);

        // 필지주소
        const tdAddr = document.createElement('td');
        tdAddr.className = 'col-address sticky-col';
        if (row.isSubLot && row.subLot) {
            tdAddr.textContent = row.subLot.lotAddress || '';
            tdAddr.classList.add('sublot-indent');
        } else if (row.parcel) {
            tdAddr.textContent = row.parcel.lotAddress || '';
        }
        tr.appendChild(tdAddr);

        // 작물
        const tdCrop = document.createElement('td');
        tdCrop.className = 'col-crop sticky-col';
        tdCrop.textContent = row.crop?.name || '';
        tr.appendChild(tdCrop);

        // 경지구분
        const tdCat = document.createElement('td');
        tdCat.className = 'col-category sticky-col';
        tdCat.textContent = (row.parcel?.category || row.log.subCategory || '');
        tr.appendChild(tdCat);

        // 용도
        const tdPurpose = document.createElement('td');
        tdPurpose.className = 'col-purpose sticky-col';
        tdPurpose.textContent = (row.parcel?.purpose || row.log.purpose || '');
        tr.appendChild(tdPurpose);

        // 면적 (평→㎡ 변환)
        const tdArea = document.createElement('td');
        tdArea.className = 'col-area sticky-col';
        let displayArea = row.crop?.area || '';
        if (displayArea && row.crop?.unit === 'pyeong') {
            const parsed = parseFloat(displayArea);
            if (!isNaN(parsed)) displayArea = Math.round(parsed * PYEONG_TO_SQM);
        }
        tdArea.textContent = displayArea;
        tr.appendChild(tdArea);

        // 접수일자
        const tdDate = document.createElement('td');
        tdDate.className = 'col-date sticky-col';
        tdDate.textContent = row.log.date || '';
        tr.appendChild(tdDate);
    }

    /** 편집 가능한 검정 결과 셀들(contentEditable)을 tr에 추가 */
    _appendHeuktoramResultCells(tr, row, rowIdx) {
        const result = this.testResults[row.key] || {};

        // 경지구분/작물에 따라 필수 입력 필드 결정
        const requiredFields = this.getRequiredFields(
            row.parcel?.category || row.log.subCategory || '',
            row.crop?.name || ''
        );

        // 검정 결과 필드들 (편집 가능)
        for (let ci = 0; ci < this.resultFields.length; ci++) {
            const field = this.resultFields[ci];
            const td = document.createElement('td');
            const isRequired = requiredFields.has(field);
            const isHidden = this.hiddenFields.has(field) && !this.showAllColumns;
            td.className = `col-result editable-cell${isRequired ? ' required-field' : ''}${isHidden ? ' hideable-col hidden' : this.hiddenFields.has(field) ? ' hideable-col' : ''}`;
            td.setAttribute('data-row', rowIdx);
            td.setAttribute('data-col', ci);
            td.setAttribute('data-field', field);
            td.contentEditable = true;
            td.textContent = result[field] || '';

            // 포커스 이벤트
            td.addEventListener('focus', () => {
                this.focusedCell = { rowIdx, colIdx: ci };
                td.classList.add('focused');
            });
            td.addEventListener('blur', () => {
                td.classList.remove('focused');
                this.focusedCell = null;  // M-3: 포커스 해제 시 초기화
                this.handleCellEdit(row.key, field, td.textContent.trim());
            });

            // Enter 키로 아래 셀로 이동
            td.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    td.blur();
                    this.moveFocus(rowIdx + 1, ci, 1);
                } else if (e.key === 'Tab') {
                    e.preventDefault();
                    td.blur();
                    if (e.shiftKey) {
                        this.moveFocusResult(rowIdx, ci - 1, -1);
                    } else {
                        this.moveFocusResult(rowIdx, ci + 1, 1);
                    }
                }
            });

            tr.appendChild(td);
        }
    }

    moveFocus(rowIdx, colIdx, direction = 1) {
        // 다음 행/열로 포커스 이동
        if (colIdx >= this.resultFields.length) {
            colIdx = 0;
            rowIdx++;
        }
        if (colIdx < 0) {
            colIdx = this.resultFields.length - 1;
            rowIdx--;
        }
        if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;

        // 숨김 컬럼 건너뛰기 — while 루프로 스택 오버플로우 방지
        while (!this.showAllColumns && this.hiddenFields.has(this.resultFields[colIdx])) {
            colIdx += direction;
            if (colIdx >= this.resultFields.length) { colIdx = 0; rowIdx++; }
            if (colIdx < 0) { colIdx = this.resultFields.length - 1; rowIdx--; }
            if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;
        }

        const cell = this.tableBody?.querySelector(
            `td[data-row="${rowIdx}"][data-col="${colIdx}"]`
        );
        if (cell) {
            cell.focus();
            // 텍스트 선택
            const range = document.createRange();
            range.selectNodeContents(cell);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
        }
    }

    /**
     * Tab 키 전용 포커스 이동
     * - 이동 범위: pH(index 3) ~ cec(index 13)
     * - cec에서 Tab → 다음 행의 pH
     * - isSubLot=true 행은 건너뜀 (syncToSiblings가 값 복사 담당)
     */
    moveFocusResult(rowIdx, colIdx, direction = 1) {
        const START_COL = this.resultFields.indexOf('pH');   // 3
        const END_COL   = this.resultFields.indexOf('cec');  // 13
        // 최대 반복 횟수: 전체 행 × 범위 열 수 (무한루프 방지)
        const maxIter = (this.flatRows.length + 1) * (END_COL - START_COL + 2);
        let iter = 0;

        while (iter++ < maxIter) {
            // 열 범위 벗어나면 행 이동
            if (direction >= 0 && colIdx > END_COL) {
                colIdx = START_COL;
                rowIdx++;
            } else if (direction < 0 && colIdx < START_COL) {
                colIdx = END_COL;
                rowIdx--;
            }

            if (rowIdx < 0 || rowIdx >= this.flatRows.length) return;

            // isSubLot 행 건너뛰기
            if (this.flatRows[rowIdx]?.isSubLot) {
                rowIdx += direction;
                colIdx = direction >= 0 ? START_COL : END_COL;
                continue;
            }

            // 숨김 컬럼 건너뛰기
            if (!this.showAllColumns && this.hiddenFields.has(this.resultFields[colIdx])) {
                colIdx += direction;
                continue;
            }

            // 유효한 셀 발견 → 포커스 이동
            const cell = this.tableBody?.querySelector(
                `td[data-row="${rowIdx}"][data-col="${colIdx}"]`
            );
            if (cell) {
                cell.focus();
                const range = document.createRange();
                range.selectNodeContents(cell);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
            }
            return;
        }
    }

    handleCellEdit(key, field, value) {
        if (!this.testResults[key]) {
            this.testResults[key] = {};
        }
        let sanitized = value.slice(0, window.SampleConstants?.VALIDATION?.MAX_CELL_INPUT_LENGTH ?? 200);

        // 최소값 미만/음수 입력 시 min으로 자동 보정
        const range = this.fieldRanges[field];
        if (range && sanitized.trim() !== '') {
            const num = parseFloat(sanitized);
            if (!isNaN(num) && num < range.min) {
                const original = num;
                sanitized = String(range.min);
                const rowIdx = this.flatRows.findIndex(r => r.key === key);
                const colIdx = this.resultFields.indexOf(field);
                const cell = this.tableBody?.querySelector(`td[data-row="${rowIdx}"][data-col="${colIdx}"]`);
                if (cell && cell.textContent !== sanitized) {
                    cell.textContent = sanitized;
                }
                const unitText = range.unit ? ` ${range.unit}` : '';
                if (window.showToast) {
                    window.showToast(`ℹ️ ${range.label}: ${original}${unitText} → 최소값 ${range.min}${unitText}으로 보정됨`, 'info');
                }
            }
        }

        this.testResults[key][field] = sanitized;
        this.syncToSiblings(key, field, sanitized);
        this.saveTestResults();

        // 범위 검증
        this.validateFieldRange(key, field, sanitized);
    }

    validateFieldRange(key, field, value) {
        const range = this.fieldRanges[field];
        if (!range) return; // 범위가 정의되지 않은 필드는 스킵

        // 해당 셀 찾기
        const rowIdx = this.flatRows.findIndex(r => r.key === key);
        const colIdx = this.resultFields.indexOf(field);
        const cell = this.tableBody?.querySelector(`td[data-row="${rowIdx}"][data-col="${colIdx}"]`);

        if (!value || value.trim() === '') {
            // 빈 값이면 경고 제거
            if (cell) cell.classList.remove('out-of-range');
            return;
        }

        const num = parseFloat(value);
        if (isNaN(num)) {
            if (cell) cell.classList.remove('out-of-range');
            return;
        }

        const unitText = range.unit ? ` ${range.unit}` : '';

        if (num < range.min || num > range.max) {
            // 범위 초과
            if (cell) cell.classList.add('out-of-range');
            if (window.showToast) window.showToast(`⚠️ ${range.label}: ${num}${unitText} → 입력 범위 ${range.min} ~ ${range.max}${unitText}`, 'warning');
        } else {
            // 범위 내
            if (cell) cell.classList.remove('out-of-range');
        }
    }

    validateAllRanges() {
        for (const [key, result] of Object.entries(this.testResults)) {
            for (const field of Object.keys(this.fieldRanges)) {
                if (result[field]) {
                    this.validateFieldRange(key, field, result[field]);
                }
            }
        }
    }

    /**
     * 검정결과를 함께 쓰는 행 — 판정은 SampleBundle.isResultSibling 하나다.
     *  - 같은 레코드, 같은 본번(468, 468-1)
     *  - 같은 「한 시료 묶음」(sampleBundleId) + 같은 경지구분 (SLS-1-312). groupId는 보지 않는다.
     * 화면에 없는 행(토양 목록에서 일부만 골라 연 경우)에는 같은 묶음에만 복사한다 —
     * 동명이번호를 목록에서 골라 구분했는데 본번만 같은 다른 접수에 쓰면 안 된다.
     */
    siblingRowsOf(row) {
        if (!row) return [];
        const SB = window.SampleBundle;
        const visible = new Set((this.flatRows || []).map(r => r.key));
        const bundle = SB.bundleIdOf(row.log);
        return (this.allRows || this.flatRows).filter(r => {
            if (r.key === row.key || !SB.isResultSibling(row.log, r.log)) return false;
            return visible.has(r.key) || r.log === row.log || (bundle !== '' && SB.bundleIdOf(r.log) === bundle);
        });
    }

    syncToSiblings(key, field, value) {
        this.updateSiblingCells(this.writeToSiblings(key, field, value), field, value);
    }

    /** 형제 행에 값만 쓴다 — 끝에 render()하는 일괄 경로용(행마다 셀을 고치지 않는다) */
    writeToSiblings(key, field, value) {
        const editedRow = (this.allRows || this.flatRows).find(r => r.key === key);
        if (!editedRow) return [];
        const siblingRows = this.siblingRowsOf(editedRow);
        // 복사본(칸·값) — 저장이 막혀 다시 얹을 때는 버리고 그때의 형제 관계로 다시 복사한다 (SLS-1-314).
        // 값을 적어 두는 것은 같은 칸을 나중에 직접 고쳤으면 직접 입력으로 보기 위해서다
        const marks = (this._copiedFields ||= new Map());
        const json = window.SoilResultRemap.stableJson(value);
        siblingRows.forEach(r => { if (!marks.has(r.key)) marks.set(r.key, new Map()); marks.get(r.key).set(field, json); });
        for (const sibling of siblingRows) {
            if (!this.testResults[sibling.key]) {
                this.testResults[sibling.key] = {};
            }
            this.testResults[sibling.key][field] = value;
        }
        return siblingRows;
    }

    /**
     * 묶음 안의 빈 칸을 묶음 값으로 채운다 (SLS-1-312).
     * 결과를 입력한 뒤 그룹 수정으로 묶음에 넣은 지번은 복사를 받은 적이 없어 비어 있다.
     * 값이 하나로 모이는 칸만 채우고, 서로 다른 값이 있는 칸은 건드리지 않고 알린다(덮어쓰지 않는다).
     * 경지구분이 섞인 묶음은 아무것도 채우지 않고 field 'landClass1' 충돌로 알린다.
     * @returns {{filled: number, conflicts: Array<{label: string, field: string}>}}
     */
    reconcileBundleResults() {
        const out = { filled: 0, conflicts: [] };
        const SB = window.SampleBundle;
        const byBundle = new Map();
        (this.allRows || []).forEach(r => {
            const id = SB.bundleIdOf(r.log);
            if (!id) return;
            if (!byBundle.has(id)) byBundle.set(id, []);
            byBundle.get(id).push(r);
        });
        byBundle.forEach((bundleRows) => {
            const label = SB.labelOf([...new Set(bundleRows.map(r => r.log))]);
            // 직접 입력과 같은 경계: 경지구분이 섞인 묶음은 손상된 자료로 보고 채우지 않는다
            if (new Set(bundleRows.map(r => SB.landClassOf(r.log))).size > 1) {
                out.conflicts.push({ label, field: 'landClass1' });
                return;
            }
            for (const field of this.resultFields) {
                const values = new Set();
                bundleRows.forEach(r => {
                    const v = (this.testResults[r.key] || {})[field];
                    if (v != null && String(v).trim() !== '') values.add(String(v));
                });
                if (values.size === 0) continue;
                if (values.size > 1) { out.conflicts.push({ label, field }); continue; }
                const [only] = values;
                bundleRows.forEach(r => {
                    const cur = (this.testResults[r.key] || {})[field];
                    if (cur != null && String(cur).trim() !== '') return;
                    if (!this.testResults[r.key]) this.testResults[r.key] = {};
                    this.testResults[r.key][field] = only;
                    out.filled++;
                });
            }
        });
        return out;
    }

    updateSiblingCells(siblingRows, field, value) {
        const siblingKeys = new Set(siblingRows.map(r => r.key));
        for (let i = 0; i < this.flatRows.length; i++) {
            if (siblingKeys.has(this.flatRows[i].key)) {
                const row = this.tableBody?.querySelectorAll('tr')[i];
                if (row) {
                    const cell = row.querySelector(`[data-field="${field}"]`);
                    if (cell && cell !== document.activeElement) {
                        cell.textContent = value;
                    }
                }
            }
        }
    }

    // ========================================
    // 붙여넣기 처리
    // ========================================

    handlePaste(event) {
        if (!this.focusedCell) return;

        const activeEl = document.activeElement;
        if (!activeEl || !activeEl.classList.contains('editable-cell')) return;

        event.preventDefault();

        const clipData = event.clipboardData || window.clipboardData;
        const text = clipData.getData('text/plain');
        if (!text) return;

        const rows = text.split(/\r?\n/).filter(r => r.length > 0);
        let startRow = this.focusedCell.rowIdx;
        let startCol = this.focusedCell.colIdx;

        let pastedCount = 0;

        for (let ri = 0; ri < rows.length; ri++) {
            const targetRow = startRow + ri;
            if (targetRow >= this.flatRows.length) break;

            const cols = rows[ri].split('\t');
            for (let ci = 0; ci < cols.length; ci++) {
                const targetCol = startCol + ci;
                if (targetCol >= this.resultFields.length) break;

                const field = this.resultFields[targetCol];
                const value = cols[ci].trim().slice(0, window.SampleConstants?.VALIDATION?.MAX_CELL_INPUT_LENGTH ?? 200);
                const rowKey = this.flatRows[targetRow].key;

                if (!this.testResults[rowKey]) {
                    this.testResults[rowKey] = {};
                }
                this.testResults[rowKey][field] = value;
                this.syncToSiblings(rowKey, field, value);

                // UI 업데이트
                const cell = this.tableBody?.querySelector(
                    `td[data-row="${targetRow}"][data-col="${targetCol}"]`
                );
                if (cell) {
                    cell.textContent = value;
                    cell.classList.add('paste-highlight');
                    setTimeout(() => cell.classList.remove('paste-highlight'), 1500);
                }
                pastedCount++;
            }
        }

        this.saveTestResults().then(ok => {
            if (ok && pastedCount > 0) window.showToast?.(`${pastedCount}개 셀에 데이터를 붙여넣었습니다.`, 'success');
        });
    }

    /**
     * contentEditable 셀에서 (선택) 시작 경계 앞에 텍스트가 없으면(맨 앞) true.
     * moveFocus 진입 시 전체 선택 상태여도 시작 경계가 셀 앞이면 true → 좌측 즉시 이동.
     */
    _caretAtCellStart(el) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return false;
        try {
            const r = sel.getRangeAt(0);
            const pre = r.cloneRange();
            pre.selectNodeContents(el);
            pre.setEnd(r.startContainer, r.startOffset);
            return pre.toString().length === 0;
        } catch { return false; }
    }

    /**
     * contentEditable 셀에서 (선택) 끝 경계 뒤에 텍스트가 없으면(맨 뒤) true.
     * 전체 선택 상태여도 끝 경계가 셀 뒤면 true → 우측 즉시 이동.
     */
    _caretAtCellEnd(el) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0) return false;
        try {
            const r = sel.getRangeAt(0);
            const post = r.cloneRange();
            post.selectNodeContents(el);
            post.setStart(r.endContainer, r.endOffset);
            return post.toString().length === 0;
        } catch { return false; }
    }

    handleKeydown(e) {
        // Arrow key navigation in editable cells
        const activeEl = document.activeElement;
        if (!activeEl || !activeEl.classList.contains('editable-cell')) return;

        // IME(한글 등) 조합 중 방향키는 후보/조합 확정용이므로 셀 이동으로 가로채지 않음
        if (e.isComposing) return;

        if (!this.focusedCell) return;

        const { rowIdx, colIdx } = this.focusedCell;

        if (e.key === 'ArrowDown') {
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx + 1, colIdx);
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            activeEl.blur();
            this.moveFocus(rowIdx - 1, colIdx);
        } else if (e.key === 'ArrowLeft') {
            // 커서(또는 선택 시작)가 셀 맨 앞일 때만 왼쪽 셀로 이동.
            // 값 중간의 collapsed 커서는 기본 동작(텍스트 커서 좌로 이동) 유지 → 오타 수정 가능.
            if (this._caretAtCellStart(activeEl)) {
                e.preventDefault();
                activeEl.blur();
                this.moveFocus(rowIdx, colIdx - 1, -1);
            }
        } else if (e.key === 'ArrowRight') {
            // 커서(또는 선택 끝)가 셀 맨 뒤일 때만 오른쪽 셀로 이동.
            if (this._caretAtCellEnd(activeEl)) {
                e.preventDefault();
                activeEl.blur();
                this.moveFocus(rowIdx, colIdx + 1, 1);
            }
        }
    }

    // ========================================
    // 전체 선택 / 일괄 적용
    // ========================================

    toggleSelectAll(checked) {
        this.selectedKeys.clear();
        if (checked) {
            for (const row of this.flatRows) {
                this.selectedKeys.add(row.key);
            }
        }
        // UI 업데이트
        const checkboxes = this.tableBody?.querySelectorAll('input[type="checkbox"]');
        checkboxes?.forEach(cb => { cb.checked = checked; });
        this.updateSelectAllState();
    }

    updateSelectAllState() {
        if (this.selectAllCheckbox) {
            this.selectAllCheckbox.checked =
                this.flatRows.length > 0 && this.selectedKeys.size === this.flatRows.length;
            this.selectAllCheckbox.indeterminate =
                this.selectedKeys.size > 0 && this.selectedKeys.size < this.flatRows.length;
        }
    }

    applyBulkValues() {
        if (this.selectedKeys.size === 0) {
            if (window.showToast) window.showToast('선택된 항목이 없습니다.', 'warning');
            return;
        }

        const testDate = this.bulkTestDateInput?.value || '';
        const usageCode = this.bulkUsageCodeSelect?.value || '0';
        let applied = 0;

        for (const key of this.selectedKeys) {
            if (!this.testResults[key]) this.testResults[key] = {};

            // 직접 입력과 같이 결과를 함께 쓰는 행(본번·묶음)에도 쓴다 — 묶음 일부만 고르면 갈린다 (SLS-1-312)
            if (testDate) {
                this.testResults[key].testDate = testDate;
                this.writeToSiblings(key, 'testDate', testDate);
            }
            this.testResults[key].usageCode = usageCode;
            this.writeToSiblings(key, 'usageCode', usageCode);
            applied++;
        }

        const saved = this.saveTestResults();
        this.render();
        saved.then(ok => ok && window.showToast?.(`${applied}건에 일괄 적용했습니다.`, 'success'));
    }

    // ========================================
    // 컬럼 표시/숨김
    // ========================================

    toggleHiddenColumns() {
        this.showAllColumns = !this.showAllColumns;
        this.applyColumnVisibility();

        const btn = this.toggleColumnsBtn;
        if (btn) {
            const icon = btn.querySelector('.material-icons-outlined');
            const label = btn.querySelector('.util-btn-label');
            if (icon) icon.textContent = this.showAllColumns ? 'visibility_off' : 'visibility';
            if (label) label.textContent = this.showAllColumns ? '간략보기' : '전체보기';
        }
    }

    applyColumnVisibility() {
        const allHideable = document.querySelectorAll('.hideable-col');
        allHideable.forEach(el => {
            if (this.showAllColumns) {
                el.classList.remove('hidden');
            } else {
                el.classList.add('hidden');
            }
        });
    }

    // ========================================
    // 주소 파싱
    // ========================================

    /**
     * 필지 주소를 시도/시군구/읍면동/리/지번으로 파싱
     * "경상북도 봉화군 봉화읍 문단리 699-2" 형식
     */
    /**
     * 지번 주소 분해 — src/shared/lot-address-parser.js 위임 (SLS-1-200)
     * 퇴·액비 검정결과 페이지가 같은 규칙을 써야 해서 공유 모듈로 뺐다.
     */
    parseLotAddress(lotAddress) {
        return window.parseLotAddress(lotAddress);
    }

    // ========================================
    // 용도구분/경지구분 변환
    // ========================================

    /**
     * 용도구분 문자열 → 흙토람 코드 변환
     */
    getUsageCode(purpose, resultUsageCode, bulkValue) {
        // 검정 결과에 개별 지정된 용도구분이 있으면 우선
        if (resultUsageCode !== undefined && resultUsageCode !== '') {
            return resultUsageCode;
        }
        // 네비게이션 바 용도구분 선택값 사용
        if (bulkValue !== undefined && bulkValue !== '') {
            return bulkValue;
        }
        // 기본: 일반적인토양검정
        return '0';
    }

    /**
     * 경지구분 → 흙토람 1차 경지구분
     */
    getCategoryCode(subCategory) {
        const map = {
            '논': '논', '밭': '밭', '과수': '과수',
            '시설': '시설', '임야': '임야', '성토': '밭'
        };
        return map[subCategory] || '밭';
    }

    /**
     * 경지구분/작물에 따른 필수 검정 필드 반환
     */
    getRequiredFields(category, cropName) {
        const common = ['pH', 'organicMatter', 'availableP', 'exK', 'exCa', 'exMg', 'ec'];
        if (cropName && cropName.includes('블루베리')) {
            return new Set([...common, 'cec']);
        }
        if (category === '논') {
            return new Set([...common, 'silica']);
        }
        // 밭, 과수, 시설, 임야, 성토 등
        return new Set([...common, 'limeReq']);
    }

    /**
     * 용도(목적) → 흙토람 경지구분 2차
     */
    getCategory2(purpose) {
        const map = {
            '무농약': '무농약', '유기': '유기', 'GAP': 'GAP',
            '저탄소': '저탄소'
        };
        return map[purpose] || '';
    }

    /**
     * 시행전후 결정
     * 용도구분이 0(일반적인토양검정)이면 빈값
     */
    getBeforeAfter(usageCode) {
        if (usageCode === '0' || usageCode === '') return '';
        // bulkBeforeAfterSelect 값('N'/'Y')을 BK3/BL3 범례 표기('전-N'/'후-Y')와 일치시켜 출력
        const v = this.bulkBeforeAfterSelect?.value || 'N';
        return v === 'Y' ? '후-Y' : '전-N';
    }

    // ========================================
    // 흙토람 서식 내보내기
    // ========================================

    async exportToHeuktoram() {
        // 선택된 행만 내보내기 (선택 없으면 전체)
        let targetRows = this.flatRows;
        if (this.selectedKeys.size > 0) {
            targetRows = this.flatRows.filter(r => this.selectedKeys.has(r.key));
        }

        if (targetRows.length === 0) {
            if (window.showToast) window.showToast('내보낼 데이터가 없습니다.', 'warning');
            return;
        }

        if (targetRows.length > 300) {
            if (!confirm(`${targetRows.length}건을 내보냅니다. 흙토람은 300건 이하를 권장합니다. 계속하시겠습니까?`)) {
                return;
            }
        }

        const consentCheck = this.checkOptionalConsent(targetRows);
        if (consentCheck.mixed.length > 0) {
            const list = consentCheck.mixed.join(', ');
            if (!confirm(`시료번호 ${list}: 같은 접수 안에서 흙토람 선택 동의가 행마다 다릅니다.\n흙토람에 올린 동의는 나중에 고칠 수 없습니다. 토양 접수에서 맞춘 뒤 내보내는 것을 권합니다.\n그대로 내보내시겠습니까?`)) {
                return;
            }
        }

        try {
            const wb = XLSX.utils.book_new();
            const wsData = this.buildWorksheetData(targetRows);
            const ws = XLSX.utils.aoa_to_sheet(sanitizeExcelAoa(wsData));

            // 열 너비 설정
            ws['!cols'] = this.getColumnWidths();

            // 3행(대분류), 4행(소분류) 헤더 배경색 + 셀 병합 적용
            this.applyHeaderStyles(ws, wsData);
            this.applyHeaderMerges(ws);

            // 1행(제목)·2행(안내문) 행 높이 설정 — 서식.xlsx 원본 기준
            ws['!rows'] = ws['!rows'] || [];
            // 실물 서식 값 그대로 (2026-12-17 서식, SLS-1-302).
            ws['!rows'][0] = { hpt: 31.5 };   // 1행 제목
            ws['!rows'][1] = { hpt: 351 };    // 2행 안내문
            ws['!rows'][2] = { hpt: 33 };     // 3행 헤더
            ws['!rows'][3] = { hpt: 33 };     // 4행 헤더

            // 1행(제목) 셀 스타일: 좌측 정렬 + 굵게 (서식.xlsx 원본 기준)
            const cellA1 = ws['A1'];
            if (cellA1) {
                cellA1.s = {
                    alignment: { horizontal: 'left' },
                    font: { bold: true, sz: 20, name: '맑은 고딕' }
                };
            }
            // 2행(안내문) 셀 스타일: 좌측·중앙 정렬 + wrapText
            const cellA2 = ws['A2'];
            if (cellA2) {
                cellA2.s = {
                    alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
                    // 실물은 굵은 빨강 + 아래 테두리다 (fontId 4 = <b/> + color indexed="10",
                    // borderId 4 = bottom thin). A1은 테두리가 없어 우연이 아니다.
                    // 경고문이 눈에 띄어야 사용자가 읽는다 (SLS-1-212).
                    font: { bold: true, sz: 11, color: { rgb: 'FFFF0000' }, name: '맑은 고딕' },
                    border: { bottom: { style: 'thin', color: { rgb: 'FF000000' } } }
                };
            }

            // 실물 서식의 시트명이다. 흙토람 파서가 이름으로 찾을 경우를 대비해 맞춘다
            // (퇴비 내보내기도 같은 이름을 쓴다). 공익직불제는 별개 서식이라 그대로 둔다.
            XLSX.utils.book_append_sheet(wb, ws, '검정정보일괄입력');

            // xlsx-js-style은 dataValidation을 출력하지 않으므로 JSZip으로 후처리하여
            // 사용자가 엑셀에서 용도구분(G열) 셀을 클릭 시 드롭다운이 나타나도록 함
            const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const validations = this.buildDataValidations(targetRows.length);
            // 검증 주입이 early-return 해도 포장 보정은 항상 거친다 (SLS-1-300)
            const patchedBuffer = await window.finalizeXlsxPackage(
                await this.injectDataValidations(arrayBuffer, validations));

            const fileName = `흙토람_토양검정_${this.selectedYear}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            this.downloadBuffer(patchedBuffer, fileName);

            if (window.showToast) {
                window.showToast(`${targetRows.length}건 흙토람 서식으로 내보냈습니다.`, 'success');
                if (consentCheck.nonMobile.length > 0) {
                    window.showToast(`휴대전화(010 11자리)가 아니어서 휴대전화 칸을 비운 시료번호: ${consentCheck.nonMobile.join(', ')}`, 'warning');
                }
            }
        } catch (e) {
            (window.logger?.error || console.error)('흙토람 내보내기 실패:', e);
            if (window.showToast) window.showToast('내보내기에 실패했습니다.', 'error');
        }
    }

    /**
     * 데이터 유효성 검사 규칙 목록 빌드.
     * F(용도구분)·G(시행 재배 전후)·AG(성토여부) 세 열에 목록 검증을 건다.
     *
     * ⚠️ 열 문자를 바꿀 때는 buildWorksheetData의 헤더 위치와 반드시 맞출 것.
     *    어긋나면 showErrorMessage="1" 때문에 사용자가 그 칸에 값을 넣지 못한다 —
     *    v1.14.0에서 실제로 시료번호(H)·암모니아태질소(AH) 입력이 막혔다(SLS-1-210).
     */
    buildDataValidations(dataRowCount) {
        if (dataRowCount <= 0) return [];
        const startRow = 5;
        // 실물은 열 전체를 검증한다(F3:F1048576 등). 데이터 행 수로 끊으면 사용자가
        // 엑셀에서 행을 덧붙였을 때 그 행에는 드롭다운도 오입력 차단도 없다.
        // 실물은 F·AG가 3행부터, G는 65525에서 끝난다. 우리는 5행~끝으로 균일하게 둔다.
        const endRow = 1048576;
        // 앞 둘은 실물처럼 **범례 셀 참조**를 쓴다. 범례(BG~BL)가 시트에 이미 있으므로
        // 목록을 두 벌로 두지 않는다.
        return [
            {
                // F열: 용도구분 코드 → BG3:BJ3 범례
                sqref: `F${startRow}:F${endRow}`,
                formula: '$BG$3:$BJ$3'
            },
            {
                // G열: 시행(재배)전후 → BK3:BL3 범례
                // 빈값 허용(allowBlank=1) — 용도구분 0(일반)일 때 사용 안 함
                sqref: `G${startRow}:G${endRow}`,
                formula: '$BK$3:$BL$3'
            },
            {
                // AG열: 성토여부. 2026-12-17 서식에서 U는 경작자 주소(시도)가 됐다 — U에 남기면 시도 입력이 막힌다
                sqref: `AG${startRow}:AG${endRow}`,
                options: ['미해당', '해당']
            }
        ];
    }

    /**
     * xlsx 파일은 ZIP 컨테이너이므로 JSZip으로 sheet XML을 풀어
     * <dataValidations> XML을 직접 삽입한 뒤 재압축한다.
     * SheetJS Community/xlsx-js-style이 dataValidation 출력을 지원하지 않아 사용.
     */
    async injectDataValidations(arrayBuffer, validations) {
        if (!validations || validations.length === 0) return arrayBuffer;
        const JSZip = window.JSZip;
        if (!JSZip) {
            (window.logger?.warn || console.warn)('JSZip 미사용. 드롭다운 적용 생략.');
            return arrayBuffer;
        }

        const zip = await JSZip.loadAsync(arrayBuffer);
        const sheetXmlPath = 'xl/worksheets/sheet1.xml';
        const sheetFile = zip.file(sheetXmlPath);
        if (!sheetFile) return arrayBuffer;

        let xml = await sheetFile.async('string');
        const dvXml = this.buildDataValidationsXml(validations);

        // Excel 스펙: dataValidations는 mergeCells 다음 위치에 와야 함
        if (xml.indexOf('</mergeCells>') !== -1) {
            xml = xml.replace('</mergeCells>', '</mergeCells>' + dvXml);
        } else if (xml.indexOf('</sheetData>') !== -1) {
            xml = xml.replace('</sheetData>', '</sheetData>' + dvXml);
        }

        zip.file(sheetXmlPath, xml);
        return await zip.generateAsync({ type: 'arraybuffer' });
    }

    /**
     * dataValidations XML 빌드
     * formula1 안의 인라인 목록은 큰따옴표로 감싸고 콤마로 구분 (Excel 스펙).
     * XML 안의 큰따옴표는 &quot;로 이스케이프.
     */
    buildDataValidationsXml(validations) {
        const parts = validations.map(v => {
            // formula가 있으면 셀 참조($BG$3:$BJ$3), 없으면 인라인 목록("가,나").
            // 참조는 따옴표로 감싸면 안 된다 — 감싸면 문자열 리터럴이 되어 드롭다운이 깨진다.
            const f1 = v.formula
                ? v.formula
                : `&quot;${v.options.join(',')}&quot;`;
            return (
                '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"'
                + ` sqref="${v.sqref}">`
                + `<formula1>${f1}</formula1>`
                + '</dataValidation>'
            );
        });
        return `<dataValidations count="${validations.length}">${parts.join('')}</dataValidations>`;
    }

    /**
     * ArrayBuffer를 Blob으로 변환 후 다운로드
     */
    downloadBuffer(arrayBuffer, fileName) {
        const blob = new Blob([arrayBuffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    /** H열 시료번호 — 작물 분할 접수(321-1)는 기본번호로 묶는다 */
    sampleNumberOf(row) {
        return row.baseReceptionNumber || String(row.log.receptionNumber || '').replace(/-\d+$/, '') || '';
    }

    /**
     * 내보내기 전 선택 동의 점검 (SLS-1-304).
     * mixed: 같은 시료번호 안에서 AW가 갈린 번호 — 단건 수정이 그룹 중 한 건만 바꾸면 생긴다. 어느 쪽이 맞는지 몰라 고치지 않는다.
     * nonMobile: 전화번호가 있지만 010 11자리가 아니어서 AU를 비운 번호.
     */
    checkOptionalConsent(rows) {
        const consentByNumber = new Map();
        const nonMobile = new Set();
        for (const row of rows) {
            const no = this.sampleNumberOf(row);
            const consent = row.log.heuktoramOptionalConsent === 'Y';
            if (!consentByNumber.has(no)) consentByNumber.set(no, new Set());
            consentByNumber.get(no).add(consent);
            if (hasPhone(row.log.phoneNumber) && !heuktoramMobile(row.log.phoneNumber)) nonMobile.add(no);
        }
        const mixed = [...consentByNumber].filter(([, set]) => set.size > 1).map(([no]) => no);
        return { mixed, nonMobile: [...nonMobile] };
    }

    buildWorksheetData(rows) {
        const collectYear = this.collectYearInput?.value || this.selectedYear;

        // 헤더 4행(제목·안내문·대분류·소분류)은 정적 템플릿 상수에서 생성
        const data = [
            makeWsRow({ 0: HEUKTORAM_WS_TITLE }),
            makeWsRow({ 0: HEUKTORAM_WS_GUIDE }),
            makeWsRow(HEUKTORAM_WS_HEADER3),
            makeWsRow(HEUKTORAM_WS_HEADER4),
        ];

        // 5행부터 데이터
        for (const row of rows) {
            data.push(this._buildHeuktoramDataRow(row, collectYear));
        }
        return data;
    }

    /**
     * 흙토람 양식 데이터 행 1건 생성 (A~AX = 0~49. AY~BL은 범례·빈 열이라 데이터 행에 없다).
     * @param {Object} row - { key, isSubLot, parcel, subLot, log, crop, baseReceptionNumber }
     * @param {string} collectYear
     * @returns {Array} 50열 데이터 행
     */
    _buildHeuktoramDataRow(row, collectYear) {
        const result = this.testResults[row.key] || {};
        const lotAddr = row.isSubLot && row.subLot
            ? (row.subLot.lotAddress || row.parcel?.lotAddress || '')
            : (row.parcel?.lotAddress || '');

        // isMountain 판정: subLot에도 있을 수 있고, parcel에도 있을 수 있음
        let isMountain = false;
        if (row.isSubLot && row.subLot) {
            isMountain = row.subLot.isMountain || false;
        } else if (row.parcel) {
            isMountain = row.parcel.isMountain || false;
        }

        const lotParsed = this.parseLotAddress(lotAddr);
        if (isMountain) lotParsed.isMountain = true;

        const category = row.parcel?.category || row.log.subCategory || '';
        const purpose = row.parcel?.purpose || row.log.purpose || '';
        const usageCode = this.getUsageCode(purpose, result.usageCode, this.bulkUsageCodeSelect?.value);
        const soiling = (result.soiling === '해당' || category === '성토') ? '해당' : '미해당';

        // 면적: 평 단위면 ㎡로 변환
        let areaM2 = row.crop?.area || '';
        if (areaM2 && row.crop?.unit === 'pyeong') {
            const parsed = parseFloat(areaM2);
            if (!isNaN(parsed)) areaM2 = Math.round(parsed * PYEONG_TO_SQM);
        }

        const dataRow = new Array(HEUKTORAM_WS_DATA_COLS).fill('');
        dataRow[0] = row.isSubLot ? '하위필지' : '필지';
        dataRow[1] = collectYear;
        dataRow[2] = row.log.date || '';
        dataRow[3] = (row.log.landClass1 && String(row.log.landClass1).trim()) || '농가의뢰';
        dataRow[4] = this.getCategoryCode(category);
        dataRow[5] = HEUKTORAM_WS_USAGE_LABELS[usageCode] || '일반적인토양검정-0';
        dataRow[6] = this.getBeforeAfter(usageCode);
        dataRow[7] = this.sampleNumberOf(row);
        dataRow[8] = lotParsed.sido;
        dataRow[9] = lotParsed.sigungu;
        dataRow[10] = lotParsed.eupmyeondong;
        dataRow[11] = lotParsed.ri;
        dataRow[12] = lotParsed.isMountain ? '산' : '';
        dataRow[13] = lotParsed.jibun1;
        dataRow[14] = lotParsed.jibun2;
        dataRow[15] = ''; // 주소매핑여부
        dataRow[16] = row.parcel?.note || ''; // 기타주소
        dataRow[17] = areaM2;
        dataRow[18] = result.testDate || '';
        // 경작자 성명(T)·주소(U~AB)는 접수 레코드에서 채운다. 생년월일·법인번호(AC~AE)는 이번 범위 밖이라 비운다.
        dataRow[19] = typeof row.log.name === 'string' ? row.log.name.trim() : '';
        heuktoramFarmerAddress(row.log.addressRoad || row.log.address, row.log.addressDetail)
            .forEach((v, k) => { dataRow[20 + k] = v; });
        dataRow[31] = row.crop?.name || row.crop?.code || '';
        dataRow[32] = soiling;
        dataRow[33] = result.clay || '';
        dataRow[34] = result.pH || '';
        dataRow[35] = result.organicMatter || '';
        dataRow[36] = result.availableP || '';
        dataRow[37] = result.exK || '';
        dataRow[38] = result.exCa || '';
        dataRow[39] = result.exMg || '';
        dataRow[40] = result.silica || '';
        dataRow[41] = result.ec || '';
        dataRow[42] = result.limeReq || '';
        dataRow[43] = result.NO3N || '';
        dataRow[44] = result.cec || '';
        dataRow[45] = result.NH4N || '';
        dataRow[47] = 'Y'; // 흙토람 제공(필수) — N이면 흙토람이 등록하지 않는다
        // 선택 동의는 토양 접수 폼 라디오가 쓴다(SLS-1-304). 정확히 'Y'만 동의.
        // 휴대전화(AU)는 동의와 무관하게 채운다 — 소유자 결정(미동의 행에도 개인정보가 나가는 점은 미해결).
        dataRow[48] = row.log.heuktoramOptionalConsent === 'Y' ? 'Y' : 'N';
        dataRow[46] = heuktoramMobile(row.log.phoneNumber);
        dataRow[49] = 'Y'; // 제3자 제공(필수)
        return dataRow;
    }

    getColumnWidths() {
        return [
            { wch: 12 }, // [0]  필지구분
            { wch: 10 }, // [1]  채취년도
            { wch: 20 }, // [2]  분석의뢰일(접수일자)
            { wch: 10 }, // [3]  경지구분 1차
            { wch: 8 },  // [4]  경지구분 2차
            { wch: 20 }, // [5]  용도구분 코드
            { wch: 16 }, // [6]  시행(재배)전후
            { wch: 10 }, // [7]  시료번호
            { wch: 12 }, // [8]  대상지 시도
            { wch: 10 }, // [9]  시군구
            { wch: 10 }, // [10] 읍면동
            { wch: 8 },  // [11] 리
            { wch: 10 }, // [12] 지번 구분
            { wch: 8 },  // [13] 지번1
            { wch: 8 },  // [14] 지번2
            { wch: 14 }, // [15] 주소매핑여부
            { wch: 10 }, // [16] 기타주소
            { wch: 10 }, // [17] 면적(㎡)
            { wch: 14 }, // [18] 토양검정일
            { wch: 10 }, // [19] 경작자명
            { wch: 12 }, // [20] 경작자 주소 시도
            { wch: 10 }, // [21] 시군구
            { wch: 10 }, // [22] 읍면동
            { wch: 12 }, // [23] 도로명
            { wch: 8 },  // [24] 본번
            { wch: 8 },  // [25] 부번
            { wch: 10 }, // [26] 동/층/호
            { wch: 20 }, // [27] (법정동, 공동주택명)
            { wch: 10 }, // [28] 조회용 경작자명
            { wch: 10 }, // [29] 생년월일
            { wch: 14 }, // [30] 법인번호
            { wch: 22 }, // [31] 작물명 또는 작물코드
            { wch: 12 }, // [32] 성토여부
            { wch: 10 }, // [33] 점토함량
            { wch: 6 },  // [34] pH
            { wch: 8 },  // [35] 유기물
            { wch: 10 }, // [36] 유효인산
            { wch: 12 }, // [37] 교환성 칼륨
            { wch: 12 }, // [38] 교환성 칼슘
            { wch: 12 }, // [39] 교환성 마그네슘
            { wch: 10 }, // [40] 유효규산
            { wch: 12 }, // [41] 전기전도도
            { wch: 12 }, // [42] 석회소요량
            { wch: 12 }, // [43] 질산태질소
            { wch: 12 }, // [44] 양이온 치환용량
            { wch: 12 }, // [45] 암모니아태 질소
            { wch: 14 }, // [46] 신청인 휴대전화번호
            { wch: 16 }, // [47] 흙토람 제공 동의(필수)
            { wch: 16 }, // [48] 흙토람 제공 동의(선택)
            { wch: 16 }, // [49] 제3자 제공동의(필수)
            // [50]~[56] AY~BE: 실물도 보이는 빈 열이다
            ...Array.from({ length: 7 }, () => ({ wch: 8 })),
            // [57]~[63] BF~BL: 실물은 숨김이다(SLS-1-210). 안 숨기면 사용자가 '일반적인토양검정-0'
            // 같은 범례를 입력할 데이터 열로 착각한다. 데이터 검증이 이 범례를 참조하므로 지우면 안 된다.
            ...Array.from({ length: 7 }, () => ({ wch: 12, hidden: true })),
        ];
    }

    /**
     * 엑셀 3행(대분류), 4행(소분류) 헤더에 배경색 적용
     */
    applyHeaderStyles(ws, wsData) {
        const colCount = wsData[0]?.length || HEUKTORAM_WS_COLS;

        // 3행 (인덱스 2): 대분류 - 회색 (서식.xlsx 원본 indexed=22 = #C0C0C0)
        const row3Style = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            font: { bold: true, sz: 10 },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        // 4행 (인덱스 3): 소분류 - 회색 (서식.xlsx 원본 indexed=22 = #C0C0C0)
        const row4Style = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            font: { bold: true, sz: 9 },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        // 데이터 행 스타일 (5행~): 가운데 정렬 + 테두리
        const dataStyle = {
            // 실물은 전 데이터 셀이 텍스트 서식이다(numFmtId 49). 없으면 사용자가 내보낸 뒤
            // 날짜 칸을 고칠 때 Excel이 일련번호로 바꿔 업로드가 깨진다 (SLS-1-212).
            // 퇴비 내보내기는 SLS-1-200에서 이미 강제했는데 토양만 빠져 있었다.
            numFmt: '@',
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        const rowCount = wsData.length;
        // 데이터 영역은 A~AX(0~49)만 스타일 적용, 빈 열(50~57)·코드 범례(BG~BL=58~63)는 무색
        const DATA_COL_END = HEUKTORAM_WS_DATA_COLS;

        for (let c = 0; c < colCount; c++) {
            const col = XLSX.utils.encode_col(c);

            // 3행 (엑셀 행3 = 인덱스 2) — 헤더 스타일은 데이터 영역(0~49)에만 적용
            const cell3Addr = col + '3';
            if (c < DATA_COL_END) {
                if (!ws[cell3Addr]) ws[cell3Addr] = { v: '', t: 's' };
                ws[cell3Addr].s = row3Style;
            } else if (ws[cell3Addr] && ws[cell3Addr].v !== '' && ws[cell3Addr].v !== undefined) {
                // 코드 범례 영역(BG3~BL3): 배경/굵기/테두리 없이 일반 셀 (서식.xlsx 원본 기준)
                // 빈 열(50~57)은 값이 항상 빈 문자열이라 이 분기를 타도 스타일이 부여되지 않음(무색 유지)
                ws[cell3Addr].s = {
                    font: { sz: 11, name: '맑은 고딕' },
                    alignment: { horizontal: 'center', vertical: 'center' }
                };
            }

            // 4행 (엑셀 행4 = 인덱스 3) — 데이터 영역만
            if (c < DATA_COL_END) {
                const cell4Addr = col + '4';
                if (!ws[cell4Addr]) ws[cell4Addr] = { v: '', t: 's' };
                ws[cell4Addr].s = row4Style;
            }

            // 5행~ 데이터 행: 데이터 영역(0~49)만 스타일 적용
            if (c < DATA_COL_END) {
                for (let r = 4; r < rowCount; r++) {
                    const addr = col + (r + 1);
                    if (!ws[addr]) ws[addr] = { v: '', t: 's' };
                    ws[addr].s = dataStyle;
                }
            }
        }
    }

    /**
     * 엑셀 3-4행 헤더 셀 병합 적용
     * 3행-4행 세로 병합: 단독 컬럼 (채취년도, 분석의뢰일 등)
     * 3행 가로 병합: 하위 분류가 있는 그룹 (경지구분, 대상지 주소 등)
     */
    applyHeaderMerges(ws) {
        // 흙토람 2026-12-17 실물 서식의 병합 35개 (tests/fixtures/heuktoram-soil-form.xlsx)
        const v = (c) => ({ s: { r: 2, c }, e: { r: 3, c } });              // 3행-4행 세로 병합
        const h = (c1, c2) => ({ s: { r: 2, c: c1 }, e: { r: 2, c: c2 } }); // 3행 가로 병합
        const merges = [
            // 1·2행은 데이터 끝(AX)이 아니라 AT(45)까지다 — 실물 그대로
            { s: { r: 0, c: 0 }, e: { r: 0, c: 45 } },  // A1:AT1
            { s: { r: 1, c: 0 }, e: { r: 1, c: 45 } },  // A2:AT2
            // A·B·C·H·M·P·Q·R·S·T, AF~AT, AU
            ...[0, 1, 2, 7, 12, 15, 16, 17, 18, 19].map(v),
            ...Array.from({ length: 15 }, (_, i) => v(31 + i)),
            v(46),
            h(3, 4),    // D3:E3 경지구분
            h(5, 6),    // F3:G3 용도구분
            h(8, 11),   // I3:L3 대상지 주소
            h(13, 14),  // N3:O3 지번
            h(20, 27),  // U3:AB3 경작자 주소
            h(28, 29),  // AC3:AD3 개인 (농업e지 조회용)
            h(47, 49),  // AV3:AX3 개인정보 수집 이용 제공 동의
        ];

        ws['!merges'] = (ws['!merges'] || []).concat(merges);
    }

    // ========================================
    // 공익직불제 이행점검 서식 내보내기 (40열, C열부터)
    // ========================================

    /**
     * 공익직불제 "직불제 이행점검 1차 신규입력" 양식으로 내보내기.
     * 검정값·토양검정일 등 데이터 소스는 흙토람 export(buildWorksheetData)와 동일.
     * 데이터는 C열(인덱스 2)부터, A·B열은 비움. 헤더 2단(대분류 2행, 소분류 3행).
     */
    async exportToGongik() {
        let targetRows = this.flatRows;
        if (this.selectedKeys.size > 0) {
            targetRows = this.flatRows.filter(r => this.selectedKeys.has(r.key));
        }

        if (targetRows.length === 0) {
            if (window.showToast) window.showToast('내보낼 데이터가 없습니다.', 'warning');
            return;
        }

        if (targetRows.length > 300) {
            if (!confirm(`${targetRows.length}건을 내보냅니다. 공익직불제 일괄등록은 1회 300건 이하를 권장합니다. 계속하시겠습니까?`)) {
                return;
            }
        }

        try {
            const wb = XLSX.utils.book_new();
            const wsData = this.buildGongikWorksheetData(targetRows);
            const ws = XLSX.utils.aoa_to_sheet(sanitizeExcelAoa(wsData));

            ws['!cols'] = this.getGongikColumnWidths();
            this.applyGongikHeaderStyles(ws, wsData);
            this.applyGongikHeaderMerges(ws);

            // 1행(안내문) 높이 — wrapText 멀티라인
            ws['!rows'] = ws['!rows'] || [];
            ws['!rows'][0] = { hpt: 150 };

            XLSX.utils.book_append_sheet(wb, ws, '일괄등록양식');

            const arrayBuffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
            const validations = this.buildGongikDataValidations(targetRows.length);
            // 검증 주입이 early-return 해도 포장 보정은 항상 거친다 (SLS-1-300)
            const patchedBuffer = await window.finalizeXlsxPackage(
                await this.injectDataValidations(arrayBuffer, validations));

            const fileName = `공익직불제_이행점검_${this.selectedYear}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            this.downloadBuffer(patchedBuffer, fileName);

            if (window.showToast) {
                window.showToast(`${targetRows.length}건 공익직불제 양식으로 내보냈습니다.`, 'success');
            }
        } catch (e) {
            (window.logger?.error || console.error)('공익직불제 내보내기 실패:', e);
            if (window.showToast) window.showToast('내보내기에 실패했습니다.', 'error');
        }
    }

    /**
     * 공익직불제 용도구분 코드 → 라벨 (흙토람 용도구분 라벨과 동일 기준)
     */
    getGongikUsageLabel(usageCode) {
        const usageLabels = {
            '0': '일반적인토양검정',
            '1': '토양개량제 규산',
            '2': '토양개량제 석회질',
            '3': '녹비작물'
        };
        return usageLabels[usageCode] || '일반적인토양검정';
    }

    /**
     * 공익직불제 시행전후 표기 (영문 BEFORE/AFTER).
     * 용도구분 0(일반)이면 빈값. 시행전후 미선택(해당없음)도 빈값.
     */
    getGongikBeforeAfter(usageCode) {
        // 공익직불제 양식 규칙: 용도구분=일반적인토양검정(0)이면 시행 후(AFTER)로 입력
        if (usageCode === '0' || usageCode === '') return 'AFTER';
        const v = this.bulkBeforeAfterSelect?.value || '';
        if (v === 'Y') return 'AFTER';
        if (v === 'N') return 'BEFORE';
        return '';
    }

    /**
     * 공익직불제 경지구분 1차 매핑.
     * row.log.landClass1 === '공익직불제' → '직불(일반)', 그 외 값은 원문 출력.
     */
    getGongikLandClass1(landClass1) {
        const v = (landClass1 && String(landClass1).trim()) || '';
        if (v === '공익직불제') return '직불(일반)';
        return v;
    }

    /**
     * 공익직불제 AOA(행 배열) 빌드.
     * 40개 데이터 컬럼을 C열(인덱스 2)부터 배치. A·B(0,1)는 비움.
     * 컬럼 절대 인덱스: C=2, D=3, ... AN=39.
     */
    buildGongikWorksheetData(rows) {
        const collector = this.collectorInput?.value || '';

        // 헤더 3행(안내문·대분류·소분류)은 C 기준 상대 컬럼맵 상수에서 생성
        const data = [
            makeGongikRow({ 0: GONGIK_WS_GUIDE }),
            makeGongikRow(GONGIK_WS_HEADER2),
            makeGongikRow(GONGIK_WS_HEADER3),
        ];

        // 4행~: 데이터
        for (const row of rows) {
            data.push(this._buildGongikDataRow(row, collector));
        }
        return data;
    }

    /**
     * 공익직불제 양식 데이터 행 1건 생성 (C 기준 상대 인덱스 → 절대 인덱스 C+offset).
     * @param {Object} row - { key, isSubLot, parcel, subLot, log, crop, baseReceptionNumber }
     * @param {string} collector
     * @returns {Array} 데이터 행
     */
    _buildGongikDataRow(row, collector) {
        const C = GONGIK_WS_C;
        const result = this.testResults[row.key] || {};

        const lotAddr = row.isSubLot && row.subLot
            ? (row.subLot.lotAddress || row.parcel?.lotAddress || '')
            : (row.parcel?.lotAddress || '');

        let isMountain = false;
        if (row.isSubLot && row.subLot) {
            isMountain = row.subLot.isMountain || false;
        } else if (row.parcel) {
            isMountain = row.parcel.isMountain || false;
        }

        const lotParsed = this.parseLotAddress(lotAddr);
        if (isMountain) lotParsed.isMountain = true;

        const category = row.parcel?.category || row.log.subCategory || '';
        const purpose = row.parcel?.purpose || row.log.purpose || '';
        const usageCode = this.getUsageCode(purpose, result.usageCode, this.bulkUsageCodeSelect?.value);

        // 면적: 평이면 ㎡로 변환 (흙토람 export 로직과 동일)
        let areaM2 = row.crop?.area || '';
        if (areaM2 && row.crop?.unit === 'pyeong') {
            const parsed = parseFloat(areaM2);
            if (!isNaN(parsed)) areaM2 = Math.round(parsed * PYEONG_TO_SQM);
        }

        const dataRow = new Array(GONGIK_WS_TOTAL_COLS + C).fill('');
        dataRow[C + 0] = row.log.gongikOrder || '1';                               // C 차수(1차/2차) — 행별 값
        dataRow[C + 1] = row.log.date || '';                                       // D 시료채취일자
        dataRow[C + 2] = result.testDate || '';                                    // E 토양검정일
        dataRow[C + 3] = row.log.date || '';                                       // F 분석의뢰일(접수일자)
        dataRow[C + 4] = this.getGongikUsageLabel(usageCode);                      // G 용도구분-구분
        dataRow[C + 5] = this.getGongikBeforeAfter(usageCode);                     // H 시행전후
        dataRow[C + 6] = collector || row.log.name || '';                          // I 채취자명
        dataRow[C + 7] = row.baseReceptionNumber || String(row.log.receptionNumber || '').replace(/-\d+$/, '') || ''; // J 시료번호
        dataRow[C + 8] = row.log.businessRegNo || '';                              // K 경영체등록번호
        dataRow[C + 9] = row.log.name || '';                                       // L 경작자명
        dataRow[C + 10] = lotParsed.sido;                                          // M 시도
        dataRow[C + 11] = lotParsed.sigungu;                                       // N 시군구
        dataRow[C + 12] = lotParsed.eupmyeondong;                                  // O 읍면동
        dataRow[C + 13] = lotParsed.ri;                                            // P 리
        dataRow[C + 14] = lotParsed.isMountain ? '산' : '일반';                    // Q 일반·산
        dataRow[C + 15] = lotParsed.jibun1;                                        // R 지번1
        dataRow[C + 16] = lotParsed.jibun2;                                        // S 지번2
        dataRow[C + 17] = row.parcel?.note || '';                                  // T 상세주소
        dataRow[C + 18] = this.getGongikLandClass1(row.log.landClass1);            // U 경지구분 1차
        dataRow[C + 19] = this.getCategoryCode(category);                          // V 경지구분 2차
        dataRow[C + 20] = row.log.addressRoad || row.log.address || '';            // W 경작자 주소
        dataRow[C + 21] = (row.log.phoneNumber || '').replace(/-/g, '');           // 신청자 전화번호
        dataRow[C + 22] = areaM2;                                                  // 대상지면적
        dataRow[C + 23] = row.crop?.name || row.crop?.code || '';                  // 작물명 또는 작물코드
        dataRow[C + 24] = row.log.gongikBaseYear || '';                            // 기준년도 — 행별 값
        dataRow[C + 25] = result.clay || '';                                       // 점토함량
        dataRow[C + 26] = result.pH || '';                                         // pH
        dataRow[C + 27] = result.organicMatter || '';                              // 유기물
        dataRow[C + 28] = result.availableP || '';                                 // 유효인산
        dataRow[C + 29] = result.exK || '';                                        // 교환성칼륨
        dataRow[C + 30] = result.exCa || '';                                       // 교환성칼슘
        dataRow[C + 31] = result.exMg || '';                                       // 교환성마그네슘
        dataRow[C + 32] = result.silica || '';                                     // 유효규산
        dataRow[C + 33] = result.ec || '';                                         // 전기전도도
        dataRow[C + 34] = result.limeReq || '';                                    // 석회소요량
        dataRow[C + 35] = result.NO3N || '';                                       // 질산태질소
        dataRow[C + 36] = result.cec || '';                                        // 양이온치환용량
        dataRow[C + 37] = result.NH4N || '';                                       // 암모니아태질소
        return dataRow;
    }

    getGongikColumnWidths() {
        // A,B(빈열) 숨김 + 40개 데이터열
        const widths = [{ hidden: true }, { hidden: true }];
        const dataWidths = [
            6,   // C 차수
            14,  // D 시료채취일자
            14,  // E 토양검정일
            18,  // F 분석의뢰일
            18,  // G 용도구분-구분
            10,  // H 시행전후
            10,  // I 채취자명
            10,  // J 시료번호
            16,  // K 경영체등록번호
            10,  // L 경작자명
            12,  // M 시도
            10,  // N 시군구
            10,  // O 읍면동
            8,   // P 리
            8,   // Q 일반·산
            8,   // R 지번1
            8,   // S 지번2
            16,  // T 상세주소
            12,  // U 경지구분 1차
            10,  // V 경지구분 2차
            24,  // W 경작자 주소
            16,  // X 신청자 전화번호
            12,  // Y 대상지면적
            18,  // Z 작물명/코드
            14,  // AA 기준년도
            10,  // AB 점토함량
            6,   // AC pH
            8,   // AD 유기물
            10,  // AE 유효인산
            12,  // AF 교환성칼륨
            12,  // AG 교환성칼슘
            12,  // AH 교환성마그네슘
            10,  // AI 유효규산
            12,  // AJ 전기전도도
            12,  // AK 석회소요량
            12,  // AL 질산태질소
            12,  // AM 양이온치환용량
            12,  // AN 암모니아태질소
        ];
        for (const w of dataWidths) widths.push({ wch: w });
        return widths;
    }

    /**
     * 공익직불제 헤더 스타일.
     * 2행(대분류)·3행(소분류) 회색 배경 + 테두리, 5행~ 데이터 테두리.
     * 데이터 영역은 C(2) ~ AN(39).
     */
    applyGongikHeaderStyles(ws, wsData) {
        const DATA_START = 2;   // C
        const DATA_END = 40;    // exclusive (C..AN = 인덱스 2..39 → end 40)
        const rowCount = wsData.length;

        const headerBase = {
            fill: { fgColor: { rgb: 'C0C0C0' } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };
        const row2Style = { ...headerBase, font: { bold: true, sz: 10 } };
        const row3Style = { ...headerBase, font: { bold: true, sz: 9 } };
        const dataStyle = {
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin', color: { rgb: '808080' } },
                bottom: { style: 'thin', color: { rgb: '808080' } },
                left: { style: 'thin', color: { rgb: '808080' } },
                right: { style: 'thin', color: { rgb: '808080' } }
            }
        };

        for (let c = DATA_START; c < DATA_END; c++) {
            const col = XLSX.utils.encode_col(c);

            // 2행(엑셀 행2 = 인덱스 1)
            const cell2 = col + '2';
            if (!ws[cell2]) ws[cell2] = { v: '', t: 's' };
            ws[cell2].s = row2Style;

            // 3행(엑셀 행3 = 인덱스 2)
            const cell3 = col + '3';
            if (!ws[cell3]) ws[cell3] = { v: '', t: 's' };
            ws[cell3].s = row3Style;

            // 4행~ 데이터 (인덱스 3부터)
            for (let r = 3; r < rowCount; r++) {
                const addr = col + (r + 1);
                if (!ws[addr]) ws[addr] = { v: '', t: 's' };
                ws[addr].s = dataStyle;
            }
        }

        // 1행 안내문 셀 스타일
        const cellC1 = ws['C1'];
        if (cellC1) {
            cellC1.s = {
                alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
                font: { sz: 11, name: '맑은 고딕' }
            };
        }
    }

    /**
     * 공익직불제 헤더 병합 (2단 구조).
     * 절대 인덱스 기준: C=2 ... AN=39.
     */
    applyGongikHeaderMerges(ws) {
        const C = 2;
        const merges = [
            // 1행: 안내문 C1 ~ AN1 병합
            { s: { r: 0, c: C }, e: { r: 0, c: C + 37 } },

            // 2행-3행 세로 병합 (단독 컬럼)
            { s: { r: 1, c: C + 0 }, e: { r: 2, c: C + 0 } },   // 차수
            { s: { r: 1, c: C + 1 }, e: { r: 2, c: C + 1 } },   // 시료채취일자
            { s: { r: 1, c: C + 2 }, e: { r: 2, c: C + 2 } },   // 토양검정일
            { s: { r: 1, c: C + 3 }, e: { r: 2, c: C + 3 } },   // 분석의뢰일
            { s: { r: 1, c: C + 6 }, e: { r: 2, c: C + 6 } },   // 채취자명
            { s: { r: 1, c: C + 7 }, e: { r: 2, c: C + 7 } },   // 시료번호
            { s: { r: 1, c: C + 8 }, e: { r: 2, c: C + 8 } },   // 경영체등록번호
            { s: { r: 1, c: C + 9 }, e: { r: 2, c: C + 9 } },   // 경작자명
            { s: { r: 1, c: C + 17 }, e: { r: 2, c: C + 17 } }, // 상세주소
            { s: { r: 1, c: C + 20 }, e: { r: 2, c: C + 20 } }, // 경작자 주소
            { s: { r: 1, c: C + 21 }, e: { r: 2, c: C + 21 } }, // 신청자 전화번호
            { s: { r: 1, c: C + 22 }, e: { r: 2, c: C + 22 } }, // 대상지면적
            { s: { r: 1, c: C + 23 }, e: { r: 2, c: C + 23 } }, // 작물명/코드
            { s: { r: 1, c: C + 24 }, e: { r: 2, c: C + 24 } }, // 기준년도

            // 2행 가로 병합 (그룹 헤더)
            { s: { r: 1, c: C + 4 }, e: { r: 1, c: C + 5 } },    // 용도구분 (구분/시행전후)
            { s: { r: 1, c: C + 10 }, e: { r: 1, c: C + 16 } },  // 대상지 (시도~지번2)
            { s: { r: 1, c: C + 18 }, e: { r: 1, c: C + 19 } },  // 경지구분 (1차/2차)
            { s: { r: 1, c: C + 25 }, e: { r: 1, c: C + 37 } },  // 화학성분값
        ];
        ws['!merges'] = (ws['!merges'] || []).concat(merges);
    }

    /**
     * 공익직불제 데이터 유효성(드롭다운) 규칙.
     * 절대열 기준: G=용도구분 구분(C+4), H=시행전후(C+5), Q=일반·산(C+14).
     */
    buildGongikDataValidations(dataRowCount) {
        if (dataRowCount <= 0) return [];
        const startRow = 4;
        const endRow = 3 + dataRowCount;
        const colG = XLSX.utils.encode_col(2 + 4);   // 용도구분 구분
        const colH = XLSX.utils.encode_col(2 + 5);   // 시행전후
        const colQ = XLSX.utils.encode_col(2 + 14);  // 일반·산
        return [
            {
                sqref: `${colG}${startRow}:${colG}${endRow}`,
                options: ['일반적인토양검정', '토양개량제 규산', '토양개량제 석회질', '녹비작물']
            },
            {
                sqref: `${colH}${startRow}:${colH}${endRow}`,
                options: ['BEFORE', 'AFTER']
            },
            {
                sqref: `${colQ}${startRow}:${colQ}${endRow}`,
                options: ['일반', '산']
            }
        ];
    }

}

// 유닛 테스트에서 프로토타입 메서드(_caretAtCell* 등) 접근용 노출 (SLS-1-180)
window.HeuktoramManager = HeuktoramManager;

// ========================================
// 페이지 초기화
// ========================================

document.addEventListener('DOMContentLoaded', () => {
    // yearSelect 동적 생성 (현재 연도 기준 -2 ~ +5)
    const yearSelect = document.getElementById('yearSelect');
    if (yearSelect) {
        const currentYear = new Date().getFullYear();
        for (let y = currentYear - 2; y <= currentYear + 5; y++) {
            const opt = document.createElement('option');
            opt.value = String(y);
            opt.textContent = String(y);
            yearSelect.appendChild(opt);
        }
    }

    window.heuktoramManager = new HeuktoramManager();
});
