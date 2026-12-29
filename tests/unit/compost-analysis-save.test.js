import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-331: 퇴·액비 함수율·부숙도가 격자·분석창·목록 세 입력 경로 사이에서 지워지거나 옛 값으로 되돌아가던 결함의 회귀 가드.

beforeAll(async () => {
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/compost-fields.js')
    await import('../../src/shared/compost-results-store.js')
    await import('../../src/compost/compost-script.js')
    await import('../../src/compost-analysis/compost-analysis-script.js')
})

const LOGS = 'compostSampleLogs_2026'
const RESULTS = 'compostTestResults_2026'
const read = (k) => JSON.parse(localStorage.getItem(k))
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v))
const rec = (id, over = {}) => ({ id, receptionNumber: id.slice(1), sampleType: '가축분퇴비', animalType: '돼지', farmArea: '2000', ...over })

/** pred(key)가 참인 키의 쓰기만 실패시킨다 */
function failWrites(pred) {
    const orig = localStorage.setItem
    return vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
        if (pred(k)) { const e = new Error('quota'); e.name = 'QuotaExceededError'; throw e }
        orig(k, v)
    })
}

beforeEach(() => { localStorage.clear(); window.showToast = vi.fn() })
afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = '' })

describe('검정결과 격자', () => {
    let page
    const listeners = []

    function open(logs, results = {}) {
        write(LOGS, logs)
        write(RESULTS, results)
        localStorage.setItem('compostAnalysis_year', '2026')
        document.body.innerHTML = '<input id="outside"><table><tbody id="caTableBody"></tbody></table>'
        for (const target of [window, document]) {
            const add = target.addEventListener
            vi.spyOn(target, 'addEventListener').mockImplementation(function (type, fn, opt) {
                listeners.push([target, type, fn])
                return add.call(target, type, fn, opt)
            })
        }
        page = new window.CompostAnalysisPage()
        page.init()
        return page
    }
    const cell = (id, field) => {
        const td = document.querySelector(`tr[data-log-id="${id}"] td[data-field="${field}"]`)
        td.tabIndex = 0   // jsdom은 contenteditable을 포커스 대상으로 보지 않는다
        return td
    }
    const blur = (el) => el.dispatchEvent(new FocusEvent('blur'))

    afterEach(() => { listeners.splice(0).forEach(([t, type, fn]) => t.removeEventListener(type, fn)) })

    it('빈 칸을 지나가기만 하면 아무것도 쓰지 않는다', () => {
        open([rec('c1', { moisture: '55' })], { c1: { testDate: '2026-07-01' } })
        const before = [localStorage.getItem(LOGS), localStorage.getItem(RESULTS)]
        blur(cell('c1', 'moisture'))
        blur(cell('c1', 'copper'))
        expect([localStorage.getItem(LOGS), localStorage.getItem(RESULTS)]).toEqual(before)
    })

    it('결과에 없는 함수율·부숙도는 대장 값을 보여 주고, 결과에 있으면 빈 값도 결과를 따른다', () => {
        open([rec('c1', { moisture: '55', maturity: '부숙중기' }), rec('c2', { moisture: '60' })], { c2: { moisture: '' } })
        expect(cell('c1', 'moisture').textContent).toBe('55')
        expect(cell('c1', 'maturity').querySelector('select').value).toBe('부숙중기')
        expect(page.results.c1).toEqual({ moisture: '55', maturity: '부숙중기' })
        expect(cell('c2', 'moisture').textContent).toBe('')
        expect(read(RESULTS)).toEqual({ c2: { moisture: '' } })   // 메모리로만 채운다
    })

    it('대장 값을 보여 준 칸을 비우면 삭제가 두 곳에 저장된다', () => {
        open([rec('c1', { moisture: '55' })])
        const td = cell('c1', 'moisture')
        td.textContent = ''
        blur(td)
        expect(read(RESULTS).c1.moisture).toBe('')
        expect(read(LOGS)[0].moisture).toBe('')
    })

    it('저장은 고친 칸만 바꾼다 — 다른 창이 쓴 같은 행의 다른 칸과 다른 행을 되돌리지 않는다', () => {
        open([rec('c1', { moisture: '40' }), rec('c2', { moisture: '41' })], { c1: { moisture: '40', copper: '1' }, c2: { moisture: '41' } })
        write(RESULTS, { c1: { moisture: '50', copper: '1', judgment: 'pass' }, c2: { moisture: '51' } })
        write(LOGS, [rec('c1', { moisture: '50' }), rec('c2', { moisture: '51' })])
        page.handleCellEdit('c1', 'copper', '210')
        expect(read(RESULTS)).toEqual({ c1: { moisture: '50', copper: '210', judgment: 'pass' }, c2: { moisture: '51' } })
        expect(read(LOGS).map(l => l.moisture)).toEqual(['50', '51'])
    })

    it('붙여넣기·일괄 일자·가져오기도 고친 칸만 바꾼다', () => {
        window.HeuktoramResultImporter = class { constructor(cfg) { this.cfg = cfg } init() {} }
        try { open([rec('c1'), rec('c2')]) } finally { delete window.HeuktoramResultImporter }
        write(RESULTS, { c1: { finalOpinion: '다른창' }, c2: { zinc: '9' } })
        cell('c1', 'moisture').focus()
        page.handlePaste({ clipboardData: { getData: () => '62.1' }, preventDefault() {} })
        page.selectedKeys.add('c2')
        page.applyBulkTestDate('2026-07-28')
        page.resultImporter.cfg.applyResult('c2', 'copper', '210')
        page.resultImporter.cfg.applyResult('c2', 'salinity', '9')   // 돼지엔 해당 없음
        page.resultImporter.cfg.saveTestResults()
        expect(read(RESULTS)).toEqual({
            c1: { finalOpinion: '다른창', moisture: '62.1' },
            c2: { zinc: '9', testDate: '2026-07-28', copper: '210' },
        })
        expect(read(LOGS)[0].moisture).toBe('62.1')
    })

    it('대장 쓰기만 실패하면 다음 저장이 그 칸을 대장에 다시 쓴다', () => {
        open([rec('c1', { moisture: '40' }), rec('c2')])
        const spy = failWrites(k => k === LOGS)
        page.handleCellEdit('c1', 'moisture', '62')
        expect(read(LOGS)[0].moisture).toBe('40')
        spy.mockRestore()
        page.handleCellEdit('c2', 'copper', '5')
        expect(read(LOGS)[0].moisture).toBe('62')
        expect(page.dirty).toEqual({})
    })

    it('결과 쓰기가 실패하면 대장도 그대로고, 같은 값을 다시 넣으면 저장된다', () => {
        open([rec('c1', { moisture: '40' })])
        const spy = failWrites(k => k === RESULTS)
        page.handleCellEdit('c1', 'moisture', '62')
        expect(read(LOGS)[0].moisture).toBe('40')
        spy.mockRestore()
        page.handleCellEdit('c1', 'moisture', '62')
        expect(read(RESULTS).c1.moisture).toBe('62')
        expect(read(LOGS)[0].moisture).toBe('62')
    })

    it.each(['storage', 'focus'])('다른 창이 바꾸면 %s 때 다시 읽고, 못 쓴 입력은 남긴다', (type) => {
        open([rec('c1'), rec('c2')], { c1: { moisture: '40' } })
        const spy = failWrites(k => k === RESULTS)
        page.handleCellEdit('c2', 'copper', '7')
        spy.mockRestore()
        write(RESULTS, { c1: { moisture: '50' } })
        window.dispatchEvent(new Event(type))
        expect(cell('c1', 'moisture').textContent).toBe('50')
        expect(cell('c2', 'copper').textContent).toBe('7')
    })

    it('셀에 입력 중이면 다시 읽기를 미루고, 떠난 뒤 읽는다', async () => {
        open([rec('c1')], { c1: { moisture: '40', zinc: '1' } })
        const td = cell('c1', 'moisture')
        td.focus()
        td.textContent = '45'
        write(RESULTS, { c1: { moisture: '40', zinc: '2' } })
        window.dispatchEvent(new Event('storage'))
        expect(cell('c1', 'moisture')).toBe(td)
        document.getElementById('outside').focus()
        await new Promise(r => setTimeout(r))
        expect(read(RESULTS).c1).toEqual({ moisture: '45', zinc: '2' })
        expect(cell('c1', 'moisture').textContent).toBe('45')
        expect(cell('c1', 'zinc').textContent).toBe('2')
    })

    it('이 창이 저장한 것만으로는 다시 그리지 않는다', () => {
        open([rec('c1')])
        page.handleCellEdit('c1', 'copper', '5')
        const td = cell('c1', 'copper')
        window.dispatchEvent(new Event('focus'))
        expect(cell('c1', 'copper')).toBe(td)
    })
})

function manager(logs, results = {}) {
    write(LOGS, logs)
    write(RESULTS, results)
    const m = new window.CompostSampleManager()
    m.selectedYear = '2026'
    m.sampleLogs = m._readStoredLogs(LOGS)
    m.log = () => {}
    m.showToast = vi.fn()
    m.triggerAutoSave = vi.fn()
    m.updateRecordCount = vi.fn()
    m.filterAndRenderLogs = vi.fn()
    m.onAfterSave = vi.fn()
    return m
}

describe('접수 화면 분석창', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="compostAnalysisModal">
                ${['caReceptionNumber', 'caDate', 'caName', 'caSampleType', 'caPurpose', 'caAnimalType'].map(i => `<span id="${i}"></span>`).join('')}
                <input id="caTestDate"><table><tbody id="caFieldsBody"></tbody></table>
                <input type="radio" name="caJudgment" value=""><input type="radio" name="caJudgment" value="pass">
            </div>`
    })

    it('일자만 있는 결과로 열어 저장해도 대장의 함수율·부숙도가 지워지지 않는다', () => {
        const m = manager([rec('c1', { moisture: '55', maturity: '부숙중기' })], { c1: { testDate: '2026-07-01' } })
        m.openCompostAnalysisModal('c1')
        expect(document.getElementById('ca_moisture').value).toBe('55')
        m.saveCompostAnalysis()
        expect(read(LOGS)[0]).toMatchObject({ moisture: '55', maturity: '부숙중기' })
        expect(read(RESULTS).c1).toMatchObject({ testDate: '2026-07-01', moisture: '55', maturity: '부숙중기' })
    })

    it('결과에서 지운 값(빈 문자열)은 대장 값으로 되살리지 않는다', () => {
        const m = manager([rec('c1', { moisture: '55' })], { c1: { moisture: '' } })
        m.openCompostAnalysisModal('c1')
        expect(document.getElementById('ca_moisture').value).toBe('')
    })

    it('저장이 격자에서 쓴 최종검토의견을 지우지 않는다', () => {
        const m = manager([rec('c1')], { c1: { moisture: '40', finalOpinion: '의견' } })
        m.openCompostAnalysisModal('c1')
        m.saveCompostAnalysis()
        expect(read(RESULTS).c1.finalOpinion).toBe('의견')
    })

    it('창을 연 사이 격자에서 쓴 결과를 지우지 않고, 이 창에서 고친 칸만 바꾼다', () => {
        const m = manager([rec('c1', { moisture: '55' })], { c1: { moisture: '55' } })
        m.openCompostAnalysisModal('c1')
        write(RESULTS, { c1: { moisture: '60', copper: '210', maturity: '부숙완료', judgment: 'pass', testDate: '2026-07-02' } })
        write(LOGS, [rec('c1', { moisture: '60', maturity: '부숙완료', testResult: 'pass' })])
        m.absorbStoredLogs()   // 창에 포커스가 돌아올 때
        document.getElementById('ca_zinc').value = '900'
        m.saveCompostAnalysis()
        expect(read(RESULTS).c1).toMatchObject({ moisture: '60', copper: '210', maturity: '부숙완료', zinc: '900', judgment: 'pass', testDate: '2026-07-02' })
        expect(read(LOGS)[0]).toMatchObject({ moisture: '60', maturity: '부숙완료', testResult: 'pass' })
    })

    it('이 창에서 비운 칸은 비워지고, 축종에 해당하지 않는 옛 항목은 남지 않는다', () => {
        const m = manager([rec('c1', { moisture: '55', animalType: '소' })], { c1: { moisture: '55', copper: '210' } })
        m.openCompostAnalysisModal('c1')
        document.getElementById('ca_moisture').value = ''
        m.saveCompostAnalysis()
        expect(read(RESULTS).c1.moisture).toBe('')
        expect(read(RESULTS).c1).not.toHaveProperty('copper')
        expect(read(LOGS)[0].moisture).toBe('')
    })
})

describe('접수 목록에서 함수율·부숙도 수정', () => {
    it.each([['updateMoisture', 'moisture', '62'], ['updateMaturity', 'maturity', '부숙완료']])('%s: 결과에 그 항목이 있으면(빈 값이어도) 같이 맞춘다', (fn, field, value) => {
        const m = manager([rec('c1')], { c1: { [field]: '', judgment: 'pass' } })
        m[fn]('c1', value)
        expect(read(LOGS)[0][field]).toBe(value)
        expect(read(RESULTS).c1).toMatchObject({ [field]: value, judgment: 'pass' })
    })

    it('결과에 그 항목이 없으면 결과를 건드리지 않는다', () => {
        const m = manager([rec('c1')], { c1: { testDate: '2026-07-01' } })
        m.updateMoisture('c1', '62')
        expect(read(LOGS)[0].moisture).toBe('62')
        expect(read(RESULTS)).toEqual({ c1: { testDate: '2026-07-01' } })
    })

    it.each([['결과', RESULTS], ['대장', LOGS]])('%s 쓰기가 실패하면 둘 다 옛 값이다', (_, key) => {
        const m = manager([rec('c1', { moisture: '40' })], { c1: { moisture: '40' } })
        const spy = failWrites(k => k === key)
        m.updateMoisture('c1', '62')
        spy.mockRestore()
        expect(read(LOGS)[0].moisture).toBe('40')
        expect(read(RESULTS).c1.moisture).toBe('40')
        expect(m.sampleLogs[0].moisture).toBe('40')
        expect(m.showToast).toHaveBeenCalled()
    })

    it('고치지 않은 입력칸의 blur는 새 값을 옛 값으로 되쓰지 않는다', () => {
        const m = manager([rec('c1', { moisture: '40' })], { c1: { moisture: '40' } })
        document.body.innerHTML = '<table><tbody id="t"></tbody></table>'
        m.tableBody = document.getElementById('t')
        m.setupCompostTableEvents()
        m.tableBody.appendChild(m.buildTableRow(m.sampleLogs[0], 0))
        const input = m.tableBody.querySelector('.moisture-input')
        expect(input.value).toBe('40')
        const blur = () => input.dispatchEvent(new FocusEvent('blur'))

        input.value = '45'
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        expect(read(LOGS)[0].moisture).toBe('45')

        // 다른 창이 50으로 바꾼 것을 들인 뒤 다시 그리면서 옛 칸이 blur된다
        write(LOGS, [rec('c1', { moisture: '50' })])
        write(RESULTS, { c1: { moisture: '50' } })
        m.absorbStoredLogs()
        blur()
        expect(read(LOGS)[0].moisture).toBe('50')
        expect(read(RESULTS).c1.moisture).toBe('50')
    })
})
