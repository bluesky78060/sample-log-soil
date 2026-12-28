import { describe, it, expect, beforeAll } from 'vitest'
import * as XLSX from 'xlsx'

// SLS-1-324: 퇴비 + 액비 한 번에 접수 — 번호·중복·레코드 조립, 그리고 흙토람 퇴비 엑셀에서 2행이 각자 번호·시료종류로 나오는지.

let CP, E

beforeAll(async () => {
    global.XLSX = XLSX
    window.XLSX = XLSX
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/address-parser.js')
    await import('../../src/shared/lot-address-parser.js')
    await import('../../src/shared/compost-fields.js')
    await import('../../src/shared/compost-pair.js')
    await import('../../src/compost-analysis/compost-heuktoram-export.js')
    CP = window.CompostPair
    E = window.CompostHeuktoramExport
})

// 폼이 만드는 퇴비 레코드와 같은 모양 (compost-script.js submitForm 신규 분기)
const base = (over = {}) => ({
    id: 'c-1', date: '2026-12-28', name: '홍길동', phoneNumber: '010-1234-5678',
    address: '(36100) 경상북도 봉화군 봉화읍 내성로 1', addressPostcode: '36100',
    addressRoad: '경상북도 봉화군 봉화읍 내성로 1', addressDetail: '101호',
    applicantType: '개인', birthDate: '19800101', corpNumber: '',
    receptionMethod: '우편', receptionNumber: '12',
    farmName: '가나농장', farmAddress: '경상북도 봉화군 봉화읍 문단리 699-2',
    farmArea: '2000', farmAreaUnit: 'm2',
    sampleType: '가축분퇴비', animalType: '돼지',
    productionDate: '2026-12-01', samplingDate: '2026-12-10',
    businessNumber: '111-11-11111', isFarm: '해당', fertilizerLawApplies: '미해당',
    sampleCount: '1', rawMaterials: '돈분 70%, 톱밥 30%', purpose: '비료사용', note: '퇴비 비고',
    heuktoramOptionalConsent: 'Y', isComplete: false,
    createdAt: '2026-12-28T00:00:00.000Z', updatedAt: '2026-12-28T00:00:00.000Z',
    ...over,
})

const liquidSame = (b) => Object.fromEntries(CP.LIQUID_FIELDS.map(k => [k, b[k]]))

describe('번호', () => {
    it('퇴비 N → 액비 N+1, 앞자리 0은 자릿수를 맞춘다', () => {
        expect(CP.pairNumbers('12')).toEqual({ first: '12', second: '13' })
        expect(CP.pairNumbers(' 99 ')).toEqual({ first: '99', second: '100' })
        expect(CP.pairNumbers('012')).toEqual({ first: '012', second: '013' })
    })
    it('숫자가 아닌 번호는 한 쌍으로 잇지 않는다', () => {
        for (const bad of ['', '  ', '12-1', 'F12', '1.5', undefined, null]) {
            expect(CP.pairNumbers(bad), String(bad)).toBeNull()
        }
    })
    it('이미 쓰인 번호만 골라낸다 — 숫자는 값으로 비교한다', () => {
        const logs = [{ receptionNumber: '12' }, { receptionNumber: '014' }, { receptionNumber: 'A-1' }, {}]
        expect(CP.findNumberConflicts([{ receptionNumber: 6 }], ['5', '6'])).toEqual(['6'])   // 숫자형으로 저장된 기록
        expect(CP.findNumberConflicts(logs, ['12', '13'])).toEqual(['12'])
        expect(CP.findNumberConflicts(logs, ['13', '14'])).toEqual(['14'])
        expect(CP.findNumberConflicts(logs, ['015', '016'])).toEqual([])
        expect(CP.findNumberConflicts(logs, ['012', '013'])).toEqual(['012'])
        expect(CP.findNumberConflicts([], ['1', '2'])).toEqual([])
    })
})

describe('buildPair', () => {
    it('같은 농가 값은 그대로, 번호·시료종류·id는 건마다 다르다', () => {
        const b = base()
        const { compost, liquid } = CP.buildPair({ base: b, liquidValues: liquidSame(b), liquidId: 'l-1', pairId: 'p-1' })
        expect(compost.receptionNumber).toBe('12')
        expect(liquid.receptionNumber).toBe('13')
        expect(compost.sampleType).toBe('가축분퇴비')
        expect(liquid.sampleType).toBe('가축분뇨발효액')
        expect(compost.id).toBe('c-1')
        expect(liquid.id).toBe('l-1')
        expect(compost.pairId).toBe('p-1')
        expect(liquid.pairId).toBe('p-1')
        // 농가·연락처·주소·면적·축종·통보방법·접수일자·흙토람 동의·농가여부 등 — 화면에서 따로 받지 않는 값은 전부 공유
        const shared = ['date', 'name', 'phoneNumber', 'address', 'addressPostcode', 'addressRoad', 'addressDetail',
            'applicantType', 'birthDate', 'corpNumber', 'receptionMethod', 'farmName', 'farmAddress', 'farmArea',
            'farmAreaUnit', 'animalType', 'businessNumber', 'isFarm', 'fertilizerLawApplies',
            'heuktoramOptionalConsent', 'isComplete', 'createdAt', 'updatedAt']
        for (const k of shared) expect(liquid[k], k).toEqual(compost[k])
    })

    it('액비 칸은 화면에 보이던 값을 쓴다 — 퇴비와 달라도 퇴비 레코드는 그대로', () => {
        const b = base()
        const liquidValues = { ...liquidSame(b), sampleCount: '3', samplingDate: '2026-12-11', productionDate: '2026-11-20',
            rawMaterials: '돈분뇨 100%', purpose: '액비살포', note: '액비 비고' }
        const { compost, liquid } = CP.buildPair({ base: b, liquidValues, liquidId: 'l-1', pairId: 'p-1' })
        expect(liquid).toMatchObject(liquidValues)
        expect(compost).toMatchObject({ sampleCount: '1', samplingDate: '2026-12-10', productionDate: '2026-12-01',
            rawMaterials: '돈분 70%, 톱밥 30%', purpose: '비료사용', note: '퇴비 비고' })
    })

    it('비운 칸은 비운 채로 쓴다(시료수만 1로 채운다)', () => {
        const b = base()
        const { liquid } = CP.buildPair({ base: b, liquidValues: { ...liquidSame(b), note: '', rawMaterials: '', sampleCount: '' }, liquidId: 'l', pairId: 'p' })
        expect(liquid.note).toBe('')
        expect(liquid.rawMaterials).toBe('')
        expect(liquid.sampleCount).toBe('1')
    })

    it('숫자 번호가 아니면 만들지 않는다', () => {
        const b = base({ receptionNumber: '12-1' })
        expect(CP.buildPair({ base: b, liquidValues: liquidSame(b), liquidId: 'l', pairId: 'p' })).toBeNull()
    })

    it('입력 레코드를 바꾸지 않는다', () => {
        const b = base()
        const snapshot = JSON.parse(JSON.stringify(b))
        CP.buildPair({ base: b, liquidValues: { ...liquidSame(b), note: 'x' }, liquidId: 'l', pairId: 'p' })
        expect(b).toEqual(snapshot)
    })
})

describe('액비 허용 축종 안내', () => {
    it('돼지·소·기타는 안내가 없고, 닭·오리 등만 흙토람 액비처방용 제한을 알린다', () => {
        for (const ok of ['돼지', '소', '기타', '산양(직접입력)', '']) expect(CP.liquidAnimalNotice(ok), ok).toBe('')
        expect(CP.liquidAnimalNotice('닭·오리 등')).toContain('액비처방용')
    })
    it('양식 규칙의 근거 문구가 내보내기 안내문(A2)에 실제로 있다', () => {
        // 규칙의 출처가 바뀌면(양식 개정) 이 테스트가 먼저 깨져 안내문을 다시 보게 한다
        const wb = E.buildWorkbook([], {})
        expect(wb.Sheets[E.SHEET_NAME].A2.v).toContain('액비처방용인 경우는 가축분뇨발효액, 축종은 돼지, 소·젖소, 기타만 입력 가능')
    })
    it('앱은 용도구분을 검사결과통보용으로 고정해 내보낸다 — 그래서 접수를 막지 않고 알리기만 한다', () => {
        const b = base({ animalType: '닭·오리 등' })
        const { liquid } = CP.buildPair({ base: b, liquidValues: liquidSame(b), liquidId: 'l', pairId: 'p' })
        expect(E.buildRow(liquid, {})[0]).toBe('검사결과통보용')
    })
})

describe('흙토람 퇴비 엑셀 — 2건이 2행으로', () => {
    it('각자 시료번호(K)·시료종류(AA)·채취일·생산일·용도·비고로 나온다', () => {
        const b = base()
        const { compost, liquid } = CP.buildPair({
            base: b,
            liquidValues: { ...liquidSame(b), samplingDate: '2026-12-11', productionDate: '2026-11-20', purpose: '액비살포', note: '액비 비고' },
            liquidId: 'l-1', pairId: 'p-1',
        })
        const wb = E.buildWorkbook(
            [compost, liquid].map(l => ({ key: l.id, log: l })), {})
        const sheet = wb.Sheets[E.SHEET_NAME]
        const cell = (r, col) => String(sheet[XLSX.utils.encode_cell({ r, c: XLSX.utils.decode_col(col) })]?.v ?? '')

        // 데이터는 5행부터(0-based 4)
        expect(cell(4, 'K')).toBe('12')
        expect(cell(5, 'K')).toBe('13')
        expect(cell(4, 'AA')).toBe('가축분퇴비')
        expect(cell(5, 'AA')).toBe('가축분뇨발효액')
        expect(cell(4, 'W')).toBe('2026-12-10')
        expect(cell(5, 'W')).toBe('2026-12-11')
        expect(cell(4, 'X')).toBe('2026-12-01')
        expect(cell(5, 'X')).toBe('2026-11-20')
        expect(cell(4, 'AD')).toBe('비료사용')
        expect(cell(5, 'AD')).toBe('액비살포')
        expect(cell(4, 'V')).toBe('퇴비 비고')
        expect(cell(5, 'V')).toBe('액비 비고')
        // 농가 공통값은 두 행 모두
        for (const r of [4, 5]) {
            expect(cell(r, 'L'), `L${r + 1}`).toBe('홍길동')
            expect(cell(r, 'N'), `N${r + 1}`).toBe('111-11-11111')
            expect(cell(r, 'AB'), `AB${r + 1}`).toBe('돼지')
            expect(cell(r, 'AO'), `AO${r + 1}`).toBe('Y')
        }
        // 이 밖의 행은 없다
        expect(cell(6, 'K')).toBe('')
    })
})
