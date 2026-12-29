import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-333: 카드의 작물·면적·단위 칸을 고친 것이 저장에 반영되지 않던 결함. 카드를 실제로 그려 칸을 고친다.

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') window.DOMPurify.addHook = () => {}
    await import('../../src/shared/sanitize.js')
    globalThis.sanitizeHTML = window.sanitizeHTML
    globalThis.escapeHTML = window.escapeHTML
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/reception-number.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/soil/sublot-identity.js')
    await import('../../src/soil/sublot-setting.js')
    await import('../../src/soil/soil-script.js')
})

const KEY = 'soilSampleLogs_2026'
const crop = (name, area, unit = 'm2') => ({ name, area, unit })
const rec = (id, no, crops, over = {}) => ({
    id, receptionNumber: no, groupId: 'G', date: '2026-03-01', name: '작물시험', phoneNumber: '010-1234-5678',
    subCategory: '밭', purpose: '일반재배', landClass1: '농가의뢰', parcelIndex: 1, totalParcels: 1, isComplete: false,
    lotAddress: '내성리 1', cropsDisplay: crops.map(c => c.name).join(', ') || '-', area: '0',
    parcels: [{ id: `p-${id}`, lotAddress: '내성리 1', isMountain: false, subLots: [], crops,
        category: '밭', purpose: '일반재배', note: '' }],
    ...over,
})
/** 한 지번이 작물 둘로 나뉜 접수 (5 고추 · 5-1 배추) */
const split = () => ['고추', '배추'].map((name, i) => rec('ab'[i], i ? '5-1' : '5', [crop(name, '100')],
    { cropIndex: i + 1, cropSplitCount: 2, mailDate: `2026-04-0${i + 1}` }))

function manager(seed) {
    document.body.innerHTML = `
        <form id="soilForm">
            <input id="receptionNumber" name="receptionNumber" />
            <input type="date" id="date" name="date" />
            <input id="name" name="name" />
            <input id="phoneNumber" name="phoneNumber" />
            <input id="landClass1" name="landClass1" />
            <select id="subCategory" name="subCategory"><option value=""></option></select>
        </form>
        <input id="note" />
        <div id="formView" class="view"></div>
        <button class="nav-btn" data-view="form"></button>
        <div id="parcelsContainer"></div>`
    window.AddressAutocomplete = { bind: () => {} }
    localStorage.setItem(KEY, JSON.stringify(seed))
    const m = new window.SoilSampleManager()
    m.selectedYear = '2026'
    m.sampleLogs = m.migrateCompletedField(m._readStoredLogs(KEY))
    for (const fn of ['log', 'updateRecordCount', 'filterAndRenderLogs', 'autoSaveToFile', 'firebaseSaveRecords',
        'firebaseDeleteRecords', 'switchView', 'showRegistrationResult', 'runVerificationForModal']) m[fn] = () => {}
    m.showToast = vi.fn()
    m.validateAndMarkLogs = () => Promise.resolve()
    const el = () => document.createElement('input')
    m.form = document.getElementById('soilForm')
    m.form.scrollIntoView = () => {}
    m.receptionNumberInput = document.getElementById('receptionNumber')
    m.dateInput = document.getElementById('date')
    m.landClass1Select = document.getElementById('landClass1')
    for (const k of ['addressPostcode', 'addressRoad', 'addressDetail', 'addressHidden', 'purposeSelect',
        'receptionMethodInput', 'parcelsDataInput', 'navSubmitBtn']) m[k] = el()
    m.parcelsContainer = document.getElementById('parcelsContainer')
    m.parcelsContainer.addEventListener('input', (e) => { // 화면의 위임 핸들러와 같은 연결
        if (e.target.classList.contains('area-direct-input')) m.updateFirstCrop(e.target.dataset.id)
    })
    return m
}

const fill = (kind, value) => {
    const input = document.querySelector(`.${kind}-direct-input`)
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
}
const clickUnit = (unit) => document.querySelector(`.area-unit-toggle .unit-btn[data-value="${unit}"]`).click()
const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]')
const cropsOf = (l) => l.parcels[0].crops.map(c => [c.name, c.area, c.unit])
const newForm = () => {
    const m = manager([])
    m.addParcel()
    m.receptionNumberInput.value = '1'
    m.parcels[0].lotAddress = '내성리 9'
    return m
}

beforeEach(() => { localStorage.clear(); vi.stubGlobal('confirm', () => true) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('단위 버튼', () => {
    it('면적을 쓴 뒤 단위만 바꿔도 저장된다', async () => {
        const m = manager([rec('a', '5', [crop('고추', '100')])])
        m.editSample('a')
        clickUnit('pyeong')
        await m.submitForm()
        expect(cropsOf(stored()[0])).toEqual([['고추', '100', 'pyeong']])
        expect(stored()[0].area).toBe('331')
    })

    it('면적 없는 기존 작물은 버튼을 눌러도 지워지지 않는다', async () => {
        const m = manager([rec('a', '5', [crop('고추', '')])])
        m.editSample('a')
        clickUnit('pyeong')
        await m.submitForm()
        expect(cropsOf(stored()[0])).toEqual([['고추', '', 'pyeong']])
    })
})

describe('작물·면적 칸', () => {
    it('면적만 지우면 면적이 빈 채로 저장된다', async () => {
        const m = manager([rec('a', '5', [crop('고추', '100')])])
        m.editSample('a')
        fill('area', '')
        await m.submitForm()
        expect(cropsOf(stored()[0])).toEqual([['고추', '', 'm2']])
    })

    it('신규 접수에서 작물명만 써도 저장된다', () => {
        const m = newForm()
        fill('crop', '고추')
        m.submitForm()
        expect(stored().map(cropsOf)).toEqual([[['고추', '', 'm2']]])
    })

    it('작물 하나를 비우면 지워지고, 다시 쓰면 그 결과 행을 잇는다', async () => {
        const m = manager([rec('a', '5', [crop('고추', '100')])])
        m.editSample('a')
        fill('crop', '')
        fill('area', '')
        expect(m.parcels[0].crops).toEqual([])
        expect(m.parcels[0]._vacantResultKey).toBe('a_0_c0')
        fill('crop', '콩')
        expect(m.parcels[0].crops[0]._resultKey).toBe('a_0_c0')
        fill('crop', '')
        await m.submitForm()
        expect(stored()[0]).toMatchObject({ cropsDisplay: '-', area: '0', parcels: [{ crops: [] }] })
        expect(stored()[0].parcels[0]).not.toHaveProperty('_vacantResultKey')
    })

    it.each([
        ['단건', () => [rec('a', '5', [crop('고추', '100')])]],
        ['그룹', split],
    ])('이름 없이 면적만 있으면 알리고 저장하지 않는다 (%s)', async (_label, seed) => {
        const m = manager(seed())
        m.editSample('a')
        fill('crop', '')
        const before = localStorage.getItem(KEY)
        await m.submitForm()
        expect(localStorage.getItem(KEY)).toBe(before)
        expect(m.showToast.mock.calls[0][0]).toContain('작물명')
        expect(m.parcels[0].crops[0].area).toBe('100')
    })

    it.each(['0.0'])('면적이 %s 이어도 조용히 지우지 않는다', (area) => {
        const m = newForm()
        fill('area', area)
        m.submitForm()
        expect(stored()).toEqual([])
    })

    it('신규 접수도 이름 없이 면적만 있으면 저장하지 않는다', () => {
        const m = newForm()
        fill('area', '100')
        m.submitForm()
        expect(stored()).toEqual([])
        expect(m.showToast.mock.calls[0][0]).toContain('작물명')
    })
})

describe('[A,B] 에서 A 를 비운다', () => {
    it('C 를 쓰면 A 자리·레코드를 잇고 B 는 그대로다', async () => {
        const m = manager(split())
        m.editSample('a')
        fill('crop', '')
        fill('area', '')
        fill('crop', '콩')
        fill('area', '30')
        await m.submitForm()
        expect(stored().map(l => [l.id, l.receptionNumber, l.mailDate, ...cropsOf(l)])).toEqual([
            ['a', '5', '2026-04-01', ['콩', '30', 'm2']], ['b', '5-1', '2026-04-02', ['배추', '100', 'm2']]])
    })

    it('그대로 저장하면 A 만 빠지고 B 는 제 레코드를 지킨다', async () => {
        const m = manager(split())
        m.editSample('a')
        fill('crop', '')
        fill('area', '')
        await m.submitForm()
        expect(stored().map(l => [l.id, ...cropsOf(l)])).toEqual([['b', ['배추', '100', 'm2']]])
    })

    it('단건 레코드도 이름 없는 작물을 남기지 않고, 저장이 막혀도 폼의 빈 자리는 남는다', async () => {
        const m = manager([rec('a', '5', [crop('고추', '100'), crop('배추', '50')])])
        m.editSample('a')
        fill('crop', '')
        fill('area', '')
        const move = m._moveResultsFor
        m._moveResultsFor = async () => null
        await m.submitForm()
        expect(m.parcels[0].crops.map(c => [c.name, c._resultKey])).toEqual([['', 'a_0_c0'], ['배추', 'a_0_c1']])
        m._moveResultsFor = move
        await m.submitForm()
        expect(cropsOf(stored()[0])).toEqual([['배추', '50', 'm2']])
        expect(stored()[0]).toMatchObject({ cropsDisplay: '배추', area: '50' })
    })
})

it('작물 없던 지번의 결과 행은 그룹 수정 저장에서도 이어진다', async () => {
    const m = manager([rec('a', '5', []), rec('b', '6', [crop('배추', '1')], { parcelIndex: 2 })])
    m.editSample('a')
    m._moveResultsFor = vi.fn(async () => ({ changed: false }))
    await m.submitForm()
    const [oldLogs, newLogs] = m._moveResultsFor.mock.calls[0]
    expect(newLogs[0].parcels[0].crops).toEqual([])
    expect(window.SoilResultRemap.plan(oldLogs, newLogs, { a_0_c0: { pH: '6.1' } }).noop).toBe(true)
})
