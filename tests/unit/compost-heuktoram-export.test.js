import { describe, it, expect, beforeAll } from 'vitest'
import * as XLSX from 'xlsx'
import path from 'node:path'
import fs from 'node:fs'
import { PHONE_CASES } from './helpers/heuktoram-phone-cases.js'

// SLS-1-309: 흙토람 「성분검사결과 일괄입력 양식」 42열 내보내기 (2026-12-23 수령 양식)
//
// ⚠️ 실물 양식과 직접 대조한다.
//   "병합 38개" 같은 개수 비교는 38개가 전부 엉뚱한 위치여도 통과한다.
//   하드코딩 골든은 처음에 잘못 옮겨 적으면 영원히 통과한다.
//   그래서 수령한 실물 파일을 fixture로 커밋하고 구조를 집합 비교한다.
//   fixture의 예시 5·6행(1221테스트·관리자)은 흙토람 쪽 시험 값이다.

const FIXTURE = path.join(__dirname, '../fixtures/heuktoram-compost-form-2026-12.xlsx')
const COLS = 42

let real, E

beforeAll(async () => {
    // jsdom 환경에서는 XLSX.readFile의 fs 접근이 막히므로 버퍼로 읽는다.
    // cellStyles 없으면 !cols가 undefined로 나온다.
    const wb = XLSX.read(fs.readFileSync(FIXTURE), { type: 'buffer', cellStyles: true })
    real = wb.Sheets['검정정보일괄입력']

    global.XLSX = XLSX
    window.XLSX = XLSX
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/address-parser.js')
    await import('../../src/shared/lot-address-parser.js')
    await import('../../src/shared/compost-fields.js')
    await import('../../src/compost-analysis/compost-heuktoram-export.js')
    E = window.CompostHeuktoramExport
})

const log = (over = {}) => ({
    id: 'c1', receptionNumber: '101', date: '2026-07-01',
    farmName: '가나농장', farmAddress: '경상북도 봉화군 봉화읍 문단리 699-2',
    farmArea: '2000', farmAreaUnit: 'm2',
    sampleType: '가축분퇴비', animalType: '돼지',
    productionDate: '2026-06-01', samplingDate: '2026-06-15',
    businessNumber: '111-11-11111', isFarm: '해당', fertilizerLawApplies: '미해당',
    note: '비고내용', purpose: '성분검사',
    name: ' 홍길동 ', phoneNumber: '010-1234-5678',
    addressRoad: '경상북도 봉화군 봉화읍 내성로 1', addressDetail: '101호',
    heuktoramOptionalConsent: 'Y',
    ...over
})

const result = (over = {}) => ({
    testDate: '2026-07-20', maturity: '부숙완료',
    moisture: '62.1', copper: '210', zinc: '880',
    nitrogen: '1.2', phosphorus: '0.8', potassium: '0.5',
    finalOpinion: '적합', ...over
})

const build = (logs, results) =>
    E.buildWorkbook(logs.map(l => ({ key: l.id, log: l })), results)

/** 병합에 덮인 셀은 v가 undefined다 — 빈 값으로 본다 */
const rowOf = (sheet, r) => {
    const out = []
    for (let c = 0; c < COLS; c++) {
        const cell = sheet[XLSX.utils.encode_cell({ r, c })]
        out.push(cell && cell.v !== undefined ? String(cell.v) : '')
    }
    return out
}

/** fixture 3·4행 헤더 문자열 → 열 인덱스. 열 위치를 코드 상수가 아니라 실물이 정하게 한다 */
const colOf = (header) => {
    for (const r of [2, 3]) {
        const i = rowOf(real, r).indexOf(header)
        if (i !== -1) return i
    }
    throw new Error(`fixture에 헤더 ${header} 없음`)
}

const fixtureZip = async () => (await import('jszip')).default.loadAsync(fs.readFileSync(FIXTURE))

describe('실물 양식 구조 대조', () => {
    it('1. 시트명·열수가 실물과 같다', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        expect(E.SHEET_NAME).toBe('검정정보일괄입력')
        expect(real, 'fixture에 같은 이름의 시트가 있다').toBeTruthy()
        expect(XLSX.utils.decode_range(ws['!ref']).e.c + 1).toBe(COLS)
        expect(XLSX.utils.decode_range(real['!ref']).e.c + 1).toBe(COLS)
    })

    it('2. 병합이 실물과 집합으로 일치한다 (개수가 아니라 위치)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        const mine = ws['!merges'].map(m => XLSX.utils.encode_range(m)).sort()
        const theirs = real['!merges'].map(m => XLSX.utils.encode_range(m)).sort()
        expect(mine).toEqual(theirs)
        expect(mine).toHaveLength(38)
    })

    it('3. 열 너비가 실물과 일치한다 (42개)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        const mine = ws['!cols'].slice(0, COLS).map(c => c.wpx)
        const theirs = real['!cols'].slice(0, COLS).map(c => c && c.wpx)
        expect(mine).toEqual(theirs)
    })

    it('4. 행 높이가 실물과 일치한다 (2행 안내문 409.5 포함)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        const mine = ws['!rows'].map(r => r.hpt)
        const theirs = real['!rows'].slice(0, 4).map(r => r && r.hpt)
        expect(mine).toEqual(theirs)
        expect(mine[1]).toBe(409.5)
    })

    it('5. 3·4행 헤더 문자열이 실물과 일치한다 (공백·줄바꿈 포함)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        expect(rowOf(ws, 2)).toEqual(rowOf(real, 2))
        expect(rowOf(ws, 3)).toEqual(rowOf(real, 3))
    })

    it('6. 제목이 실물과 같다', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        expect(ws['A1'].v).toBe(real['A1'].v)
    })

    // 실물 styles.xml의 채움(테마색)을 RGB로 풀어 헤더 84칸 전부를 대조한다
    it('6b. 헤더 채움색·파란 글자가 실물과 일치한다', async () => {
        const zip = await fixtureZip()
        const sheet = await zip.file('xl/worksheets/sheet1.xml').async('string')
        const styles = await zip.file('xl/styles.xml').async('string')
        const fills = [...styles.match(/<fills[\s\S]*?<\/fills>/)[0].matchAll(/<fill>([\s\S]*?)<\/fill>/g)].map(m => m[1])
        const fonts = [...styles.match(/<fonts[\s\S]*?<\/fonts>/)[0].matchAll(/<font>([\s\S]*?)<\/font>/g)].map(m => m[1])
        const xfs = [...styles.match(/<cellXfs[\s\S]*?<\/cellXfs>/)[0].matchAll(/<xf [^>]*/g)].map(m => m[0])
        const RGB = [
            [/theme="5" tint="0\.59/, 'FFE6B9B8'],
            [/rgb="FF92D050"/, 'FF92D050'],
            [/theme="0" tint="-0\.24/, 'FFBFBFBF'],
            [/theme="0" tint="-0\.14/, 'FFD9D9D9'],
            [/indexed="22"/, 'FFC0C0C0'],
        ]
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        for (const r of [2, 3]) {
            for (let c = 0; c < COLS; c++) {
                const ref = XLSX.utils.encode_cell({ r, c })
                const s = Number(sheet.match(new RegExp(`<c r="${ref}"[^>]*? s="(\\d+)"`))[1])
                const fill = fills[Number(xfs[s].match(/fillId="(\d+)"/)[1])]
                const font = fonts[Number(xfs[s].match(/fontId="(\d+)"/)[1])]
                const rgb = RGB.find(([re]) => re.test(fill))
                expect(rgb, `${ref} 채움 해석`).toBeTruthy()
                expect(ws[ref].s.fill.fgColor.rgb, `${ref} 채움`).toBe(rgb[1])
                expect(ws[ref].s.font.color?.rgb === 'FF0000FF', `${ref} 파란 글자`)
                    .toBe(font.includes('rgb="FF0000FF"'))
            }
        }
    })

    it('6c. 실물 5행 예시를 같은 입력으로 재현하면 42칸이 그대로 같다', () => {
        // 실물 5행: 법인 1221테스트, 신청자 관리자, 동의 Y·Y·Y, 신청인주소 공란.
        // 6행은 용도구분 액비처방용·연계구분 자가액비라 통째로 재현하지 못한다(우리는 검사결과통보용 고정) — 6d가 개인정보 칸만 본다.
        const ex = log({
            receptionNumber: '1001', date: '2026-12-07',
            farmAddress: '전북특별자치도 완주군 이서면 금평리 4000-1',
            applicantType: '법인', farmName: '1221테스트', name: '관리자', phoneNumber: '010-2345-6789',
            addressRoad: '', addressDetail: '', address: '',
            businessNumber: '111-11-11111', farmArea: '1500', farmAreaUnit: 'm2', isFarm: '해당',
            note: '', samplingDate: '2026-12-07', productionDate: '2026-12-07',
            fertilizerLawApplies: '미해당', sampleType: '가축분퇴비', animalType: '돼지',
            purpose: '성분검사 퇴액비 테스트', heuktoramOptionalConsent: 'Y',
        })
        const r = result({
            testDate: '2026-12-07', maturity: '미부숙', moisture: '2.1', copper: '12.1',
            zinc: '12.4', salinity: '5.9', nitrogen: '5.9', phosphorus: '3.5', potassium: '4.1',
            finalOpinion: '의견',
        })
        // SLS-1-340: 돼지의 검사 항목이 아닌 염분(AI)만 실물과 다르게 비운다
        const expected = rowOf(real, 4)
        expected[XLSX.utils.decode_col('AI')] = ''
        expect(E.buildRow(ex, r).map(String)).toEqual(expected)
    })

    it('6d. 실물 6행(AO=N인데 신청자명 있음)과 L·M·U·AN~AP가 같다', () => {
        const ex = log({ name: '관리자', phoneNumber: '', addressRoad: '', addressDetail: '', address: '',
            heuktoramOptionalConsent: 'N' })
        const cols = ['신청자명', '신청인 휴대전화번호', '신청인주소',
            '흙토람 제공 동의(필수)', '흙토람 제공 동의(선택)', '제3자 \n제공동의(필수)'].map(colOf)
        const mine = E.buildRow(ex, result())
        expect(cols.map(c => String(mine[c]))).toEqual(cols.map(c => rowOf(real, 5)[c]))
        expect(rowOf(real, 5)[colOf('신청자명')]).toBe('관리자')
    })
})

describe('데이터 유효성 (S·Z열 드롭다운)', () => {
    it('7. 실물 파일의 유효성 선언과 같다 (한 선언에 두 범위)', async () => {
        const zip = await fixtureZip()
        const xml = await zip.file('xl/worksheets/sheet1.xml').async('string')
        const all = [...xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"[^>]*>[\s\S]*?<formula1>(.*?)<\/formula1>/g)]
        expect(all).toHaveLength(1)
        expect(E.buildDataValidations()).toEqual([
            { sqref: all[0][1], options: all[0][2].replace(/&quot;|"/g, '').split(',') },
        ])
        expect(all[0][1]).toBe('S5:S1048576 Z5:Z1048576')
    })

    it('8. 드롭다운 열이 농가여부·비료관리법 헤더와 맞다', () => {
        const [s, z] = E.buildDataValidations()[0].sqref.split(' ').map(r => XLSX.utils.decode_range(r).s.c)
        expect(s).toBe(colOf('*농가여부'))
        expect(z).toBe(colOf('*비료관리법\n해당여부'))
    })

    it('9. XML이 Excel 스펙대로 생성된다', () => {
        const xml = E.buildDataValidationsXml(E.buildDataValidations())
        expect(xml).toContain('<dataValidations count="1">')
        expect(xml).toContain('type="list"')
        expect(xml).toContain('sqref="S5:S1048576 Z5:Z1048576"')
        expect(xml).toContain('&quot;해당,미해당,Y,N&quot;')
    })

    it('10. JSZip이 있으면 mergeCells 뒤에 주입된다', async () => {
        window.JSZip = (await import('jszip')).default
        const buf = XLSX.write(build([log()], { c1: result() }), { type: 'array', bookType: 'xlsx' })
        const patched = await E.injectDataValidations(buf, E.buildDataValidations())
        const zip = await window.JSZip.loadAsync(patched)
        const xml = await zip.file('xl/worksheets/sheet1.xml').async('string')
        expect(xml).toContain('sqref="S5:S1048576 Z5:Z1048576"')
        expect(xml.indexOf('</mergeCells>')).toBeLessThan(xml.indexOf('<dataValidations'))
    })

    it('11. JSZip이 없으면 원본을 그대로 돌려준다 (throw하지 않음)', async () => {
        const saved = window.JSZip
        delete window.JSZip
        try {
            const buf = XLSX.write(build([log()], { c1: result() }), { type: 'array', bookType: 'xlsx' })
            const out = await E.injectDataValidations(buf, E.buildDataValidations())
            expect(out).toBe(buf)
        } finally {
            window.JSZip = saved
        }
    })
})

describe('값 매핑 — 열 위치는 fixture 헤더로 찾는다', () => {
    const rowFor = (l, r) => E.buildRow(l, r)

    it('12. 용도구분은 검사결과통보용 고정, 전자인계 열은 공란', () => {
        const row = rowFor(log(), result())
        expect(row[colOf('*용도구분')]).toBe('검사결과통보용')
        expect(row[colOf('*업체명')]).toBe('')
        expect(row[colOf('*업체번호')]).toBe('')
        expect(row[colOf('*연계구분')]).toBe('')
    })

    it('13. 대상지 주소가 C~I 7칸으로 분해된다', () => {
        const row = rowFor(log(), result())
        expect(row.slice(colOf('시도'), colOf('지번2') + 1))
            .toEqual(['경상북도', '봉화군', '봉화읍', '문단리', '', '699', '2'])
    })

    it('14. 산 지번은 지번구분에 "산"이 들어간다', () => {
        const row = rowFor(log({ farmAddress: '경상북도 봉화군 봉화읍 문단리 산 12-3' }), result())
        expect(row[colOf('지번 구분')]).toBe('산')
        expect(row[colOf('지번1')]).toBe('12')
        expect(row[colOf('지번2')]).toBe('3')
    })

    it('14b. 지금 시료종류·축종의 검사 항목이 아닌 옛 구리·아연·염분은 싣지 않는다', () => {
        const all = result({ salinity: '1.5' })
        const of = (over) => {
            const row = E.buildRow(log(over), all)
            return ['AG', 'AH', 'AI'].map(c => row[XLSX.utils.decode_col(c)])
        }
        const L = '가축분뇨발효액'
        expect(of({ animalType: '소' })).toEqual(['', '', '1.5'])
        expect(of({ animalType: '소·젖소' })).toEqual(['', '', '1.5'])
        expect(of({ animalType: '돼지' })).toEqual(['210', '880', ''])
        expect(of({ animalType: '메추리' })).toEqual(['', '', ''])
        expect(of({ animalType: '' })).toEqual(['', '', ''])
        expect(of({ sampleType: L, animalType: '소' })).toEqual(['', '', ''])
        expect(of({ sampleType: L, animalType: '돼지' })).toEqual(['210', '880', ''])
        // 옛 표기·빈값은 검정결과 화면과 같이 퇴비 규칙
        expect(of({ sampleType: '가축분액비', animalType: '소' })).toEqual(['', '', '1.5'])
        expect(of({ sampleType: '', animalType: '돼지' })).toEqual(['210', '880', ''])
        expect(all).toEqual(result({ salinity: '1.5' }))
    })

    it('15. 축종 매핑 — 소 → 소·젖소, 없는 축종은 기타 + 원문 비고', () => {
        const AB = colOf('*축종'), AC = colOf('축종_비고\n(축종이 기타인 경우에만 입력)')
        expect(rowFor(log({ animalType: '소' }), result())[AB]).toBe('소·젖소')
        expect(rowFor(log({ animalType: '돼지' }), result())[AC]).toBe('')
        const other = rowFor(log({ animalType: '메추리' }), result())
        expect([other[AB], other[AC]]).toEqual(['기타', '메추리'])
    })

    it('16. 완전부숙은 부숙완료로 정규화된다', () => {
        expect(rowFor(log(), result({ maturity: '완전부숙' }))[colOf('*부숙도_성적')]).toBe('부숙완료')
        expect(rowFor(log(), result({ maturity: '부숙후기' }))[colOf('*부숙도_성적')]).toBe('부숙후기')
    })

    it('17. 면적은 getAreaInSqm 재사용 — 평도 ㎡로 환산된다', () => {
        const P = colOf('*면적(㎡)')
        expect(rowFor(log({ farmArea: '2000', farmAreaUnit: 'm2' }), result())[P]).toBe('2000')
        expect(rowFor(log({ farmArea: '454', farmAreaUnit: 'pyeong' }), result())[P]).toBe('1501')
    })

    it('18. 법인이 아니면 법인명을 비운다', () => {
        expect(rowFor(log(), result())[colOf('*법인명')]).toBe('')
        expect(rowFor(log({ applicantType: '법인' }), result())[colOf('*법인명')]).toBe('가나농장')
    })

    // 열이 3칸·6칸 밀린 뒤에도 각 값이 제 헤더 아래에 있는지 — 실물 헤더로 확인한다
    it.each([
        ['*접수일자', '2026-07-01'], ['*시료번호', '101'], ['사업자등록번호', '111-11-11111'],
        ['*농가여부', '해당'], ['비고', '비고내용'], ['*채취일자', '2026-06-15'],
        ['생산일자', '2026-06-01'], ['*검사일자', '2026-07-20'], ['*비료관리법\n해당여부', '미해당'],
        ['*시료종류', '가축분퇴비'], ['용도', '성분검사'], ['*부숙도_성적', '부숙완료'],
        ['*함수율_성적', '62.1'], ['*구리_성적', '210'], ['*아연_성적', '880'], ['*염분_성적', ''],
        ['*질소', '1.2'], ['*인산', '0.8'], ['*칼리', '0.5'], ['최종검토의견', '적합'],
    ])('19. %j 열 = %j', (header, expected) => {
        expect(rowFor(log(), result())[colOf(header)]).toBe(expected)
    })
})

describe('개인정보 동의 — AN·AP 고정, L·M·U는 AO와 무관 (토양과 같음, SLS-1-311)', () => {
    const at = (row, header) => row[colOf(header)]
    const lmuOf = (over) => {
        const row = E.buildRow(log(over), result())
        return [at(row, '신청자명'), at(row, '신청인 휴대전화번호'), at(row, '신청인주소')]
    }

    it('20. 기본값은 「동의와 무관하게 채움」이다 (소유자 결정 2026-12-23)', () => {
        expect(E.PERSONAL_INFO_NEEDS_OPTIONAL_CONSENT).toBe(false)
    })

    it.each([
        ['Y'], ['N'], [undefined], [null], [''],
    ])('21. 동의 %j여도 AN·AP는 Y', (consent) => {
        const row = E.buildRow(log({ heuktoramOptionalConsent: consent }), result())
        expect(at(row, '흙토람 제공 동의(필수)')).toBe('Y')
        expect(at(row, '제3자 \n제공동의(필수)')).toBe('Y')
    })

    it.each([
        ['Y', 'Y'], ['N', 'N'], [undefined, 'N'], [null, 'N'], ['y', 'N'], [' Y', 'N'],
        ['YES', 'N'], [true, 'N'], [1, 'N'], [['Y'], 'N'], ['', 'N'],
    ])('22. 동의 %j → AO %j (정확히 Y만)', (consent, expected) => {
        expect(at(E.buildRow(log({ heuktoramOptionalConsent: consent }), result()), '흙토람 제공 동의(선택)'))
            .toBe(expected)
    })

    const ADDR = '경상북도 봉화군 봉화읍 내성로 1 101호'
    const CONSENTS = [['Y'], ['N'], [undefined], [null], [''], ['y']]
    it.each(CONSENTS)('23. AO %j여도 L·M·U가 채워진다 — 휴대전화면 셋 다, 유선·없음이면 M만 공란', (consent) => {
        const of = (phoneNumber) => lmuOf({ heuktoramOptionalConsent: consent, phoneNumber })
        expect(of('010-1234-5678')).toEqual(['홍길동', '01012345678', ADDR])
        expect(of('054-672-1234')).toEqual(['홍길동', '', ADDR])
        expect(of('')).toEqual(['홍길동', '', ADDR])
    })

    it.each(PHONE_CASES)('24. 정규화 표(토양 AU와 공유) · %j → M %j (%s) — 동의 Y·N 같음', (phoneNumber, expected) => {
        expect(lmuOf({ phoneNumber, heuktoramOptionalConsent: 'Y' })[1]).toBe(expected)
        expect(lmuOf({ phoneNumber, heuktoramOptionalConsent: 'N' })[1]).toBe(expected)
    })

    it.each([
        [{ addressRoad: '경북 봉화군 봉화읍 내성로 1', addressDetail: '101호' }, '경북 봉화군 봉화읍 내성로 1 101호', '도로명 + 상세'],
        [{ addressRoad: ' 경북 봉화군 봉화읍 내성로 1 ', addressDetail: '' }, '경북 봉화군 봉화읍 내성로 1', '상세 없음'],
        [{ addressRoad: '', addressDetail: '', address: '(36000) 경북 봉화군 봉화읍 내성로 1 101호' }, '경북 봉화군 봉화읍 내성로 1 101호', '옛 기록 — 우편번호 접두 제거'],
        [{ addressRoad: undefined, addressDetail: undefined, address: '경북 봉화군 봉화읍' }, '경북 봉화군 봉화읍', '가져오기 기록 — address만'],
        [{ addressRoad: '-', addressDetail: '' }, '', '목록 자리표시 -'],
        [{ addressRoad: '', addressDetail: '', address: '' }, '', '주소 없음'],
        [{ addressRoad: 42, addressDetail: null, address: null }, '', '문자열 아님'],
    ])('25. 신청인주소 %j → U %j (%s)', (over, expected) => {
        expect(lmuOf(over)[2]).toBe(expected)
    })

    it.each([
        [' 홍길동 ', '홍길동'], ['', ''], [undefined, ''], [42, ''],
    ])('26. 신청자명 %j → L %j (법인도 대표자 성명)', (name, expected) => {
        expect(lmuOf({ name })[0]).toBe(expected)
        expect(lmuOf({ name, applicantType: '법인' })[0]).toBe(expected)
        expect(lmuOf({ name, heuktoramOptionalConsent: 'N' })[0]).toBe(expected)
    })

    it('27. 휴대전화가 아니어서 M을 비운 시료번호를 모은다 (동의와 무관 — 토양과 같음, 중복 제거)', () => {
        const rows = [
            log({ id: 'a', receptionNumber: '1', phoneNumber: '054-672-1234' }),
            log({ id: 'b', receptionNumber: '1', phoneNumber: '02-123-4567' }),
            log({ id: 'c', receptionNumber: '2', phoneNumber: '010-1234-5678' }),
            log({ id: 'd', receptionNumber: '3', phoneNumber: '' }),
            log({ id: 'e', receptionNumber: '4', phoneNumber: '054-672-1234', heuktoramOptionalConsent: 'N' }),
            log({ id: 'f', receptionNumber: '5', phoneNumber: '011-123-4567' }),
            log({ id: 'g', receptionNumber: '6', phoneNumber: '02-123-4567', heuktoramOptionalConsent: undefined }),
            log({ id: 'h', receptionNumber: '7', phoneNumber: '010-1234-5678', heuktoramOptionalConsent: 'N' }),
        ].map(l => ({ key: l.id, log: l }))
        expect(E.nonMobileReceptionNumbers(rows)).toEqual(['1', '4', '5', '6'])
    })

    it('28. exportFile이 비운 시료번호를 돌려준다', async () => {
        window.JSZip = (await import('jszip')).default
        await import('../../src/shared/xlsx-package.js')
        // downloadBuffer는 모듈 안에서 직접 불리므로 Blob URL만 막는다
        const saved = { c: URL.createObjectURL, r: URL.revokeObjectURL }
        URL.createObjectURL = () => 'blob:x'
        URL.revokeObjectURL = () => {}
        try {
            const out = await E.exportFile(
                [{ key: 'c1', log: log({ phoneNumber: '054-672-1234' }) }], { c1: result() }, 't.xlsx')
            expect(out).toEqual({ nonMobile: ['101'] })
        } finally {
            URL.createObjectURL = saved.c
            URL.revokeObjectURL = saved.r
        }
    })
})

describe('보안·구조', () => {
    it('29. 수식 인젝션이 무력화된다 (sanitizeExcelAoa) — 비고·의견·신청자명·주소', () => {
        const ws = build(
            [log({ note: '=1+1', name: '=HYPERLINK("x")', addressRoad: '+SUM(1)', addressDetail: '' })],
            { c1: result({ finalOpinion: '=cmd|calc' }) }
        ).Sheets[E.SHEET_NAME]
        for (const h of ['비고', '최종검토의견', '신청자명', '신청인주소']) {
            const v = ws[XLSX.utils.encode_cell({ r: 4, c: colOf(h) })].v
            expect(String(v), h).not.toMatch(/^[=+]/)
            expect(String(v), `${h} 내용이 남는다`).not.toBe('')
        }
    })

    it('30. 데이터가 5행부터 시작하고 모든 행이 정확히 42열이다', () => {
        const aoa = E.buildAoa(
            [{ key: 'c1', log: log() }, { key: 'c2', log: log({ id: 'c2' }) }],
            { c1: result(), c2: result() }
        )
        expect(aoa).toHaveLength(6)
        expect(aoa[4][colOf('*시료번호')]).toBe('101')
        for (const [i, row] of aoa.entries()) expect(row, `행 ${i}`).toHaveLength(COLS)
    })
})

describe('안내문·셀 서식', () => {
    it('31. A2 안내문이 실물과 완전히 같다 (32줄)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        expect(ws['A2'].v).toBe(real['A2'].v)
        expect(ws['A2'].v.split('\n')).toHaveLength(32)
    })

    it('32. 안내문에 개인정보 동의 규칙이 들어 있다', () => {
        const g = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]['A2'].v
        expect(g).toContain('흙토람 제공 동의(선택) 미동의시 : 신청자명, 휴대전화번호, 신청자주소 등 개인정보 등록 불가')
        expect(g).toContain("신청인 휴대전화번호는 '-' 없이 입력")
    })

    it('33. A2에 wrapText가 있다 (없으면 32줄이 뭉개진다)', () => {
        const ws = build([log()], { c1: result() }).Sheets[E.SHEET_NAME]
        expect(ws['A2'].s.alignment.wrapText).toBe(true)
    })

    // 위 33·6b는 메모리 객체를 본다. 테스트가 쓰는 xlsx는 write 시 .s를 버리므로
    // 실제 파일(styles.xml)까지 도달하는지는 런타임과 같은 xlsx-js-style로 확인한다.
    it('34. 스타일이 실제 xlsx 파일까지 도달한다', async () => {
        const XLSXStyle = await import('xlsx-js-style')
        const saved = window.XLSX
        window.XLSX = XLSXStyle.default || XLSXStyle
        let buf
        try {
            const wb = E.buildWorkbook([{ key: 'c1', log: log() }], { c1: result() })
            buf = window.XLSX.write(wb, { type: 'array', bookType: 'xlsx' })
        } finally {
            window.XLSX = saved
        }
        const zip = await (await import('jszip')).default.loadAsync(buf)
        const styles = await zip.file('xl/styles.xml').async('string')
        // xlsx-js-style은 wrapText="true"로 쓴다("1"이 아니다)
        expect(styles).toContain('wrapText="true"')
        for (const rgb of ['FFE6B9B8', 'FF92D050', 'FFBFBFBF', 'FFC0C0C0', 'FFD9D9D9', 'FF0000FF']) {
            expect(styles, rgb).toContain(rgb)
        }
    })

    it('35. 데이터 셀이 전부 텍스트다 (앞자리 0 보존 — 접수번호·휴대전화)', () => {
        const ws = build([log({ receptionNumber: '0101' })], { c1: result() }).Sheets[E.SHEET_NAME]
        for (const h of ['*시료번호', '신청인 휴대전화번호', '*면적(㎡)', '*함수율_성적', '*구리_성적',
            '*아연_성적', '*질소', '*인산', '*칼리', '흙토람 제공 동의(선택)']) {
            const cell = ws[XLSX.utils.encode_cell({ r: 4, c: colOf(h) })]
            expect(cell.t, `${h} 타입`).toBe('s')
            // t만 보면 buildRow가 이미 문자열을 내므로 강제 없이도 통과한다
            expect(cell.z, `${h} 서식`).toBe('@')
        }
        expect(ws[XLSX.utils.encode_cell({ r: 4, c: colOf('*시료번호') })].v).toBe('0101')
        expect(ws[XLSX.utils.encode_cell({ r: 4, c: colOf('신청인 휴대전화번호') })].v).toBe('01012345678')
    })
})
