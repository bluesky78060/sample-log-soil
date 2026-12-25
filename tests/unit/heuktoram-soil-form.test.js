import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
// ⚠️ 커뮤니티 xlsx는 쓰기 시 .s(스타일)를 조용히 버린다. 런타임과 같은
//    xlsx-js-style을 써야 왕복 검증이 성립한다 (SLS-1-213).
import * as XLSXStyle from 'xlsx-js-style'
import JSZip from 'jszip'

// 흙토람 토양 일괄입력 서식(2026-12-17, 64열 A~BL) 계약 (SLS-1-210 → SLS-1-302)
//
// 사용자가 흙토람에서 내려받은 실물 서식을 fixture로 커밋했다. 우리 산출물이 실물과
// 어긋나면 사용자가 받은 파일을 흙토람에 그대로 올릴 수 없다.
//
// ⚠️ 개수 비교로는 안 된다(SLS-1-200: "병합 34개 일치"로 넘겼다가 안내문 4줄 누락을 놓쳤다).
//    문자열·위치 전문을 대조하고, 기대값은 손으로 적지 않고 fixture에서 유도한다.
// 기대값이 실물이 아닌 곳은 결정이다: 예시행 문장 제외, 개인정보 열 비움, 동의값.

const XLSX = XLSXStyle.default || XLSXStyle
const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')
const SRC = read('src/heuktoram/heuktoram-script.js')
const FIXTURE = 'tests/fixtures/heuktoram-soil-form.xlsx'
const SHEET = '검정정보일괄입력'
const COLS = 64

let ws, Manager
let saved
beforeAll(async () => {
    // jsdom에서는 XLSX.readFile의 fs 접근이 막히므로 버퍼로 읽는다.
    ws = XLSX.read(readFileSync(resolve(process.cwd(), FIXTURE)), { type: 'buffer', cellStyles: true }).Sheets[SHEET]
    expect(ws, `fixture에 ${SHEET} 시트가 없다`).toBeTruthy()
    expect(ws['!ref'], '실물은 A~BL 64열이다').toBe('A1:BL6')

    // 런타임(heuktoram-entry.js)과 같은 순서로 싣는다
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/address-parser.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/shared/lot-address-parser.js')
    await import('../../src/shared/xlsx-package.js')
    await import('../../src/soil/sample-bundle.js') // 한 시료 묶음 (SLS-1-312) — 런타임 entry와 같이 먼저 싣는다
    await import('../../src/soil/soil-result-remap.js') // 결과 행 키 (SLS-1-314) — 런타임 entry와 같이 싣는다
    await import('../../src/heuktoram/heuktoram-script.js')
    Manager = window.HeuktoramManager

    saved = { XLSX: globalThis.XLSX, s: globalThis.sanitizeExcelAoa, z: window.JSZip, t: window.showToast }
    globalThis.XLSX = XLSX
    globalThis.sanitizeExcelAoa = window.sanitizeExcelAoa
    window.JSZip = JSZip
    window.showToast = () => {}
})
afterAll(() => {
    globalThis.XLSX = saved.XLSX; globalThis.sanitizeExcelAoa = saved.s
    window.JSZip = saved.z; window.showToast = saved.t
})

const col = (c) => XLSX.utils.encode_col(c)
const idx = (letters) => XLSX.utils.decode_col(letters)

/**
 * 실물은 줄바꿈이 CRLF, 우리 소스는 LF다. Excel은 둘 다 같은 줄바꿈으로 렌더하므로 비교 전에 맞춘다.
 * ⚠️ xlsx-js-style은 xlsx와 달리 CR을 보존한다.
 */
const lf = (v) => String(v).replace(/\r\n/g, '\n')
const val = (sheet, addr) => (sheet[addr] && sheet[addr].v != null ? lf(sheet[addr].v) : '')
const real = (addr) => val(ws, addr)
const hiddenOf = (cols) => cols.map((c, i) => (c && c.hidden ? i : null)).filter(i => i !== null)

/** 실물 안내문에서 예시행 문장을 뺀 것 = 우리 기대값 */
function expectedGuide() {
    const EXAMPLE = '5번 행의 예시내용을 삭제 후, 양식 변경없이 5행부터 작성하시기 바라며, 원활한'
    const text = lf(ws['A2'].v)
    expect(text, '실물 문장이 바뀌었다 — 제외 규칙을 다시 정해야 한다').toContain(EXAMPLE)
    return text.replace(EXAMPLE, '원활한')
}

/**
 * 소스의 객체 리터럴을 **실제 평가**해 값을 본다 (SLS-1-212).
 * ⚠️ 게으른 정규식은 중첩 괄호(border: { ... })에서 끊긴다 — 괄호 균형으로 잡는다.
 */
function objectLiteral(decl, after = 0) {
    const at = SRC.indexOf(`${decl} = {`, after)
    expect(at, `${decl} 리터럴을 찾지 못했다`).toBeGreaterThan(-1)
    const i = SRC.indexOf('{', at)
    let depth = 0, end = -1
    for (let k = i; k < SRC.length; k++) {
        if (SRC[k] === '{') depth++
        else if (SRC[k] === '}' && --depth === 0) { end = k + 1; break }
    }
    expect(end, `${decl}의 닫는 괄호를 찾지 못했다`).toBeGreaterThan(-1)
    return new Function(`return ${SRC.slice(i, end)}`)()
}

/** 흙토람 내보내기의 dataStyle (⚠️ `const dataStyle`이 파일에 둘 있어 메서드 정의를 앵커로 쓴다) */
function soilDataStyle() {
    const at = SRC.indexOf('applyHeaderStyles(ws, wsData) {')
    expect(at, 'applyHeaderStyles 정의를 찾지 못했다').toBeGreaterThan(-1)
    return objectLiteral('const dataStyle', at)
}

// 개인정보 없는 합성 시료. 이름·전화·주소·번호 필드를 일부러 채운다 — 출력에 새면 안 된다.
const PERSONAL = {
    name: '합성농가', phoneNumber: '010-0000-0000', address: '가상시 가상구 가상로 1',
    addressRoad: '가상시 가상구 가상로 1', addressDetail: '101호', businessRegNo: '0000000000',
    birthDate: '19000101', corpNumber: '0000000000000',
}
const soilLog = (over = {}) => ({
    id: 'log-1', receptionNumber: '321', date: '2027-01-05', ...PERSONAL,
    subCategory: '논', landClass1: '논', purpose: '일반',
    parcels: [{ id: 'p1', lotAddress: '경상북도 봉화군 봉화읍 내성리 100', isMountain: false,
        subLots: [{ lotAddress: '경상북도 봉화군 봉화읍 내성리 100-1', crops: [{ name: '콩', area: '50' }] }],
        crops: [{ name: '벼', area: '1000', code: '' }], category: '논', purpose: '일반', note: '' }],
    createdAt: '2027-01-05T01:00:00.000Z', ...over
})
// 분석값이 전부 달라야 열이 하나 밀렸을 때 잡힌다
const RESULT = { testDate: '2027-01-20', clay: 'c1', pH: 'p2', organicMatter: 'o3', availableP: 'a4',
    exK: 'k5', exCa: 'ca6', exMg: 'mg7', silica: 's8', ec: 'e9', limeReq: 'l10', NO3N: 'n11', cec: 'cec12', NH4N: 'nh13' }
// 실물 헤더 → 우리 결과 필드. 헤더 텍스트는 fixture에서 읽으므로 열 위치는 실물이 정한다
const RESULT_BY_HEADER = { '점토함량': 'clay', ' pH': 'pH', ' 유기물': 'organicMatter', '유효인산': 'availableP',
    '교환성 칼륨': 'exK', '교환성 칼슘': 'exCa', '교환성\n마그네슘': 'exMg', '유효규산': 'silica',
    '전기전도도': 'ec', '석회소요량': 'limeReq', '질산태질소': 'NO3N', '양이온\n치환용량': 'cec', '암모니아태\n질소': 'NH4N' }

/** 생성자(init이 DOM을 요구) 없이 실제 메서드를 쓰는 인스턴스 */
function manager(log) {
    const m = Object.create(Manager.prototype)
    Object.assign(m, { selectedYear: '2027', testResults: {}, selectedKeys: new Set(),
        preSelectedLogIds: null, collectYearInput: { value: '2027' }, sampleLogs: [log] })
    m.buildFlatRows()
    for (const r of m.flatRows) m.testResults[r.key] = { ...RESULT }
    return m
}
/** 실제 buildWorksheetData → aoa_to_sheet */
const sheetOf = (log) => { const m = manager(log); return XLSX.utils.aoa_to_sheet(m.buildWorksheetData(m.flatRows)) }

/** 실제 exportToHeuktoram을 끝까지 돌려 다운로드될 바이트를 잡는다 */
async function exportBytes(log) {
    const m = manager(log)
    let captured = null
    m.downloadBuffer = (buf, name) => { captured = { buf, name } }
    await m.exportToHeuktoram()
    expect(captured, '내보내기가 다운로드까지 가지 않았다(오류 토스트로 끝났나)').toBeTruthy()
    return captured.buf
}

describe('흙토람 토양 서식 — 실물 대조 (2026-12-17 64열)', () => {
    it('1. A1 제목이 실물과 같다', () => {
        expect(sheetOf(soilLog()).A1.v).toBe(real('A1'))
    })

    // 🚨 실물을 그대로 복사하면 안 되는 유일한 문장
    it('2. 안내문이 실물과 같다 — 예시행 문장만 뺀다', () => {
        // 우리 파일은 **5행부터 사용자의 실제 시료**다. "5번 행의 예시내용을 삭제"를 두면
        // 안내를 따른 사용자가 자기 첫 시료를 지운다.
        const guide = sheetOf(soilLog()).A2.v
        expect(guide).toBe(expectedGuide())
        expect(guide.split('\n')).toHaveLength(25)
        expect(guide, '예시행 안내가 남으면 사용자가 자기 데이터를 지운다').not.toContain('5번 행')
        expect(guide).toContain('1회당 300건 이하')
    })

    it('3. 3·4행 헤더 64열이 실물과 전부 일치한다', () => {
        const ours = sheetOf(soilLog())
        const diffs = []
        for (const row of [3, 4]) {
            for (let c = 0; c < COLS; c++) {
                const o = val(ours, col(c) + row)
                if (real(col(c) + row) !== o) diffs.push(`${row}행 ${col(c)}: 실물=${JSON.stringify(real(col(c) + row))} 우리=${JSON.stringify(o)}`)
            }
        }
        expect(diffs, diffs.join(' | ')).toEqual([])
        expect(ours['!ref'], '열이 64개를 넘으면 흙토람 양식이 아니다').toBe('A1:BL6')
    })

    it('4. 필수 항목 * 표시가 실물과 같은 12건이다', () => {
        const ours = sheetOf(soilLog())
        const starred = (sheet) => Array.from({ length: COLS }, (_, c) => val(sheet, col(c) + '3')).filter(v => v.includes('*'))
        expect(starred(ours)).toEqual(starred(ws))
        expect(starred(ours)).toHaveLength(12)
    })

    it('5. 흙토람 시트명이 실물과 같다', () => {
        expect(SRC).toContain(`book_append_sheet(wb, ws, '${SHEET}')`)
    })

    // 🚨 과잉 치환 방어 — 공익직불제는 완전히 다른 서식이다
    it('6. 공익직불제 시트명은 그대로다', () => {
        expect(SRC, '공익직불제까지 바꾸면 그 기능이 깨진다').toContain("book_append_sheet(wb, ws, '일괄등록양식')")
    })

    // 🚨 열이 어긋나면 showErrorMessage="1" 때문에 그 칸에 값을 못 넣는다 (SLS-1-210)
    it('7. 데이터 검증이 실물과 같은 F·G·AG 열에, 실물과 같은 목록으로 걸린다', async () => {
        const sheetXml = await (await JSZip.loadAsync(readFileSync(resolve(process.cwd(), FIXTURE))))
            .file('xl/worksheets/sheet1.xml').async('string')
        const realDv = Object.fromEntries([...sheetXml.matchAll(/<dataValidation [^>]*sqref="([A-Z]+)\d+:[^"]*"><formula1>([^<]*)<\/formula1>/g)]
            .map(m => [m[1], m[2]]))
        const dv = manager(soilLog()).buildDataValidations(3)
        const cols = dv.map(v => v.sqref.match(/^([A-Z]+)/)[1])
        expect([...cols].sort()).toEqual(Object.keys(realDv).sort())
        expect([...cols].sort()).toEqual(['AG', 'F', 'G'])
        // U는 이제 경작자 주소(시도)다 — 걸리면 시도를 못 넣는다
        expect(cols).not.toContain('U')
        // formula1 문자열 그대로: F·G는 범례 셀 참조, AG는 인라인 목록
        const ours = Object.fromEntries(dv.map(v => [v.sqref.match(/^([A-Z]+)/)[1],
            v.formula || `"${v.options.join(',')}"`]))
        expect(ours).toEqual(realDv)
        // 참조가 가리키는 셀이 우리 산출물에서도 실물 범례와 같은지
        const s = sheetOf(soilLog())
        for (const a of ['BG3', 'BH3', 'BI3', 'BJ3', 'BK3', 'BL3']) expect(val(s, a), a).toBe(real(a))
    })

    it('8. 검증 범위가 열 전체다', () => {
        // 데이터 행 수로 끊으면 사용자가 행을 덧붙였을 때 그 행에는 드롭다운도 오입력 차단도 없다.
        const dv = manager(soilLog()).buildDataValidations(3)
        for (const v of dv) expect(+v.sqref.split(':')[1].replace(/[A-Z]/g, ''), v.sqref).toBe(1048576)
        expect(manager(soilLog()).buildDataValidations(0)).toEqual([])
    })

    it('9. 병합이 실물 35개와 범위까지 같다', () => {
        const sheet = {}
        manager(soilLog()).applyHeaderMerges(sheet)
        const norm = (ms) => ms.map(m => XLSX.utils.encode_range(m)).sort()
        expect(norm(sheet['!merges'])).toEqual(norm(ws['!merges']))
        expect(sheet['!merges']).toHaveLength(35)
    })

    it('10. 숨김이 실물과 같은 BF~BL에만 걸리고 데이터 열은 보인다', () => {
        // ⚠️ 개수만 세면 엉뚱한 7개를 숨겨도 통과한다 — 위치를 본다
        const widths = manager(soilLog()).getColumnWidths()
        expect(widths).toHaveLength(COLS)
        expect(hiddenOf(widths)).toEqual(hiddenOf(ws['!cols']))
        expect(hiddenOf(widths)).toEqual([57, 58, 59, 60, 61, 62, 63])
    })

    // 🚨 SLS-1-210이 놓쳤던 것 (SLS-1-212)
    it('11. 데이터 셀이 텍스트 서식이다', () => {
        // 없으면 사용자가 날짜 칸을 고칠 때 Excel이 일련번호로 바꾼다. 실물 데이터 셀도 '@'다.
        expect(ws.A5.z).toBe('@')
        expect(soilDataStyle().numFmt).toBe('@')
    })

    it('12. 안내문이 굵은 빨강 + 아래 테두리다', () => {
        // 실물 fontId 4 = <b/> + color indexed="10", borderId 4 = bottom thin.
        const a2 = objectLiteral('cellA2.s')
        expect(a2.font.bold).toBe(true)
        expect(a2.font.color.rgb).toBe('FFFF0000')
        expect(a2.border.bottom.style).toBe('thin')
    })

    // 셀에 실제로 붙는지는 아래 「내보내기 실행」 묶음과 e2e(heuktoram-export-real-output)가 본다
    it('13. 추출한 스타일 객체가 올바른 OOXML로 직렬화된다', async () => {
        const sheet = XLSX.utils.aoa_to_sheet([['guide'], ['data']])
        sheet.A1.s = objectLiteral('cellA2.s')
        sheet.A2.s = soilDataStyle()
        const wb = XLSX.utils.book_new()
        XLSX.utils.book_append_sheet(wb, sheet, 'T')
        const zip = await JSZip.loadAsync(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }))
        const styles = await zip.file('xl/styles.xml').async('string')
        expect(styles, 'numFmt @ → numFmtId 49').toContain('numFmtId="49"')
        expect(styles).toContain('applyNumberFormat="1"')
        expect(styles, '굵게').toContain('<b/>')
        expect(styles, '빨강').toContain('rgb="FFFF0000"')
        expect(styles, '아래 테두리').toContain('<bottom style="thin">')
    })
})

describe('흙토람 데이터 행 — 열 이동·개인정보·동의 (SLS-1-302)', () => {
    // 실물 헤더 위치로 데이터 칸을 찾는다 — 우리 헤더가 아니라 fixture가 기준이다
    const realCol = (row, text) => {
        for (let c = 0; c < COLS; c++) if (real(col(c) + row) === text) return c
        throw new Error(`실물 ${row}행에 ${JSON.stringify(text)}가 없다`)
    }
    const cell = (sheet, c, r = 5) => sheet[col(c) + r] ? sheet[col(c) + r].v : ''

    it('작물명·성토여부·분석값 13개가 실물 헤더 바로 아래에 들어간다 (구 T~AH → AF~AT)', () => {
        const s = sheetOf(soilLog())
        expect(realCol(3, ' *작물명 또는\n작물코드')).toBe(idx('AF'))
        expect(cell(s, realCol(3, ' *작물명 또는\n작물코드'))).toBe('벼')
        expect(cell(s, realCol(3, ' *작물명 또는\n작물코드'), 6), '하위필지 행').toBe('콩')
        expect(cell(s, realCol(3, '*성토여부'))).toBe('미해당')
        expect(cell(sheetOf(soilLog({ parcels: [{ ...soilLog().parcels[0], category: '성토' }] })), idx('AG')), '성토').toBe('해당')
        for (const [header, field] of Object.entries(RESULT_BY_HEADER)) {
            expect(cell(s, realCol(3, header)), header).toBe(RESULT[field])
        }
        expect(realCol(3, '암모니아태\n질소')).toBe(idx('AT'))
    })

    it('A~S(0~18)는 구 양식과 같은 자리·같은 값이다', () => {
        const s = sheetOf(soilLog())
        expect([0, 1, 2, 3, 5, 7, 8, 9, 10, 11, 13, 17, 18].map(c => cell(s, c))).toEqual(
            ['필지', '2027', '2027-01-05', '논', '일반적인토양검정-0', '321', '경상북도', '봉화군', '봉화읍', '내성리', '100', '1000', '2027-01-20'])
        expect(cell(s, 0, 6)).toBe('하위필지')
    })

    it('경작자 성명(T)·주소(U~AB)·전화(AU)가 채워지고 조회용 AC~AE는 비어 있다 — 동의와 무관하다', () => {
        expect(real('T3')).toBe('경작자명')
        expect(realCol(3, '경작자 주소')).toBe(idx('U'))
        for (const consent of ['Y', 'N', undefined]) {
            const s = sheetOf(soilLog({ heuktoramOptionalConsent: consent, addressRoad: '경상북도 봉화군 봉화읍 내성로 12-3 (내성리)', addressDetail: '101동 202호' }))
            for (const r of [5, 6]) {
                expect([idx('T'), ...Array.from({ length: 8 }, (_, i) => idx('U') + i)].map(c => cell(s, c, r)), `${consent} ${r}행`)
                    .toEqual(['합성농가', '경상북도', '봉화군', '봉화읍', '내성로', '12', '3', '101동 202호', '내성리'])
                expect(cell(s, idx('AU'), r), `AU ${consent}`).toBe('01000000000')
                for (const c of [idx('AC'), idx('AD'), idx('AE')]) expect(cell(s, c, r), `${col(c)}${r}`).toBe('')
            }
        }
    })

    it('생년월일·법인번호·경영체번호는 출력 어디에도 없다 (이번 범위 밖)', () => {
        const s = sheetOf(soilLog({ heuktoramOptionalConsent: 'Y' }))
        const text = JSON.stringify(Object.entries(s).filter(([a]) => !a.startsWith('!')).map(([, v]) => v.v))
        for (const k of ['birthDate', 'corpNumber', 'businessRegNo']) expect(text, k).not.toContain(PERSONAL[k])
    })

    it('경작자 정보가 없는 레코드는 T·U~AB·AU가 빈칸이다', () => {
        const s = sheetOf(soilLog({ name: '', addressRoad: '', address: '', addressDetail: '', phoneNumber: '' }))
        for (const c of [idx('T'), ...Array.from({ length: 8 }, (_, i) => idx('U') + i), idx('AU')]) expect(cell(s, c), col(c)).toBe('')
    })

    // 경작자 주소 분해 표 — [addressRoad, address(구 필드), addressDetail] → U~AB 8칸
    it.each([
        ['전북특별자치도 완주군 이서면 농생명로 166', '', '', ['전북특별자치도', '완주군', '이서면', '농생명로', '166', '', '', '']],
        ['경북 봉화군 봉화읍 중앙로12번길 5-1 (내성리)', '', '2층', ['경상북도', '봉화군', '봉화읍', '중앙로12번길', '5', '1', '2층', '내성리']],
        ['서울특별시 강남구 테헤란로 152', '', '', ['서울특별시', '강남구', '', '테헤란로', '152', '', '', '']],
        ['', '(36202) 경상북도 안동시 풍천면 도청대로 455', '', ['경상북도', '안동시', '풍천면', '도청대로', '455', '', '', '']],
        ['경상북도 봉화군 봉화읍 내성로 12 별관', '', '', ['경상북도', '봉화군', '봉화읍', '내성로 12 별관', '', '', '', '']],
        ['-', '', '', ['', '', '', '', '', '', '', '']],
        ['', '', '  ', ['', '', '', '', '', '', '', '']],
    ])('경작자 주소 %j / %j / %j → U~AB', (addressRoad, address, addressDetail, expected) => {
        const s = sheetOf(soilLog({ addressRoad, address, addressDetail }))
        expect(Array.from({ length: 8 }, (_, i) => cell(s, idx('U') + i))).toEqual(expected)
    })

    it('경작자 성명 앞뒤 공백은 지우고, 숫자·객체 같은 잘못된 값은 빈칸으로 둔다', () => {
        expect(cell(sheetOf(soilLog({ name: '  홍길동 ' })), idx('T'))).toBe('홍길동')
        for (const v of [123, null, undefined, {}]) expect(cell(sheetOf(soilLog({ name: v })), idx('T')), JSON.stringify(v)).toBe('')
    })

    it('AY~BL 데이터 행은 비어 있다 (범례는 3행에만)', () => {
        const s = sheetOf(soilLog())
        for (const r of [5, 6]) {
            for (let c = idx('AY'); c < COLS; c++) expect(cell(s, c, r), `${col(c)}${r}`).toBe('')
        }
    })

    it('AV(흙토람 필수)·AX(제3자 필수)는 Y, AW(흙토람 선택)는 기본 N', () => {
        const s = sheetOf(soilLog())
        expect(realCol(4, '흙토람 제공 동의(필수)')).toBe(idx('AV'))
        expect(realCol(4, '흙토람 제공 동의(선택)')).toBe(idx('AW'))
        expect(realCol(4, '제3자 \n제공동의(필수)')).toBe(idx('AX'))
        for (const r of [5, 6]) {
            expect(cell(s, idx('AV'), r)).toBe('Y')
            expect(cell(s, idx('AW'), r)).toBe('N')
            expect(cell(s, idx('AX'), r)).toBe('Y')
        }
    })

    it("AW는 레코드의 heuktoramOptionalConsent가 정확히 'Y'일 때만 Y다", () => {
        const yes = sheetOf(soilLog({ heuktoramOptionalConsent: 'Y' }))
        expect(cell(yes, idx('AW'))).toBe('Y')
        expect(cell(yes, idx('AW'), 6), '하위필지 행도 레코드 값을 따른다').toBe('Y')
        // 동의는 저장 후 수정 불가다 — 느슨한 비교로 잘못된 Y가 나가면 되돌릴 수 없다
        for (const v of ['N', 'y', ' Y', 'Y ', '', true, 1, 'YES', ['Y'], null, undefined]) {
            expect(cell(sheetOf(soilLog({ heuktoramOptionalConsent: v })), idx('AW')), JSON.stringify(v)).toBe('N')
        }
    })
})

describe('흙토람 AU(신청인 휴대전화) — 010 11자리일 때만, 동의와 무관', () => {
    const cell = (sheet, c, r = 5) => sheet[col(c) + r] ? sheet[col(c) + r].v : ''
    /** [AW, AU] — 필지·하위필지 두 행이 같은 값인지도 함께 본다 */
    const awAu = (consent, phoneNumber) => {
        const s = sheetOf(soilLog({ heuktoramOptionalConsent: consent, phoneNumber }))
        const rows = [5, 6].map(r => [cell(s, idx('AW'), r), cell(s, idx('AU'), r)])
        expect(rows[1], '하위필지 행').toEqual(rows[0])
        return rows[0]
    }

    it('실물 3~4행 AU 헤더가 신청인 휴대전화다 (열 위치는 fixture가 정한다)', () => {
        expect(real('AU3') + real('AU4')).toContain('휴대전화')
    })

    // 정규화 표 — 동의 Y. 하이픈·공백·괄호·점·+82·0082·전각을 걷어내고 010 11자리만 남긴다
    it.each([
        ['010-1234-5678', '01012345678', '하이픈'],
        ['01012345678', '01012345678', '숫자만'],
        [' 010 1234 5678 ', '01012345678', '공백'],
        ['010.1234.5678', '01012345678', '점'],
        ['(010)1234-5678', '01012345678', '괄호'],
        ['+82 10-1234-5678', '01012345678', '+82'],
        ['+821012345678', '01012345678', '+82 붙여 씀'],
        ['+82-010-1234-5678', '01012345678', '+82 뒤 0 유지'],
        ['+82 (0)10 1234 5678', '01012345678', '+82 (0)'],
        ['0082-10-1234-5678', '01012345678', '0082'],
        ['0082 010 1234 5678', '01012345678', '0082 뒤 0 유지'],
        ['０１０－１２３４－５６７８', '01012345678', '전각'],
        ['054-672-1234', '', '유선'],
        ['02-123-4567', '', '서울 유선'],
        ['010-123-4567', '', '010 10자리'],
        ['011-123-4567', '', '010 아닌 휴대전화 국번'],
        ['010-1234-56789', '', '12자리'],
        ['010-1234-5678, 054-672-1234', '', '번호 둘'],
        ['82-10-1234-5678', '', '+ 없는 82'],
        ['+82', '', '+82만'],
        ['0082', '', '0082만'],
        [1012345678, '', '숫자형(앞 0 유실)'],
        ['', '', '빈 번호'],
        [undefined, '', '번호 없음'],
        [null, '', 'null'],
        [{}, '', '객체'],
    ])('동의 Y · %j → AU %j (%s)', (phone, expected) => {
        expect(awAu('Y', phone)).toEqual(['Y', expected])
    })

    // 동의 표 — AW는 정확히 'Y'만 Y, AU는 동의와 무관하게 채워진다 (소유자 결정)
    it.each([
        ['N'], [undefined], [null], ['y'], [' Y'], ['YES'], [true], [1], [['Y']], [''],
    ])('동의 %j · 010-1234-5678 → AW N, AU 01012345678', (consent) => {
        expect(awAu(consent, '010-1234-5678')).toEqual(['N', '01012345678'])
    })

    it('AU는 문자열이라 앞자리 0이 남는다', () => {
        const s = sheetOf(soilLog({ heuktoramOptionalConsent: 'Y', phoneNumber: '010-1234-5678' }))
        expect(s[col(idx('AU')) + 5].t).toBe('s')
    })
})

describe('흙토람 내보내기 — 선택 동의 점검 (SLS-1-304)', () => {
    // 같은 접수번호 321을 작물 분할(321, 321-1)로 가진 두 레코드
    const pair = (a, b, phone = '010-1234-5678') => [
        soilLog({ id: 'a', receptionNumber: '321', heuktoramOptionalConsent: a, phoneNumber: phone }),
        soilLog({ id: 'b', receptionNumber: '321-1', heuktoramOptionalConsent: b, phoneNumber: phone }),
    ]
    function managerOf(logs) {
        const m = manager(logs[0])
        m.sampleLogs = logs
        m.buildFlatRows()
        for (const r of m.flatRows) m.testResults[r.key] = { ...RESULT }
        return m
    }
    async function run(m, answer) {
        const seen = { asked: null, downloaded: false, toasts: [] }
        const saved = { c: globalThis.confirm, t: window.showToast }
        globalThis.confirm = (msg) => { seen.asked = msg; return answer }
        window.showToast = (msg, type) => seen.toasts.push({ msg, type })
        m.downloadBuffer = () => { seen.downloaded = true }
        try { await m.exportToHeuktoram() } finally { globalThis.confirm = saved.c; window.showToast = saved.t }
        return seen
    }

    it('같은 시료번호 안에서 AW가 갈리면 mixed로 잡는다', () => {
        const m = managerOf(pair('Y', 'N'))
        expect(new Set(m.flatRows.map(r => m.sampleNumberOf(r))), '두 레코드가 같은 시료번호로 묶인다').toEqual(new Set(['321']))
        expect(m.checkOptionalConsent(m.flatRows).mixed).toEqual(['321'])
        const same = managerOf(pair('Y', 'Y'))
        expect(same.checkOptionalConsent(same.flatRows).mixed).toEqual([])
        // 필드 없음과 'N'은 같은 미동의다 — 섞여도 경고하지 않는다
        const legacy = managerOf(pair(undefined, 'N'))
        expect(legacy.checkOptionalConsent(legacy.flatRows).mixed).toEqual([])
    })

    it('AW가 섞였으면 확인을 묻고, 취소하면 다운로드하지 않는다', async () => {
        const seen = await run(managerOf(pair('Y', 'N')), false)
        expect(seen.asked).toContain('321')
        expect(seen.downloaded).toBe(false)
    })

    it('AW가 섞여도 확인하면 그대로 내보낸다', async () => {
        const seen = await run(managerOf(pair('Y', 'N')), true)
        expect(seen.asked).toContain('321')
        expect(seen.downloaded).toBe(true)
    })

    it('섞이지 않았으면 묻지 않고 내보낸다', async () => {
        const seen = await run(managerOf(pair('Y', 'Y')), true)
        expect(seen.asked).toBe(null)
        expect(seen.downloaded).toBe(true)
        expect(seen.toasts.filter(t => t.type === 'warning')).toEqual([])
    })

    it('휴대전화가 아니어서 AU를 비운 시료번호를 내보낸 뒤 알린다', async () => {
        const m = managerOf(pair('Y', 'Y', '054-672-1234'))
        expect(m.checkOptionalConsent(m.flatRows).nonMobile).toEqual(['321'])
        const seen = await run(m, true)
        expect(seen.downloaded).toBe(true)
        expect(seen.toasts.find(t => t.type === 'warning')?.msg).toContain('321')
    })

    it('미동의 행도 유선 번호면 알림 대상이다 — AU가 동의와 무관하게 채워지므로', () => {
        const m = managerOf(pair('N', 'N', '054-672-1234'))
        expect(m.checkOptionalConsent(m.flatRows).nonMobile).toEqual(['321'])
    })

    it('전화번호가 비어 있으면 알림 대상이 아니다', () => {
        const m = managerOf(pair('Y', 'Y', ''))
        expect(m.checkOptionalConsent(m.flatRows).nonMobile).toEqual([])
    })
})

describe('흙토람 내보내기 실행 — 다운로드될 파일을 실물과 대조', () => {
    let out, outWs, sheetXml
    beforeAll(async () => {
        const buf = await exportBytes(soilLog())
        out = await JSZip.loadAsync(buf)
        outWs = XLSX.read(new Uint8Array(buf), { type: 'array', cellStyles: true }).Sheets[SHEET]
        sheetXml = await out.file('xl/worksheets/sheet1.xml').async('string')
    })

    it('시트명·범위·1~4행 셀이 실물과 같다 (안내문은 예시 문장만 다르다)', () => {
        expect(outWs).toBeTruthy()
        expect(outWs['!ref']).toBe('A1:BL6')
        for (const r of [1, 3, 4]) {
            for (let c = 0; c < COLS; c++) expect(val(outWs, col(c) + r), `${col(c)}${r}`).toBe(real(col(c) + r))
        }
        expect(lf(outWs.A2.v)).toBe(expectedGuide())
    })

    it('병합·행 높이·숨김 열이 실물과 같다', () => {
        const norm = (ms) => ms.map(m => XLSX.utils.encode_range(m)).sort()
        expect(norm(outWs['!merges'])).toEqual(norm(ws['!merges']))
        expect(outWs['!rows'].slice(0, 4).map(r => r.hpt)).toEqual(ws['!rows'].slice(0, 4).map(r => r.hpt))
        expect(ws['!rows'].slice(0, 4).map(r => r.hpt), '실물 행 높이').toEqual([31.5, 351, 33, 33])
        expect(hiddenOf(outWs['!cols'])).toEqual(hiddenOf(ws['!cols']))
    })

    it('검증이 F·G·AG로 들어가고 포장 보정을 거쳤다 (CT 첫 엔트리 + xlsb bin 선언 없음)', async () => {
        expect([...sheetXml.matchAll(/sqref="([A-Z]+)5:/g)].map(m => m[1])).toEqual(['F', 'G', 'AG'])
        expect(Object.keys(out.files)[0]).toBe('[Content_Types].xml')
        expect(await out.file('[Content_Types].xml').async('string')).not.toContain('binary.macroEnabled.main')
    })

    it('데이터 행: 경작자 성명·주소·전화가 채워지고 조회용 AC~AE는 비며, 동의는 Y·N·Y다', () => {
        expect(['T5', 'V5', 'X5', 'Y5', 'AA5', 'AU5'].map(a => outWs[a]?.v ?? '')).toEqual(['합성농가', '가상시 가상구', '가상로', '1', '101호', '01000000000'])
        for (const a of ['AC5', 'AD5', 'AE5']) expect(outWs[a]?.v ?? '', a).toBe('')
        expect(['AV5', 'AW5', 'AX5'].map(a => outWs[a].v)).toEqual(['Y', 'N', 'Y'])
        expect(outWs.AF5.v).toBe('벼')
        expect(outWs.AT5.v).toBe(RESULT.NH4N)
    })

    it("선택 동의 'Y' 레코드는 파일에서도 AW=Y, AU=휴대전화(문자열)다", async () => {
        const buf = await exportBytes(soilLog({ heuktoramOptionalConsent: 'Y' }))
        const s = XLSX.read(new Uint8Array(buf), { type: 'array' }).Sheets[SHEET]
        expect(['AV5', 'AW5', 'AX5'].map(a => s[a].v)).toEqual(['Y', 'Y', 'Y'])
        expect([s.AU5.v, s.AU5.t, s.AU6.v]).toEqual(['01000000000', 's', '01000000000'])
    })

    it('동의 Y 파일과 N 파일은 AW 데이터 셀만 다르다 (시트 구조·검증·병합·스타일 불변)', async () => {
        const load = async (consent) => {
            const buf = await exportBytes(soilLog({ heuktoramOptionalConsent: consent }))
            return { zip: await JSZip.loadAsync(buf), ws: XLSX.read(new Uint8Array(buf), { type: 'array', cellStyles: true }).Sheets[SHEET] }
        }
        const [y, n] = [await load('Y'), await load('N')]
        expect(Object.keys(y.zip.files)).toEqual(Object.keys(n.zip.files))
        const diff = []
        for (const a of new Set([...Object.keys(y.ws), ...Object.keys(n.ws)])) {
            if (a.startsWith('!')) continue
            if (JSON.stringify([y.ws[a]?.v, y.ws[a]?.t, y.ws[a]?.s]) !== JSON.stringify([n.ws[a]?.v, n.ws[a]?.t, n.ws[a]?.s])) diff.push(a)
        }
        expect(diff.sort()).toEqual(['AW5', 'AW6'])
        for (const k of ['!ref', '!merges', '!cols', '!rows']) expect(JSON.stringify(y.ws[k]), k).toBe(JSON.stringify(n.ws[k]))
        const strip = (xml) => xml.replace(/<sheetData>.*<\/sheetData>/s, '')
        const sheetXml = async (z) => z.file('xl/worksheets/sheet1.xml').async('string')
        expect(strip(await sheetXml(y.zip)), 'sheetData 밖(검증·병합·열)').toBe(strip(await sheetXml(n.zip)))
        for (const f of ['xl/styles.xml', '[Content_Types].xml', 'xl/workbook.xml']) {
            expect(await y.zip.file(f).async('string'), f).toBe(await n.zip.file(f).async('string'))
        }
    })
})
