import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'

// SLS-1-338: 가져오기에서 "1,200"→1, "500평"→500㎡, 「일반」 서식 날짜→"46023"이 되던 결함. 합성 자료만 쓴다.
let R, F, soil, importer

beforeAll(async () => {
    window.showToast = vi.fn()
    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') window.DOMPurify.addHook = () => {}
    await import('../../src/shared/sanitize.js')
    globalThis.escapeHTML = window.escapeHTML
    await import('../../src/soil/reception-number.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/soil/soil-result-importer.js')
    await import('../../src/shared/excel-import-manager.js')
    await import('../../src/shared/compost-fields.js')
    await import('../../src/compost/compost-script.js')
    globalThis.SampleUtils = { generateUUID: () => 'uuid' }
    R = window.SoilLogRecord
    importer = window.SoilResultImporter
    F = importer._fns
})

describe('면적 칸 해석', () => {
    it.each([
        ['1,200', '1200', 'm2'], ['1,234,567.5', '1234567.5', 'm2'], ['1200.5', '1200.5', 'm2'], [1200, '1200', 'm2'],
        ['500평', '500', 'pyeong'], ['1,500 평', '1500', 'pyeong'], ['５００', '500', 'm2'],
        ['500㎡', '500', 'm2'], ['500 m²', '500', 'm2'], ['500 M2', '500', 'm2'],
        ['500제곱미터', '500', 'm2'], ['500평방미터', '500', 'm2'],
    ])('%s → %s %s', (raw, area, unit) => {
        expect(R.parseImportArea(raw)).toEqual({ area, unit, bad: false })
    })

    it.each(['약 500', '1.5ha', '1,20', '100, 200', '100-200', '-5', '500평 정도', '미상'])('%s → 다른 값으로 바꾸지 않는다', (raw) => {
        expect(R.parseImportArea(raw)).toMatchObject({ area: '', bad: true })
    })

    it('빈 칸과 대장 엑셀의 「-」는 경고 대상이 아니다', () => {
        for (const raw of ['', '  ', '-', null, undefined]) expect(R.parseImportArea(raw).bad).toBe(false)
    })

    it.each([
        ['면적(평)', 'pyeong'], ['면적 평', 'pyeong'], ['농지면적평', 'pyeong'], ['평수', 'pyeong'], ['면적(단위: 평)', 'pyeong'], ['면적(평단위)', 'pyeong'],
        ['면적', 'm2'], ['면적(㎡)', 'm2'], ['면적(m²)', 'm2'], ['평방미터', 'm2'], ['면적(평방미터)', 'm2'], ['평균 면적', 'm2'], ['평창군 면적', 'm2'], [undefined, 'm2'],
        ['면적(ha)', null], ['면적(㏊)', null], ['면적(a)', null], ['면적(㎢)', null], ['면적(평/㎡)', null],
    ])('머리글 %s → %s', (header, unit) => {
        expect(R.areaUnitOfHeader(header)).toBe(unit)
    })

    it.each(['면적(10a)', '면적(정)', '면적(반)', '면적(천㎡)'])('%s 는 ㎡로 읽지 않는다', (header) => {
        expect(R.areaUnitOfHeader(header)).toBeNull()
    })

    it('셀 단위가 머리글보다 우선하고, 모르는 머리글 단위는 셀 단위가 없으면 읽지 않는다', () => {
        expect(R.parseImportArea('500', 'pyeong')).toMatchObject({ area: '500', unit: 'pyeong' })
        expect(R.parseImportArea('500㎡', 'pyeong')).toMatchObject({ area: '500', unit: 'm2' })
        expect(R.parseImportArea('1.5', null)).toMatchObject({ area: '', bad: true })
        expect(R.parseImportArea('500평', null)).toMatchObject({ area: '500', unit: 'pyeong', bad: false })
    })
})

describe('토양 가져오기', () => {
    beforeEach(() => {
        soil = Object.create(window.SoilSampleManager.prototype)
        Object.assign(soil, { sampleLogs: [], selectedYear: '2026', log: () => {}, filterAndRenderLogs: () => {},
            beginLogChange: () => ({}), commitLogChange: () => true, firebaseSaveRecords: () => {} })
        window.soilManager = soil
        localStorage.clear()
    })
    const add = (over) => soil.addImportedRecord({ receptionNumber: '5', name: '가명', lotAddress: '내성리 1', cropsDisplay: '고추', ...over })

    it('쉼표·평을 살리고 log.area는 ㎡다', () => {
        expect(add({ area: '1,200' })).toMatchObject({ area: '1200', parcels: [{ crops: [{ area: '1200', unit: 'm2' }] }] })
        expect(add({ area: '500평' })).toMatchObject({ area: '1653', parcels: [{ crops: [{ area: '500', unit: 'pyeong' }] }] })
        expect(add({ area: '500', areaUnit: 'pyeong' }).area).toBe('1653')
    })

    it('작물명 없는 행과 하위필지도 같은 규칙을 쓴다', () => {
        expect(add({ cropsDisplay: '', area: '1,000평' }).area).toBe('3306')
        const rec = add({ area: '10', subLots: [{ lotAddress: '내성리 2', cropsDisplay: '콩', area: '1,500', areaUnit: 'pyeong' }] })
        expect(rec.parcels[0].subLots[0].crops[0]).toMatchObject({ area: '1500', unit: 'pyeong' })
    })

    it('읽지 못한 면적은 0이 아니라 빈 값이다', () => {
        const rec = add({ area: '약 500' })
        expect(rec.area).toBe('')
        expect(rec.parcels[0].crops[0].area).toBe('')
        expect(add({ cropsDisplay: '', area: '약 500' }).area).toBe('')
    })

    it('「일반」 서식 날짜(엑셀 일련번호)를 날짜로 바꾼다', () => {
        const dateOf = (v) => F.buildRecord([v], { date: 0 }, '자체').date
        expect(dateOf(46023)).toBe('2026-01-01')
        expect(dateOf('46023.75')).toBe('2026-01-01')
        expect(dateOf('2026-01-15')).toBe('2026-01-15')
        expect(dateOf('20260115')).toBe('20260115')
        expect(dateOf('12345')).toBe('12345')
    })

    const paste = (text) => {
        document.body.innerHTML = ''
        importer._els = {}
        importer._built = false
        importer.open()
        importer._switchMode('paste')
        importer._els.textarea.value = text
        importer._els.textarea.dispatchEvent(new window.Event('input'))
        importer._autoMap(true)
        return document.body
    }

    it('머리글 「면적(평)」을 미리보기와 저장까지 평으로 읽는다', () => {
        const body = paste('접수번호\t성명\t지번주소\t작물\t면적(평)\n1\t가명\t내성리 1\t고추\t1,500\n1-1\t가명\t내성리 2\t콩\t300')
        const cells = [...body.querySelectorAll('.sri-pv-table tbody tr')].map(tr => tr.children[8].textContent)
        expect(cells).toEqual(['1,500 평', '300 평'])
        importer._state.autoNumber = false
        importer._recompute()
        importer._commit()
        expect(soil.sampleLogs[0].parcels[0].crops[0]).toMatchObject({ area: '1500', unit: 'pyeong' })
        expect(soil.sampleLogs[0].parcels[0].subLots[0].crops[0]).toMatchObject({ area: '300', unit: 'pyeong' })
    })

    it('읽지 못한 면적을 원문과 함께 미리보기에서 경고한다', () => {
        const body = paste('성명\t지번주소\t작물\t면적\n가명\t내성리 1\t고추\t약 500\n가명\t내성리 2\t콩\t300')
        const cell = body.querySelector('.sri-pv-table tbody tr').children[8]
        expect(cell.textContent).toContain('약 500')
        expect(cell.className).toContain('is-addr-fail')
        expect(importer._els.summary.textContent).toContain('면적 확인 1')
        expect(importer._els.footerNote.textContent).toContain('면적을 읽지 못한 1건')
    })
})

describe('퇴비 가져오기', () => {
    const run = (headers, data) => {
        document.body.innerHTML = '<input id="importDate" value="2026-02-02"><input id="importName"><input id="importPhone">' +
            '<input id="importAddress"><input id="importMethod"><input id="importPurpose">'
        const Real = window.ExcelImportManager
        let mgr
        globalThis.ExcelImportManager = class extends Real { init() { mgr = this } }
        const m = Object.create(window.CompostSampleManager.prototype)
        Object.assign(m, { sampleLogs: [], initCompostAnalysisModal: () => {} })
        try { m.setupExcelImport() } finally { globalThis.ExcelImportManager = Real }
        for (const k of ['previewSummary', 'previewHead', 'previewBody', 'warnings']) mgr._els[k] = document.createElement('div')
        mgr._excelHeaders = headers
        mgr._excelData = data
        mgr._autoMap()
        mgr._buildPreview()
        return mgr
    }

    it('평·쉼표·머리글 단위를 살린다', () => {
        const one = (h, v) => run(['농장명', h], [['가명농장', v]])._parsedLogs[0]
        expect(one('면적', '500평')).toMatchObject({ farmArea: '500', farmAreaUnit: 'pyeong' })
        expect(one('면적(평)', '1,200')).toMatchObject({ farmArea: '1200', farmAreaUnit: 'pyeong' })
        expect(one('면적(㎡)', '1,200')).toMatchObject({ farmArea: '1200', farmAreaUnit: 'm2' })
        expect(one('농장면적', '500 m²')).toMatchObject({ farmArea: '500', farmAreaUnit: 'm2' })
        expect(one('면적', '')).toMatchObject({ farmArea: 0, farmAreaUnit: 'm2' })
    })

    it('읽지 못한 면적은 행을 빼지 않고 비워 두며 원문으로 경고한다', () => {
        const mgr = run(['농장명', '면적'], [['가명농장', '약 500']])
        expect(mgr._parsedLogs).toHaveLength(1)
        expect(mgr._parsedLogs[0].farmArea).toBe('')
        expect(mgr._els.warnings.textContent).toContain('약 500')
        expect(run(['농장명', '면적(ha)'], [['가명농장', '1.5']])._els.warnings.textContent).toContain('1.5')
    })

    it('면적을 손으로 매핑할 수 있고 미리보기에 단위와 함께 보인다', () => {
        const mgr = run(['농장명', '면적'], [['가명농장', '1,500평']])
        expect(mgr.config.appFields.map(f => f.key)).toContain('farmArea')
        expect(mgr._els.previewBody.textContent).toContain('1,500 평')
    })

    it('숫자 날짜가 문자열로 와도 날짜로 바꾼다', () => {
        const mgr = run(['농장명', '접수일자', '생산일', '채취일'], [['가명농장', 46023, '46024.5', '2026.1.5']])
        expect(mgr._parsedLogs[0]).toMatchObject({ date: '2026-01-01', productionDate: '2026-01-02', samplingDate: '2026-1-5' })
        expect(window.ExcelImportManager.parseExcelDate('12345')).toBe('12345')
        expect(window.ExcelImportManager.parseExcelDate('20260115')).toBe('20260115')
    })

    it('소수 면적이 수정 화면에서 10배가 되지 않는다', () => {
        const f = window.CompostSampleManager.prototype.formatNumberWithCommas
        expect(f('1200.5')).toBe('1,200.5')
        expect(f(1200)).toBe('1,200')
        expect(f('1,200.')).toBe('1,200.')
        expect(f('')).toBe('')
        expect(f('abc')).toBe('')
    })
})
