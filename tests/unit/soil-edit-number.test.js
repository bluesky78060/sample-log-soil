import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-332: 수정 저장이 접수번호를 조용히 바꾸거나 다른 접수와 겹치게 만들던 결함.
// 화면처럼 populateFormFor* → submitForm 으로 돌린다.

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
const A = '농가의뢰'
const B = '공익직불제'

const rec = (id, no, over = {}) => ({
    id, receptionNumber: no, groupId: `g-${id}`, date: '2026-03-01', name: '번호시험', phoneNumber: '010-1234-5678',
    subCategory: '밭', purpose: '일반재배', landClass1: A, parcelIndex: 1, totalParcels: 1, isComplete: false,
    lotAddress: `내성리 ${id}`, cropsDisplay: '고추', area: '500',
    parcels: [{ id: `p-${id}`, lotAddress: `내성리 ${id}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '500' }], category: over.subCategory || '밭', purpose: '일반재배', note: '' }],
    ...over,
})
/** 한 접수(그룹 G) — 번호마다 필지 하나, id는 a·b·c… */
const group = (nos, over = {}) => nos.map((no, i) =>
    rec('abcdef'[i], no, { groupId: 'G', parcelIndex: i + 1, totalParcels: nos.length, ...over }))
const card = (addr, over = {}) => ({ id: `new-${addr}`, lotAddress: addr, isMountain: false, subLots: [],
    crops: [{ name: '콩', area: '10' }], category: '밭', purpose: '일반재배', note: '', ...over })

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
    localStorage.setItem(KEY, JSON.stringify(seed))
    const m = new window.SoilSampleManager()
    m.selectedYear = '2026'
    m.sampleLogs = m.migrateCompletedField(m._readStoredLogs(KEY))
    for (const fn of ['log', 'renderParcelCard', 'updateRecordCount', 'filterAndRenderLogs', 'autoSaveToFile',
        'firebaseSaveRecords', 'firebaseDeleteRecords', 'switchView']) m[fn] = () => {}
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
    return m
}

const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]')
const numbers = () => Object.fromEntries(stored().map(l => [l.lotAddress, l.receptionNumber]))
const otherWindow = (...add) => localStorage.setItem(KEY, JSON.stringify([...stored(), ...add]))
const toasts = (m) => m.showToast.mock.calls.map(c => c[0]).join('\n')
/** 저장이 거부돼 저장소가 그대로인지 */
async function expectRefused(m) {
    const before = localStorage.getItem(KEY)
    await m.submitForm()
    expect(localStorage.getItem(KEY)).toBe(before)
    expect(toasts(m)).toContain('접수번호')
}

beforeEach(() => { localStorage.clear(); vi.stubGlobal('confirm', () => true) })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('그룹 수정 — 기존 필지는 자기 번호를 유지한다', () => {
    it('첫 필지를 지워도 남은 필지 번호가 당겨지지 않는다', async () => {
        const m = manager(group(['5', '6', '7']))
        m.editSample('a')
        m.parcels.shift()
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 b': '6', '내성리 c': '7' })
    })

    it('번호가 띄엄띄엄한 접수를 내용만 고쳐도 번호가 그대로다', async () => {
        const m = manager(group(['5', '9']))
        m.editSample('a')
        document.getElementById('name').value = '새이름'
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '9' })
        expect(stored().every(l => l.name === '새이름')).toBe(true)
    })

    it('새 필지는 폼을 연 뒤 다른 창이 쓴 번호까지 보고 최대+1을 받는다', async () => {
        const m = manager([...group(['5', '6']), rec('x', '7')])
        m.editSample('a')
        otherWindow(rec('y', '8'))
        m.parcels.push(card('새1'), card('새2'))
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '6', '내성리 x': '7', '내성리 y': '8', 새1: '9', 새2: '10' })
    })

    it('마지막 필지를 지우며 새 필지를 넣어도 지운 번호를 다시 쓰지 않는다', async () => {
        const m = manager(group(['5', '6']))
        m.editSample('a')
        m.parcels.pop()
        m.parcels.push(card('새1'))
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', 새1: '7' })
    })

    it('첫 작물을 지우면 5-1은 종전대로 본번 5가 된다', async () => {
        const split = (id, no, i) => rec(id, no, { groupId: 'G', cropIndex: i, cropSplitCount: 2, lotAddress: '내성리 1' })
        const m = manager([split('a', '5', 1), split('b', '5-1', 2)])
        m.sampleLogs[1].parcels[0].crops[0].name = '배추'
        m.editSample('a')
        m.parcels[0].crops.shift()
        await m.submitForm()
        expect(stored().map(l => [l.id, l.receptionNumber])).toEqual([['b', '5']])
    })

    it('F가 섞인 접수는 필지별 표기를 유지하고, 구분만 바꿔 불변식을 깨면 막는다', async () => {
        const seed = () => {
            const [a, b] = group(['5', 'F2'])
            b.subCategory = '성토'
            b.parcels[0].category = '성토'
            return [a, b]
        }
        let m = manager(seed())
        m.editSample('a')
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': 'F2' })

        m = manager(seed())
        m.editSample('a')
        m.parcels[1].category = '논'
        await expectRefused(m)
    })

    it('카드 둘이 같은 본번(5, 5-1)이면 원래 표기를 유지해 새 중복을 만들지 않는다', async () => {
        const m = manager(group(['5', '5-1']))
        m.editSample('a')
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '5-1' })
    })

    it('카드 순서가 5-1, 5여도 원래 표기를 유지해 저장된다', async () => {
        const m = manager(group(['5-1', '5']))
        m.editSample('a')
        document.getElementById('name').value = '새이름'
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5-1', '내성리 b': '5' })
        expect(stored().every(l => l.name === '새이름')).toBe(true)
    })

    it('새 필지가 받은 번호를 안내하고, 새 번호가 없으면 붙이지 않는다', async () => {
        const m = manager(group(['5', '6']))
        m.editSample('a')
        m.parcels.splice(0, 2, card('새1', { crops: [{ name: '콩', area: '10' }, { name: '깨', area: '10' }] }), card('새2'))
        await m.submitForm()
        expect(stored().map(l => l.receptionNumber)).toEqual(['7', '7-1', '8'])
        expect(toasts(m)).toContain('3건의 시료가 수정되었습니다. 새 필지 접수번호: 7, 8')

        m.showToast.mockClear()
        m.editSample(stored()[0].id)
        await m.submitForm()
        expect(toasts(m)).toContain('수정되었습니다')
        expect(toasts(m)).not.toContain('새 필지')
    })

    it('본번을 바꾸면 종전대로 그 번호부터 이어 매긴다', async () => {
        const m = manager(group(['5', '9']))
        m.editSample('a')
        m.receptionNumberInput.value = '20'
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '20', '내성리 b': '21' })
        expect(toasts(m)).not.toContain('새 필지') // 다시 매긴 기존 필지다
    })
})

describe('그룹 수정 — 중복 검사', () => {
    it('본번을 바꿔 다른 접수와 겹치면 저장하지 않는다 (5-1도 본번 5다)', async () => {
        const m = manager([...group(['5', '6']), rec('x', '21-1')])
        m.editSample('a')
        m.receptionNumberInput.value = '20'
        await expectRefused(m)
        expect(m.editingGroupId).toBe('G')
    })

    it('작물을 더해 생긴 5-1이 다른 접수에 있으면 막고, 다른 경지구분이면 저장한다', async () => {
        const addCrop = (over) => {
            const m = manager([...group(['5', '6']), rec('x', '5-1', over)])
            m.editSample('a')
            m.parcels[0].crops.push({ name: '콩', area: '10' })
            return m
        }
        const m = addCrop()
        await expectRefused(m)
        expect(toasts(m)).toContain('접수번호 5-1')

        await addCrop({ landClass1: B }).submitForm()
        expect(stored().map(l => l.receptionNumber).sort()).toEqual(['5', '5-1', '5-1', '6'])
    })

    it('경지구분을 바꾼 쪽에 같은 번호가 있으면 막고, 없으면 저장한다', async () => {
        const m = manager([...group(['5', '6']), rec('x', '6', { landClass1: B })])
        m.editSample('a')
        m.landClass1Select.value = B
        await expectRefused(m)

        const ok = manager([...group(['5', '6']), rec('x', 'F6', { landClass1: B, subCategory: '성토' })])
        ok.editSample('a')
        ok.landClass1Select.value = B
        await ok.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '6', '내성리 x': 'F6' })
    })

    it('경지구분이 갈린 접수를 한쪽으로 모으며 안에서 겹치면 막는다', async () => {
        const [a, b] = group(['5', '5'])
        const m = manager([a, { ...b, landClass1: B }])
        m.editSample('a')
        await expectRefused(m)
    })

    it('경지구분을 바꾸며 넣은 새 필지는 유지한 번호와 겹치지 않는다', async () => {
        const m = manager(group(['5', '6']))
        m.editSample('a')
        m.landClass1Select.value = B
        m.parcels.push(card('새1'))
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '6', 새1: '7' })
    })

    it('이미 중복인 접수도 내용 수정·필지 추가는 된다', async () => {
        const m = manager([...group(['5', '5']), rec('x', '5')])
        m.editSample('a')
        m.parcels.push(card('새1'))
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '5', '내성리 x': '5', 새1: '6' })
    })

    it('결과를 옮기는 사이 다른 창이 새 번호를 쓰면 결과를 되돌리고 저장하지 않는다', async () => {
        const m = manager(group(['5', '6']))
        m.editSample('a')
        m.parcels.push(card('새1'))
        const undo = vi.fn(async () => true)
        m._moveResultsFor = async () => { otherWindow(rec('y', '7')); return { changed: true, undo } }
        await m.submitForm()
        expect(undo).toHaveBeenCalledTimes(1)
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 b': '6', '내성리 y': '7' })
        expect(toasts(m)).toContain('접수번호 7')
    })
})

describe('단건 수정 — 중복 검사', () => {
    it('번호나 경지구분을 바꿔 다른 접수와 겹치면 저장하지 않는다', async () => {
        const m = manager([rec('a', '5'), rec('x', '6'), rec('y', '5', { landClass1: B })])
        m.editSample('a')
        m.receptionNumberInput.value = '6'
        await expectRefused(m)
        m.receptionNumberInput.value = '5'
        m.landClass1Select.value = B
        m.showToast.mockClear()
        await expectRefused(m)
    })

    it('전체 표기로 본다 — 5-1은 5와 겹치지 않는다', async () => {
        const m = manager([rec('a', '9'), rec('x', '5')])
        m.editSample('a')
        m.receptionNumberInput.value = '5-1'
        await m.submitForm()
        expect(numbers()).toEqual({ '내성리 a': '5-1', '내성리 x': '5' })
    })

    it('이미 중복인 접수도 번호를 그대로 둔 수정은 된다', async () => {
        const m = manager([rec('a', '5'), rec('x', '5')])
        m.editSample('a')
        document.getElementById('name').value = '새이름'
        await m.submitForm()
        expect(stored().find(l => l.id === 'a').name).toBe('새이름')
    })

    it('결과를 옮기는 사이 다른 창이 그 번호를 쓰면 결과를 되돌리고 저장하지 않는다', async () => {
        const m = manager([rec('a', '5')])
        m.editSample('a')
        m.receptionNumberInput.value = '7'
        const undo = vi.fn(async () => true)
        m._moveResultsFor = async () => { otherWindow(rec('y', '7')); return { changed: true, undo } }
        await m.submitForm()
        expect(undo).toHaveBeenCalledTimes(1)
        expect(numbers()).toEqual({ '내성리 a': '5', '내성리 y': '7' })
    })
})
