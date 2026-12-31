/**
 * 흙토람 「성분검사결과 일괄입력 양식」 내보내기 (SLS-1-200)
 *
 * 2026-12-23 수령 실물 양식(tests/fixtures/heuktoram-compost-form-2026-12.xlsx)을 재현한다 (SLS-1-309).
 *   시트 `검정정보일괄입력` · 42열(A~AP) · 병합 38개 · 헤더 4행 · 데이터 5행부터
 *   2026-07 양식(36열) 대비 L·M·U(신청인 개인정보)와 AN~AP(동의 3칸)가 늘었다.
 *
 * ⚠️ XLSX를 import하지 않는다.
 *   import하면 모듈 바인딩이 고정되어 테스트의 window.XLSX 교체 가로채기가 무력화된다.
 *   (SLS-1-194가 이 함정으로 침묵했다) 자유 변수로 두면 호출 시점에 window에서 해석된다.
 */
import { hasPhone, heuktoramMobile } from '../shared/heuktoram-phone.js';

(function () {
    'use strict';

    const SHEET_NAME = '검정정보일괄입력';
    const COLS = 42;

    /** 1회 권장 상한 (양식 안내문) */
    const RECOMMENDED_MAX = 300;

    const TITLE = '성분검사결과 일괄입력 양식';

    /** 3행 대분류 — 인덱스 → 값 (없는 인덱스는 병합으로 덮인다). `*`는 양식의 필수 표시다 */
    const HEADER3 = {
        0: '*용도구분', 1: '*접수일자', 2: '*대상지 주소', 6: '지번 구분', 7: '*지번',
        9: '기타주소', 10: '*시료번호', 11: '신청자명', 12: '신청인 휴대전화번호',
        13: '사업자등록번호', 14: '*법인명', 15: '*면적(㎡)', 16: '*업체명', 17: '*업체번호',
        18: '*농가여부', 19: '*연계구분', 20: '신청인주소', 21: '비고', 22: '*채취일자',
        23: '생산일자', 24: '*검사일자', 25: '*비료관리법\n해당여부', 26: '*시료종류', 27: '*축종',
        28: '축종_비고\n(축종이 기타인 경우에만 입력)', 29: '용도', 30: '*부숙도_성적',
        31: '*함수율_성적', 32: '*구리_성적', 33: '*아연_성적', 34: '*염분_성적',
        35: '*질소', 36: '*인산', 37: '*칼리', 38: '최종검토의견', 39: '개인정보 수집 이용 제공 동의',
    };

    /** 4행 소분류 */
    const HEADER4 = {
        2: '시도', 3: '시군구', 4: '읍면동', 5: '리', 7: '지번1', 8: '지번2',
        39: '흙토람 제공 동의(필수)', 40: '흙토람 제공 동의(선택)', 41: '제3자 \n제공동의(필수)',
    };

    /** 병합 38개 (실물 실측) */
    const MERGES = [
        'A1:AM1', 'A2:AM2', 'C3:F3', 'H3:I3', 'AN3:AP3',
        'A3:A4', 'B3:B4', 'G3:G4', 'J3:J4', 'K3:K4', 'L3:L4', 'M3:M4', 'N3:N4',
        'O3:O4', 'P3:P4', 'Q3:Q4', 'R3:R4', 'S3:S4', 'T3:T4', 'U3:U4', 'V3:V4',
        'W3:W4', 'X3:X4', 'Y3:Y4', 'Z3:Z4', 'AA3:AA4', 'AB3:AB4', 'AC3:AC4',
        'AD3:AD4', 'AE3:AE4', 'AF3:AF4', 'AG3:AG4', 'AH3:AH4', 'AI3:AI4', 'AJ3:AJ4',
        'AK3:AK4', 'AL3:AL4', 'AM3:AM4',
    ];

    /** 열 너비 wpx (실물 실측 42개) */
    const COL_WIDTHS = [124, 106, 124, 124, 124, 106, 106, 70, 70, 106, 106, 160,
        160, 160, 106, 106, 106, 106, 106, 140, 140, 187, 106, 106, 106, 106, 124, 106,
        250, 187, 97, 97, 97, 97, 97, 97, 97, 97, 187, 89, 89, 113];

    /** 행 높이 — 2행 409.5는 안내문 32줄 때문이다. 재현하지 않으면 안내문이 잘린다 */
    const ROW_HEIGHTS = [31.5, 409.5, 17.45, 33];

    /**
     * A2 안내문 전문 — 실물에서 그대로 옮긴 32줄. 테스트가 fixture와 직접 대조한다.
     * ⚠️ 마지막 줄의 「5번 행의 예시내용을 삭제 후」는 내보낸 파일에선 맞지 않는다(5행이 실제 자료다).
     *    토양은 SLS-1-210에서 그 문장을 뺐지만 퇴비는 「양식 그대로」 지시에 따라 남겼다.
     */
    const GUIDE = [
        "아래 형식과 같이 입력되어야만 일괄입력을 할 수 있습니다. ",
        "  - 용도구분은 액비처방용, 검사결과통보용 혹은 P, R로 입력 (용도구분명 및 용도구분코드)하며, 필수 입력",
        "  - 접수일자는 숫자(4)-숫자(2)-숫자(2)의 형태로 입력하며, 필수 입력",
        "  - 검정 대상지 주소는 시도, 시군구, 읍면동, 리를 나눠 입력하며, 필수 입력",
        "  - 지번구분은 일반은 빈공백으로 산은 산이라고 명시하며 검정대상지번은 지번1과 지번2로 나눠 입력하며, 지번1은 필수 입력, 지번2가 없을 경우 비워놓음",
        "  - 시료번호는 숫자로 입력하며, 필수 입력",
        "  - 사업자등록번호는 형식에 맞게 입력 (ex. 111-11-11111), 사업자등록번호가 없을 경우 입력하지 않아도 됩니다.",
        "  - 법인명은 용도구분이 액비처방용인 경우 입력 필수",
        "  - 면적은 가축분뇨 부숙도 의무검사 확인을 위하여 가축분퇴비일 경우 면적을 숫자로 입력 필수. 액비일 경우는 입력하지 않아도 됩니다. ",
        "  - 업체명, 업체번호는 가축분뇨전자인계시스템에 액비처방서를 연계할 경우는 정확하게 입력 필수. 업체정보가 다를 경우 연계가 되지 않습니다. 업체번호는 10자 입니다. ※ 성분검사결과관리 화면의 업체정보 버튼을 클릭하여 조회 가능함.",
        "  - 농가여부는 해당, 미해당 혹은 Y, N으로 입력 (농가여부 및 농가여부코드)하며, 필수 입력",
        "  - 연계구분은 자가액비, 가축분뇨연계액비 혹은 01, 02로 입력 (연계구분명 및 연계구분코드)  ※ (필독) 가축분뇨전자인계시스템에 액비처방서를 연계할 경우는 반드시 가축분뇨연계액비 혹은 02로 입력 필수. ",
        "  - 시료종류를 가축분퇴비 혹은 01로 입력하였을 경우, 연계구분은 입력하지 않아도 됩니다.",
        "  - 채취일자는 숫자(4)-숫자(2)-숫자(2)의 형태로 입력하며, 필수 입력",
        "  - 검사일자는 숫자(4)-숫자(2)-숫자(2)의 형태로 입력하며, 필수 입력",
        "  - 채취일자 및 검사일자는 생산일자 이후 날짜로 입력, 숫자(4)-숫자(2)-숫자(2) 형태로 입력",
        "  - 비료관리법 해당여부는 해당, 미해당 혹은 Y, N으로 입력 (해당여부 및 해당여부코드) (해당일 경우에는 '비료관리법'에 따른 기준 적용 / 미해당일 경우에는 '가축분뇨법'에 따른 기준 적용)하며, 필수 입력",
        "  - 시료종류는 가축분퇴비, 가축분뇨발효액 혹은 01, 02로 입력 (시료종류명 및 시료코드)하며, 필수 입력",
        "  - 시료종류는 용도구분이 액비처방용인 경우는 가축분뇨발효액, 축종은 돼지, 소·젖소, 기타만 입력 가능합니다.",
        "  - 축종은 돼지, 소·젖소, 닭·오리 등, 기타 혹은 01, 02, 03, 04로 입력 (축종명 및 축종코드)하며, 필수 입력",
        "  - 축종을 04 혹은 기타로 입력했을 경우에만 축종_비고란을 입력할 수 있습니다.",
        "  - 부숙도_성적은 미부숙, 부숙초기, 부숙중기, 부숙후기, 부숙완료 혹은 01, 02, 03, 04, 05로 입력 (부숙도명 및 부숙도코드)",
        "  - 분석결과 성적값 및 질소,인산,칼리 값 입력 시 \"퇴비 액비 기준보기\" 참고하여 필수항목 입력",
        "  - 최종검토의견은 100자 이내로 작성을 권장드립니다.",
        "  - 신청인주소~신청인 휴대전화번호는 선택항목이며 필요시 입력",
        "  - 신청인 휴대전화번호는 '-' 없이 입력 (예:01023456789), 가축분뇨 의무검사주기 알림 발송시 필수 입력",
        "  - 개인정보 수집·이용·제공 동의는 동의 시 ‘Y’ 또는 미동의 시 ‘N’으로 입력하며, 필수 입력   ※ 개인정보 수집 이용 제공 동의 내용은 저장 후 수정 불가",
        "    * 흙토람 제공 동의(필수) 미동의시 : 흙토람에 자료 등록 불가,   * 흙토람 제공 동의(선택) 미동의시 : 신청자명, 휴대전화번호, 신청자주소 등 개인정보 등록 불가",
        "    * 제3자 제공 동의(필수) 미동의시 : 가축분뇨전자인계시스템 액비살포 살포 관리, ASTIS 맞춤형 서비스 등을 위한 관계기관에 연계되지 않아 해당 서비스를 제공받을 수 없음.",
        "  ※ 녹색 필수항목은 조건에 해당할 경우 필수 입력 사항임을 의미합니다.",
        "",
        "5번 행의 예시내용을 삭제 후, 양식 변경없이 5행부터 작성하시기 바라며, 원활한 일괄입력을 위하여 1회당 300건 이하의 자료 입력을 권장드립니다.",
    ].join('\n');

    /**
     * false: L(신청자명)·M(휴대전화)·U(신청인주소)를 선택 동의(AO)와 무관하게 채운다 — 토양 v1.14.24와 같다
     * (소유자 결정 2026-12-23, SLS-1-311). true로 바꾸면 AO=Y일 때만 채운다.
     * ⚠️ 양식 안내문은 「흙토람 제공 동의(선택) 미동의시 : 신청자명, 휴대전화번호, 신청자주소 등 개인정보 등록 불가」라고
     *    적지만, 실물 6행 예시는 AO=N인데 신청자명이 채워져 있다. 흙토람이 미동의 행의 개인정보를 어떻게 다루는지는 재 보지 않았다.
     */
    const PERSONAL_INFO_NEEDS_OPTIONAL_CONSENT = false;

    /** AO 값 — 정확히 'Y'만 Y (토양 AW와 같은 규칙) */
    function optionalConsentOf(log) {
        return log?.heuktoramOptionalConsent === 'Y' ? 'Y' : 'N';
    }

    function personalInfoAllowed(log) {
        return !PERSONAL_INFO_NEEDS_OPTIONAL_CONSENT || optionalConsentOf(log) === 'Y';
    }

    /**
     * U(신청인주소) — 도로명 + 상세. 도로명이 없는 옛 기록은 hidden address에서 `(우편번호) ` 접두만 뗀다.
     * 토양처럼 8칸으로 쪼개지 않는다: 퇴비 양식은 한 칸이다.
     */
    function applicantAddressOf(log) {
        const str = (v) => (typeof v === 'string' ? v.trim() : '');
        const road = str(log.addressRoad);
        const text = road
            ? [road, str(log.addressDetail)].filter(Boolean).join(' ')
            : str(log.address).replace(/^\(\d{5}\)\s*/, '');
        return text === '-' ? '' : text;
    }

    /** 전화번호가 있지만 010 11자리가 아니어서 M을 비운 시료번호 — 내보낸 뒤 경고용 */
    function nonMobileReceptionNumbers(rows) {
        const out = new Set();
        for (const { log } of rows) {
            if (personalInfoAllowed(log) && hasPhone(log.phoneNumber) && !heuktoramMobile(log.phoneNumber)) {
                out.add(log.receptionNumber || '');
            }
        }
        return [...out];
    }

    /**
     * 축종 매핑 — 앱의 값 → 양식 코드값.
     * 폼의 `소`가 양식에서는 `소·젖소`다. 이 매핑이 없으면 흙토람이 거부한다.
     */
    const ANIMAL_MAP = {
        '돼지': '돼지',
        '소': '소·젖소',
        '소·젖소': '소·젖소',
        '닭·오리 등': '닭·오리 등',
    };

    /**
     * 부숙도 정규화. `완전부숙`은 어느 법령에도 없고 양식 5종에도 없어
     * SLS-1-207에서 선택지에서 뺐다 — 남은 항목은 오래된 백업 복원용 관용이다.
     *
     * ⚠️ MATURITY_ORDER 값을 코드(01~05) 파생에 쓰지 말 것. 지금은 순번이 우연히
     *    01~05와 맞지만, 등급이 하나 추가되거나 순서가 바뀌면 코드가 조용히 어긋난다.
     *    양식이 요구하는 코드는 등급 순서와 별개 계약이므로 매핑을 명시적으로 둔다.
     */
    const MATURITY_MAP = {
        '미부숙': '미부숙', '부숙초기': '부숙초기', '부숙중기': '부숙중기',
        '부숙후기': '부숙후기', '부숙완료': '부숙완료',
        '완전부숙': '부숙완료',
    };

    function animalFor(animalType) {
        if (!animalType) return '';
        return ANIMAL_MAP[animalType] || '기타';
    }

    /** 축종_비고 — 양식은 기타일 때만 입력 가능하다 */
    function animalNoteFor(log) {
        const at = log.animalType || '';
        if (!at) return '';
        if (ANIMAL_MAP[at]) return '';
        // 매핑에 없는 값 = 기타로 보내고 원문을 비고에 남긴다
        return log.animalTypeOther || at;
    }

    /** 데이터 1행 (42열). 주석의 열 문자는 2026-12 양식 기준이다 */
    function buildRow(log, result) {
        const F = window.CompostFields;
        const addr = window.parseLotAddress(log.farmAddress || '');
        const areaSqm = F.getAreaInSqm(log.farmArea, log.farmAreaUnit);
        const r = result || {};
        const row = new Array(COLS).fill('');
        // 축종·시료종류를 바꾼 뒤 남은 값은 싣지 않는다. 판정은 검정결과 화면과 같은 원문으로,
        // 단 `소·젖소`는 파일에 소로 나가므로 소로 본다
        const animal = log.animalType === '소·젖소' ? '소' : (log.animalType || '');
        const measured = (key) => F.appliesTo(key, log.sampleType || '가축분퇴비', animal) ? (r[key] ?? '') : '';
        const personal = personalInfoAllowed(log);

        row[0] = '검사결과통보용';                 // A 용도구분 — 전자인계 미사용 → 고정
        row[1] = log.date || '';                   // B
        row[2] = addr.sido;                        // C~F 대상지 주소
        row[3] = addr.sigungu;
        row[4] = addr.eupmyeondong;
        row[5] = addr.ri;
        row[6] = addr.isMountain ? '산' : '';      // G 일반은 빈 공백
        row[7] = addr.jibun1;                      // H·I
        row[8] = addr.jibun2;
        row[9] = '';                               // J 기타주소
        row[10] = log.receptionNumber || '';       // K
        row[11] = personal && typeof log.name === 'string' ? log.name.trim() : '';   // L 신청자명
        row[12] = personal ? heuktoramMobile(log.phoneNumber) : '';                // M
        row[13] = log.businessNumber || '';        // N
        row[14] = log.applicantType === '법인' ? (log.farmName || '') : '';   // O 법인명
        row[15] = areaSqm > 0 ? String(areaSqm) : '';   // P — 실물은 전 셀을 텍스트로 저장한다
        row[16] = '';                              // Q 업체명 — 전자인계 미사용
        row[17] = '';                              // R 업체번호 — 전자인계 미사용
        row[18] = log.isFarm || '';                // S
        row[19] = '';                              // T 연계구분 — 전자인계 미사용
        row[20] = personal ? applicantAddressOf(log) : '';   // U 신청인주소
        row[21] = log.note || '';                  // V
        row[22] = log.samplingDate || '';          // W
        row[23] = log.productionDate || '';        // X
        row[24] = r.testDate || '';                // Y
        row[25] = log.fertilizerLawApplies || '';  // Z
        row[26] = log.sampleType || '';            // AA
        row[27] = animalFor(log.animalType);       // AB
        row[28] = animalNoteFor(log);              // AC
        row[29] = log.purpose || '';               // AD
        row[30] = MATURITY_MAP[r.maturity] || '';  // AE
        row[31] = r.moisture ?? '';                // AF
        row[32] = measured('copper');              // AG
        row[33] = measured('zinc');                // AH
        row[34] = measured('salinity');            // AI
        row[35] = r.nitrogen ?? '';                // AJ
        row[36] = r.phosphorus ?? '';              // AK
        row[37] = r.potassium ?? '';               // AL
        row[38] = r.finalOpinion || '';            // AM
        row[39] = 'Y';                             // AN 흙토람 제공 동의(필수) — N이면 등록 불가라 고정 (토양 AV)
        row[40] = optionalConsentOf(log);          // AO 흙토람 제공 동의(선택)
        row[41] = 'Y';                             // AP 제3자 제공동의(필수) — 고정 (토양 AX)
        return row;
    }

    /** 헤더 4행 + 데이터 행 */
    function buildAoa(rows, results) {
        const h3 = new Array(COLS).fill('');
        const h4 = new Array(COLS).fill('');
        for (const [i, v] of Object.entries(HEADER3)) h3[Number(i)] = v;
        for (const [i, v] of Object.entries(HEADER4)) h4[Number(i)] = v;

        const aoa = [
            [TITLE, ...new Array(COLS - 1).fill('')],
            [GUIDE, ...new Array(COLS - 1).fill('')],
            h3,
            h4,
        ];
        for (const row of rows) {
            aoa.push(buildRow(row.log, results[row.key]));
        }
        return aoa;
    }

    const colsOf = (letters) => new Set(letters.split(' ').map(l => XLSX.utils.decode_col(l)));
    let fillCols = null;
    /** 헤더 채움 — 실물 styles.xml의 테마색을 RGB로 푼 값. XLSX가 호출 시점에 있어야 해서 늦게 만든다 */
    function headerFill(r, c) {
        fillCols ??= {
            conditional: colsOf('M O P Q R T AE AF AG AH AI AJ AK AL'),   // 92D050
            optional: colsOf('L U'),                                       // theme0 tint -0.25
            plain: colsOf('G J N V X AC AD AM'),                           // indexed 22
            sub: colsOf('C D E F H I'),                                    // 4행 소분류, theme0 tint -0.15
        };
        if (r === 3 && fillCols.sub.has(c)) return 'FFD9D9D9';
        if (fillCols.conditional.has(c)) return 'FF92D050';
        if (fillCols.optional.has(c)) return 'FFBFBFBF';
        if (fillCols.plain.has(c)) return 'FFC0C0C0';
        return 'FFE6B9B8';   // 필수 — theme5 tint 0.6
    }
    /** 실물에서 글자색이 파랑인 헤더: L·M·U(신청인)·AN~AP(동의) */
    const BLUE_HEADER_COLS = new Set([11, 12, 20, 39, 40, 41]);

    /**
     * 실물 서식 재현.
     *
     * 실물은 **모든 셀을 텍스트(numFmtId 49)** 로 저장한다 — 접수번호 `0101`처럼
     * 앞자리 0이 있는 값이나 지번이 숫자로 해석되어 변형되는 것을 막기 위해서다.
     * SheetJS 기본값은 숫자를 그대로 숫자 셀로 쓰므로 명시적으로 맞춘다.
     *
     * A2 안내문은 wrapText가 없으면 32줄이 한 줄로 뭉개져 읽을 수 없다.
     * 헤더 채움색은 양식의 뜻(분홍=필수, 녹색=조건부 필수, 회색=선택)이라 실물대로 칠한다.
     */
    function applyStyles(ws, rowCount) {
        const TEXT_FMT = '@';   // numFmtId 49

        // A1 제목
        if (ws['A1']) ws['A1'].s = {
            font: { bold: true, sz: 20, name: '맑은 고딕' },
            alignment: { horizontal: 'left', vertical: 'center' },
        };
        // A2 안내문 — wrapText 없으면 잘린다
        if (ws['A2']) ws['A2'].s = {
            font: { bold: true, sz: 9, color: { rgb: 'FFFF0000' }, name: '맑은 고딕' },
            alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
        };

        const headerStyle = (r, c) => ({
            font: { bold: true, sz: 11, name: '맑은 고딕', ...(BLUE_HEADER_COLS.has(c) ? { color: { rgb: 'FF0000FF' } } : {}) },
            fill: { patternType: 'solid', fgColor: { rgb: headerFill(r, c) } },
            alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
            border: {
                top: { style: 'thin' }, bottom: { style: 'thin' },
                left: { style: 'thin' }, right: { style: 'thin' },
            },
        });
        const dataStyle = {
            numFmt: TEXT_FMT,
            alignment: { horizontal: 'center', vertical: 'center' },
            border: {
                top: { style: 'thin' }, bottom: { style: 'thin' },
                left: { style: 'thin' }, right: { style: 'thin' },
            },
        };

        for (let r = 2; r < rowCount; r++) {
            for (let c = 0; c < COLS; c++) {
                const ref = XLSX.utils.encode_cell({ r, c });
                if (!ws[ref]) ws[ref] = { t: 's', v: '' };
                ws[ref].s = (r <= 3) ? headerStyle(r, c) : dataStyle;
                // 데이터 셀은 전부 텍스트 — 앞자리 0·지번이 숫자로 변형되지 않게
                if (r >= 4) { ws[ref].t = 's'; ws[ref].z = TEXT_FMT; }
            }
        }
    }

    function buildWorkbook(rows, results) {
        // ⚠️ sanitizeExcelAoa 필수 — 비고·최종검토의견·주소·축종비고가 자유 입력이라
        //    수식 인젝션 벡터다. 저장소의 다른 모든 엑셀 경로가 이걸 통과한다.
        const aoa = window.sanitizeExcelAoa
            ? window.sanitizeExcelAoa(buildAoa(rows, results))
            : buildAoa(rows, results);

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!merges'] = MERGES.map(r => XLSX.utils.decode_range(r));
        ws['!cols'] = COL_WIDTHS.map(wpx => ({ wpx }));
        ws['!rows'] = ROW_HEIGHTS.map(hpt => ({ hpt }));
        applyStyles(ws, aoa.length);

        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, SHEET_NAME);
        return wb;
    }

    /**
     * S(농가여부)·Z(비료관리법 해당여부) 열 드롭다운.
     * 실물처럼 한 선언에 두 범위를 둔다 — `S5:S1048576 Z5:Z1048576`.
     */
    function buildDataValidations() {
        return [
            { sqref: 'S5:S1048576 Z5:Z1048576', options: ['해당', '미해당', 'Y', 'N'] },
        ];
    }

    function buildDataValidationsXml(validations) {
        const parts = validations.map(v =>
            '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"'
            + ` sqref="${v.sqref}">`
            + `<formula1>&quot;${v.options.join(',')}&quot;</formula1>`
            + '</dataValidation>'
        );
        return `<dataValidations count="${validations.length}">${parts.join('')}</dataValidations>`;
    }

    /**
     * SheetJS는 dataValidation을 쓰지 못하므로 생성된 xlsx(zip)의 sheet XML에 직접 주입한다.
     * ⚠️ window.JSZip이 없으면 **조용히 건너뛴다** — entry에 JSZip을 넣어야 한다.
     */
    async function injectDataValidations(arrayBuffer, validations) {
        if (!validations || validations.length === 0) return arrayBuffer;
        const JSZip = window.JSZip;
        if (!JSZip) {
            (window.logger?.warn || console.warn)('JSZip 미사용 — 드롭다운 적용 생략');
            return arrayBuffer;
        }
        const zip = await JSZip.loadAsync(arrayBuffer);
        const p = 'xl/worksheets/sheet1.xml';
        const f = zip.file(p);
        if (!f) return arrayBuffer;

        let xml = await f.async('string');
        const dv = buildDataValidationsXml(validations);
        // Excel 스펙: dataValidations는 mergeCells 다음에 와야 한다
        // Excel 스펙: dataValidations는 mergeCells 뒤여야 한다.
        // sheetData 뒤에 넣으면 mergeCells보다 앞서 "복구가 필요합니다"가 뜬다 —
        // 잘못 넣느니 건너뛰는 편이 낫다(JSZip 부재 시와 같은 안전 실패).
        if (xml.indexOf('</mergeCells>') === -1) {
            (window.logger?.warn || console.warn)('mergeCells 없음 — 드롭다운 주입 생략');
            return arrayBuffer;
        }
        xml = xml.replace('</mergeCells>', '</mergeCells>' + dv);
        zip.file(p, xml);
        return await zip.generateAsync({ type: 'arraybuffer' });
    }

    function downloadBuffer(arrayBuffer, fileName) {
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

    /**
     * 워크북 생성 → 유효성 주입 → 포장 보정 → 다운로드.
     * 돌려주는 nonMobile은 M을 비운 시료번호 — 화면이 경고 토스트로 알린다.
     */
    async function exportFile(rows, results, fileName) {
        const wb = buildWorkbook(rows, results);
        const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
        // 검증 주입이 early-return 해도 포장 보정은 항상 거친다 (SLS-1-300)
        const patched = await window.finalizeXlsxPackage(
            await injectDataValidations(buf, buildDataValidations()));
        downloadBuffer(patched, fileName);
        return { nonMobile: nonMobileReceptionNumbers(rows) };
    }

    window.CompostHeuktoramExport = {
        SHEET_NAME, COLS, RECOMMENDED_MAX, MERGES, COL_WIDTHS, ROW_HEIGHTS,
        HEADER3, HEADER4, ANIMAL_MAP, MATURITY_MAP, PERSONAL_INFO_NEEDS_OPTIONAL_CONSENT,
        animalFor, animalNoteFor, optionalConsentOf, personalInfoAllowed, applicantAddressOf,
        nonMobileReceptionNumbers, headerFill, buildRow, buildAoa, buildWorkbook, applyStyles,
        buildDataValidations, buildDataValidationsXml, injectDataValidations,
        downloadBuffer, exportFile,
    };
})();
