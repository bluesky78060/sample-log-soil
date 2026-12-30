import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-309: 퇴비 접수 폼의 흙토람 선택 동의 라디오 + 검정결과 페이지 흙토람 내보내기 행 필터.
// 실제 <form>과 라디오를 둔다 — FormData와 form.reset()이 진짜로 돌아야 회귀를 잡는다.
// 내보내기 열(AU·AV~AX 상당)은 퇴비 새 양식을 받은 뒤 후속이라 여기서 보지 않는다.

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/compost-fields.js')
    await import('../../src/compost/compost-script.js')
    await import('../../src/compost-analysis/compost-analysis-script.js')
})

function formHtml() {
    return `
        <form id="compostForm">
            <input id="receptionNumber" name="receptionNumber" value="101" />
            <input type="date" id="date" name="date" value="2026-07-01" />
            <select id="applicantType" name="applicantType"><option value="개인" selected>개인</option><option value="법인">법인</option></select>
            <div id="birthDateField"><input id="birthDate" name="birthDate" /></div>
            <div id="corpNumberField" class="hidden"><input id="corpNumber" name="corpNumber" /></div>
            <input id="farmName" name="farmName" value="가나농장" />
            <input id="name" name="name" value="홍길동" />
            <input id="phoneNumber" name="phoneNumber" value="010-1234-5678" />
            <input id="addressPostcode" name="addressPostcode" />
            <input id="addressRoad" name="addressRoad" />
            <input id="addressDetail" name="addressDetail" />
            <input id="address" name="address" />
            <input type="radio" id="heuktoramConsentY" name="heuktoramOptionalConsent" value="Y">
            <input type="radio" id="heuktoramConsentN" name="heuktoramOptionalConsent" value="N" checked>
            <input id="farmAddressFull" name="farmAddressFull" />
            <input id="farmArea" name="farmArea" value="2000" />
            <input id="farmAreaUnit" name="farmAreaUnit" value="m2" />
            <input type="radio" name="sampleType" value="가축분퇴비" checked>
            <input type="radio" name="sampleType" value="가축분뇨발효액">
            <input type="radio" name="animalType" value="돼지" checked>
            <input type="radio" name="animalType" value="기타">
            <input id="animalTypeOther" />
            <input id="productionDate" name="productionDate" />
            <input id="samplingDate" name="samplingDate" />
            <input id="businessNumber" name="businessNumber" />
            <select id="isFarm" name="isFarm"><option value=""></option><option value="해당">해당</option></select>
            <select id="fertilizerLawApplies" name="fertilizerLawApplies"><option value=""></option><option value="미해당">미해당</option></select>
            <input id="sampleCount" name="sampleCount" value="1" />
            <input id="rawMaterials" name="rawMaterials" />
            <input id="purpose" name="purpose" />
            <input id="receptionMethod" name="receptionMethod" />
            <input id="note" name="note" />
        </form>
        <select id="yearSelect"><option value="2026">2026</option></select>
    `
}

function createManager(logs = []) {
    document.body.innerHTML = formHtml()
    const m = new window.CompostSampleManager()
    m.selectedYear = '2026'
    m.sampleLogs = logs
    m.log = () => {}
    m.showToast = vi.fn()
    m.saveLogs = vi.fn(function () { this._lastWriteFailure = null })   // 저장 성공 (commitLogChange 계약)
    m.filterAndRenderLogs = vi.fn()
    m.switchView = vi.fn()
    m.showRegistrationResult = vi.fn()
    m.generateNextReceptionNumber = () => '102'
    m.form = document.getElementById('compostForm')
    m.receptionNumberInput = document.getElementById('receptionNumber')
    m.dateInput = document.getElementById('date')
    m.applicantTypeSelect = document.getElementById('applicantType')
    m.birthDateField = document.getElementById('birthDateField')
    m.corpNumberField = document.getElementById('corpNumberField')
    m.birthDateInput = document.getElementById('birthDate')
    m.corpNumberInput = document.getElementById('corpNumber')
    m.animalTypeRadios = document.querySelectorAll('input[name="animalType"]')
    m.animalTypeOtherInput = document.getElementById('animalTypeOther')
    m.receptionMethodBtns = []
    m.receptionMethodInput = document.getElementById('receptionMethod')
    m.farmAreaUnitInput = document.getElementById('farmAreaUnit')
    return m
}

const radioY = () => document.getElementById('heuktoramConsentY')
const radioN = () => document.getElementById('heuktoramConsentN')

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

describe('퇴비 접수 폼 흙토람 선택 동의 (SLS-1-309)', () => {
    it('기본은 미동의이고, 신규 저장은 미동의를 N으로 명시한다', () => {
        const m = createManager()
        expect(radioN().checked).toBe(true)
        m.submitForm()
        expect(m.sampleLogs).toHaveLength(1)
        expect(m.sampleLogs[0]).toHaveProperty('heuktoramOptionalConsent', 'N')
    })

    it('동의로 신규 저장하면 Y, 저장 뒤 폼은 미동의로 돌아온다', () => {
        const m = createManager()
        radioY().checked = true
        m.submitForm()
        expect(m.sampleLogs[0].heuktoramOptionalConsent).toBe('Y')
        expect(radioN().checked).toBe(true)
        expect(radioY().checked).toBe(false)
    })

    it('저장 → 수정 복원 → 미동의로 재저장 왕복: Y가 복원되고 N이 명시적으로 덮인다', () => {
        const m = createManager()
        radioY().checked = true
        m.submitForm()
        const id = m.sampleLogs[0].id

        m.editSample(id)
        expect(radioY().checked).toBe(true)

        radioN().checked = true
        m.submitForm()
        expect(m.sampleLogs).toHaveLength(1)
        expect(m.sampleLogs[0].heuktoramOptionalConsent).toBe('N')

        // 다시 열면 미동의
        m.editSample(id)
        expect(radioN().checked).toBe(true)
    })

    it.each([
        [undefined, false], ['N', false], ['y', false], ['yes', false], [true, false], ['Y ', false], ['Y', true]
    ])('복원: 저장값 %j → 동의 라디오 %s (정확히 Y만 동의)', (value, expectY) => {
        const log = { id: 'c1', receptionNumber: '101', sampleType: '가축분퇴비', animalType: '돼지' }
        if (value !== undefined) log.heuktoramOptionalConsent = value
        const m = createManager([log])
        radioY().checked = true // 이전 상태가 남아 있어도 저장값으로 덮어야 한다
        m.editSample('c1')
        expect(radioY().checked).toBe(expectY)
        expect(radioN().checked).toBe(!expectY)
    })

    it('수정 중 초기화(resetForm)하면 미동의로 돌아온다', () => {
        const m = createManager([{ id: 'c1', receptionNumber: '101', heuktoramOptionalConsent: 'Y' }])
        m.editSample('c1')
        expect(radioY().checked).toBe(true)
        m.resetForm()
        expect(radioN().checked).toBe(true)
        expect(m.editingId).toBe(null)
    })

    it('form 참조가 없어 form.reset()이 건너뛰어져도 초기화는 미동의로 돌린다', () => {
        // Base resetForm은 `if (this.form) this.form.reset()` — 그 경우 훅의 명시 초기화만 남는다
        const m = createManager([{ id: 'c1', receptionNumber: '101', heuktoramOptionalConsent: 'Y' }])
        m.editSample('c1')
        m.form = null
        m.resetForm()
        expect(radioN().checked).toBe(true)
    })

    it('라디오가 하나도 선택되지 않은 채 저장돼도 N을 명시한다 (null을 쓰지 않는다)', () => {
        const m = createManager()
        radioN().checked = false
        radioY().checked = false
        m.submitForm()
        expect(m.sampleLogs[0].heuktoramOptionalConsent).toBe('N')
    })

    it('수정 저장은 다른 필드와 함께 동의 필드도 쓴다 (Base 공통 수집 함수에 의존하지 않는다)', () => {
        const m = createManager([{ id: 'c1', receptionNumber: '101', heuktoramOptionalConsent: 'Y' }])
        m.editSample('c1')
        radioN().checked = true
        m.submitForm()
        expect(m.sampleLogs[0].heuktoramOptionalConsent).toBe('N')
        // Base 공통 수집 함수에는 동의가 없다 — 토양과 공유하므로 넣지 않는다
        expect(m.collectCommonFormData(new FormData(m.form))).not.toHaveProperty('heuktoramOptionalConsent')
    })
})

describe('가져오기 경로의 동의 값 (SLS-1-309)', () => {
    it('엑셀 가져오기 레코드는 N이다', () => {
        let cfg
        globalThis.ExcelImportManager = class { constructor(c) { cfg = c } init() {} }
        globalThis.SampleUtils = { generateUUID: () => 'u' }
        try {
            const m = createManager()
            m.parseFormattedNumber = (v) => Number(String(v).replace(/,/g, '')) || 0
            m.setupExcelImport()
            const vals = { farmName: '가나농장', name: '홍길동', phoneNumber: '01012345678' }
            const rec = cfg.buildRecord((k) => vals[k] || '', () => '', { date: '2026-07-01', now: 'n' }, 0, () => '')
            expect(rec.heuktoramOptionalConsent).toBe('N')
        } finally {
            delete globalThis.ExcelImportManager
            delete globalThis.SampleUtils
        }
    })

    it('JSON 불러오기: Y는 남기고 그 밖(누락·N·y·true)은 N으로 명시한다', () => {
        const captured = []
        globalThis.SampleUtils = {
            setupJSONSaveHandler: () => {},
            setupJSONLoadHandler: (o) => captured.push(o),
            setupElectronLoadHandler: (o) => captured.push(o),
        }
        try {
            const m = createManager()
            m.setupJSONHandlers()
            expect(captured).toHaveLength(2) // 웹 불러오기·Electron 불러오기 둘 다 같은 setData
            for (const opts of captured) {
                opts.setData([
                    { id: 'a', heuktoramOptionalConsent: 'Y' },
                    { id: 'b' },
                    { id: 'c', heuktoramOptionalConsent: 'N' },
                    { id: 'd', heuktoramOptionalConsent: 'y' },
                    { id: 'e', heuktoramOptionalConsent: true },
                ])
                expect(m.sampleLogs.map(l => l.heuktoramOptionalConsent)).toEqual(['Y', 'N', 'N', 'N', 'N'])
            }
        } finally {
            delete globalThis.SampleUtils
        }
    })
})

describe('검정결과 페이지 흙토람 내보내기 행 필터 (SLS-1-309)', () => {
    let exportFile, page

    function setupPage(n) {
        const rows = Array.from({ length: n }, (_, i) => ({
            key: `k${i}`, isSubLot: false,
            log: { id: `k${i}`, receptionNumber: String(101 + i), sampleType: '가축분액비', farmArea: '1' },
        }))
        page = new window.CompostAnalysisPage()
        page.rows = rows
        page.results = {}
        page.year = '2026'
        return rows
    }
    // 선택은 페이지 상태(selectedKeys)가 진실원이다 — 체크박스 DOM은 render가 여기서 다시 그린다
    const check = (...keys) => keys.forEach(k => page.selectedKeys.add(k))
    const exportedKeys = () => exportFile.mock.calls[0][0].map(r => r.key)

    beforeEach(() => {
        exportFile = vi.fn(async () => {})
        window.CompostHeuktoramExport = { RECOMMENDED_MAX: 300, exportFile }
        window.showToast = vi.fn()
    })

    it('체크가 없으면 전체를 내보낸다', async () => {
        setupPage(3)
        await page.exportToHeuktoram()
        expect(exportedKeys()).toEqual(['k0', 'k1', 'k2'])
        expect(window.showToast).toHaveBeenCalledWith('3건을 내보냈습니다.', 'success')
    })

    it('체크한 행만 내보낸다 (화면 순서 유지)', async () => {
        setupPage(5)
        check('k3', 'k1')
        await page.exportToHeuktoram()
        expect(exportedKeys()).toEqual(['k1', 'k3'])
        expect(window.showToast).toHaveBeenCalledWith('2건을 내보냈습니다.', 'success')
    })

    it('300건 이하는 확인 창을 띄우지 않는다', async () => {
        setupPage(300)
        const confirmSpy = vi.spyOn(window, 'confirm')
        await page.exportToHeuktoram()
        expect(confirmSpy).not.toHaveBeenCalled()
        expect(exportFile).toHaveBeenCalledTimes(1)
    })

    it('300건 초과에서 취소하면 내보내지 않는다', async () => {
        setupPage(301)
        const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
        await page.exportToHeuktoram()
        expect(confirmSpy).toHaveBeenCalledWith(expect.stringContaining('301건을 내보냅니다'))
        expect(exportFile).not.toHaveBeenCalled()
    })

    it('300건 초과에서 확인하면 내보낸다', async () => {
        setupPage(301)
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        await page.exportToHeuktoram()
        expect(exportFile).toHaveBeenCalledTimes(1)
        expect(exportFile.mock.calls[0][0]).toHaveLength(301)
    })

    it('체크로 300건 이하가 되면 확인 창 없이 체크 행만 내보낸다', async () => {
        setupPage(301)
        check('k0', 'k2')
        const confirmSpy = vi.spyOn(window, 'confirm')
        await page.exportToHeuktoram()
        expect(confirmSpy).not.toHaveBeenCalled()
        expect(exportedKeys()).toEqual(['k0', 'k2'])
    })

    it('사라진 행의 선택 키는 내보내기 대상이 아니다 (연도 변경·삭제 뒤 남은 키)', async () => {
        setupPage(3)
        check('k1', 'gone')
        await page.exportToHeuktoram()
        expect(exportedKeys()).toEqual(['k1'])
    })

    const NON_MOBILE_MSG = '휴대전화(010 11자리)가 아니어서 휴대전화 칸을 비운 시료번호: 101, 103'

    it('휴대전화 칸을 비운 시료번호를 성공 토스트 뒤에 경고로 알린다 (토양과 같은 문구)', async () => {
        setupPage(3)
        exportFile.mockResolvedValue({ nonMobile: ['101', '103'] })
        await page.exportToHeuktoram()
        expect(window.showToast.mock.calls.slice(-2)).toEqual([
            ['3건을 내보냈습니다.', 'success'],
            [NON_MOBILE_MSG, 'warning'],
        ])
    })

    it.each([[{ nonMobile: [] }], [undefined], [{}]])('비운 번호가 없으면(%j) 경고하지 않는다', async (ret) => {
        setupPage(2)
        exportFile.mockResolvedValue(ret)
        await page.exportToHeuktoram()
        expect(window.showToast.mock.calls.at(-1)).toEqual(['2건을 내보냈습니다.', 'success'])
        expect(window.showToast.mock.calls.some(([, type]) => type === 'error')).toBe(false)
    })
})
