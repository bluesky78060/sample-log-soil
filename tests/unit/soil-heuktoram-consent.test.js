import { describe, it, expect, beforeAll, beforeEach } from 'vitest'

// SLS-1-304: 토양 접수 폼의 흙토람 선택 동의 라디오.
// 저장 세 경로(신규·단건 수정·그룹 수정)가 'Y'|'N'을 명시적으로 쓰는지, 복원·초기화가 맞는지 본다.
// 실제 <form>과 라디오를 둔다 — FormData와 form.reset()이 진짜로 돌아야 회귀를 잡는다.

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') {
        window.DOMPurify.addHook = () => {}
    }
    await import('../../src/shared/sanitize.js')
    globalThis.sanitizeHTML = window.sanitizeHTML
    globalThis.escapeHTML = window.escapeHTML
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/reception-number.js')
    await import('../../src/soil/sample-bundle.js') // 한 시료 묶음 (SLS-1-312) — 런타임 entry와 같이 먼저 싣는다
    await import('../../src/soil/soil-result-remap.js') // 결과 행 키 (SLS-1-314) — 런타임 entry와 같이 싣는다
    await import('../../src/soil/sublot-identity.js') // 하위필지 배정 (SLS-1-315) — 런타임 entry와 같이 싣는다
    await import('../../src/soil/sublot-setting.js')
    await import('../../src/soil/soil-script.js')
})

function createManager() {
    document.body.innerHTML = `
        <form id="soilForm">
            <input id="receptionNumber" name="receptionNumber" />
            <input type="date" id="date" name="date" />
            <input id="name" name="name" />
            <input id="phoneNumber" name="phoneNumber" />
            <select id="subCategory" name="subCategory"><option value=""></option></select>
            <input type="radio" id="heuktoramConsentY" name="heuktoramOptionalConsent" value="Y">
            <input type="radio" id="heuktoramConsentN" name="heuktoramOptionalConsent" value="N" checked>
        </form>
        <input id="note" />
        <div id="formView" class="view"></div>
        <button class="nav-btn" data-view="form"></button>
        <div id="parcelsContainer"></div>
    `
    const m = new window.SoilSampleManager()
    m.selectedYear = '2026'
    m.log = () => {}
    m.showToast = () => {}
    m.renderParcelCard = () => {}
    m.persistRecords = () => {}
    m.saveLogs = function () { this._lastWriteFailure = null }   // 저장 성공을 알린다 (commitLogChange 계약)
    m.firebaseSaveRecords = () => {}
    m.firebaseDeleteRecords = () => {}
    m.filterAndRenderLogs = () => {}
    m.validateAndMarkLogs = () => Promise.resolve()
    m.switchView = () => {}

    const el = (tag) => document.createElement(tag)
    m.form = document.getElementById('soilForm')
    m.form.scrollIntoView = () => {}
    m.receptionNumberInput = document.getElementById('receptionNumber')
    m.dateInput = document.getElementById('date')
    m.landClass1Select = el('input')
    m.addressPostcode = el('input')
    m.addressRoad = el('input')
    m.addressDetail = el('input')
    m.addressHidden = el('input')
    m.purposeSelect = el('input')
    m.receptionMethodInput = el('input')
    m.parcelsDataInput = el('input')
    m.parcelsContainer = document.getElementById('parcelsContainer')
    m.navSubmitBtn = el('button')
    m.sampleLogs = []
    return m
}

const radio = (v) => document.getElementById(v === 'Y' ? 'heuktoramConsentY' : 'heuktoramConsentN')
const checked = () => (radio('Y').checked ? 'Y' : radio('N').checked ? 'N' : null)
const choose = (v) => { radio(v).checked = true }
const formData = (m) => new FormData(m.form)

const parcel = (over = {}) => ({
    id: 'p1', lotAddress: '내성리 100', isMountain: false, subLots: [],
    crops: [{ name: '고추', area: '500' }], category: '밭', purpose: '일반재배', note: '', ...over,
})
const log = (over = {}) => ({
    id: 's1', receptionNumber: '601', groupId: 'g-601', date: '2026-03-01', name: '동의테스트',
    phoneNumber: '010-1234-5678', subCategory: '밭', purpose: '일반재배', landClass1: '농가의뢰',
    parcelIndex: 1, totalParcels: 1, parcels: [parcel()], lotAddress: '내성리 100', ...over,
})

describe('수집 — 폼 값은 항상 명시적인 Y 또는 N', () => {
    let m
    beforeEach(() => { m = createManager() })

    it('기본은 N, 동의를 고르면 Y', () => {
        expect(m._collectCommonData(formData(m)).heuktoramOptionalConsent).toBe('N')
        choose('Y')
        expect(m._collectCommonData(formData(m)).heuktoramOptionalConsent).toBe('Y')
    })

    it('둘 다 꺼져 있어도 필드를 빼지 않고 N을 쓴다 (Firestore merge:true)', () => {
        radio('N').checked = false
        const common = m._collectCommonData(formData(m))
        expect(common).toHaveProperty('heuktoramOptionalConsent', 'N')
    })
})

describe('복원 — 단건 수정', () => {
    let m
    beforeEach(() => { m = createManager() })

    it.each([
        ['Y', 'Y'], ['N', 'N'], [undefined, 'N'], ['y', 'N'], [true, 'N'], [['Y'], 'N'], ['YES', 'N'],
    ])('저장값 %j → 라디오 %s', (stored, expected) => {
        choose(expected === 'Y' ? 'N' : 'Y')   // 반대 값에서 시작해 실제로 바뀌는지 본다
        m.populateFormForEdit(log({ heuktoramOptionalConsent: stored }))
        expect(checked()).toBe(expected)
    })
})

describe('복원 — 그룹 수정', () => {
    let m
    beforeEach(() => { m = createManager() })
    const group = (a, b) => [
        log({ id: 'g1', receptionNumber: '701', groupId: 'grp-7', parcelIndex: 1, totalParcels: 2, heuktoramOptionalConsent: a }),
        log({ id: 'g2', receptionNumber: '702', groupId: 'grp-7', parcelIndex: 2, totalParcels: 2, heuktoramOptionalConsent: b,
            parcels: [parcel({ id: 'p2', lotAddress: '내성리 200' })], lotAddress: '내성리 200' }),
    ]

    it('전 멤버가 Y면 Y로 연다', () => {
        m.populateFormForGroupEdit(group('Y', 'Y'))
        expect(checked()).toBe('Y')
    })

    it.each([['Y', 'N'], ['N', 'Y'], ['Y', undefined], [undefined, 'Y']])(
        '멤버 값이 섞이면(%j, %j) 미동의로 연다 — 첫 멤버만 보지 않는다', (a, b) => {
            choose('Y')
            m.populateFormForGroupEdit(group(a, b))
            expect(checked()).toBe('N')
        })
})

describe('저장 — 세 경로', () => {
    let m
    beforeEach(() => { m = createManager() })

    it('단건 수정: Y를 복원해 무변경 저장하면 Y, 미동의로 바꾸면 N을 명시적으로 쓴다', async () => {
        m.sampleLogs = [log({ heuktoramOptionalConsent: 'Y', groupId: undefined })]
        m.populateFormForEdit(m.sampleLogs[0])
        await m._submitSingleEdit([parcel()], formData(m))
        expect(m.sampleLogs[0].heuktoramOptionalConsent).toBe('Y')
        // 저장 뒤 cancelEditMode가 빈 접수 폼으로 돌린다 — 다음 접수에 동의가 넘어가면 안 된다
        expect(checked()).toBe('N')

        m.populateFormForEdit(m.sampleLogs[0])
        expect(checked()).toBe('Y')
        choose('N')
        await m._submitSingleEdit([parcel()], formData(m))
        expect(m.sampleLogs[0]).toHaveProperty('heuktoramOptionalConsent', 'N')
    })

    it('그룹 수정: 폼 값이 그룹 전 멤버에 같은 값으로 저장된다 (섞인 그룹은 N으로 맞춰진다)', async () => {
        const old = [
            log({ id: 'g1', receptionNumber: '701', groupId: 'grp-7', parcelIndex: 1, totalParcels: 2, heuktoramOptionalConsent: 'Y' }),
            log({ id: 'g2', receptionNumber: '702', groupId: 'grp-7', parcelIndex: 2, totalParcels: 2, heuktoramOptionalConsent: 'N' }),
        ]
        m.sampleLogs = [...old]
        m.populateFormForGroupEdit(old)
        expect(checked()).toBe('N')
        m.receptionNumberInput.value = '701'
        // 화면의 필지 카드처럼 원래 레코드를 단다 — 그룹 수정은 카드가 가리키는 레코드만 잇는다 (SLS-1-312)
        await m._submitGroupEdit([parcel({ origLogIds: ['g1'] }), parcel({ id: 'p2', lotAddress: '내성리 200', origLogIds: ['g2'] })], formData(m))
        expect(m.sampleLogs.map(l => [l.id, l.heuktoramOptionalConsent])).toEqual([['g1', 'N'], ['g2', 'N']])

        const now = m.sampleLogs.map(l => ({ ...l }))
        m.populateFormForGroupEdit(now)
        choose('Y')
        m.receptionNumberInput.value = '701'
        await m._submitGroupEdit([parcel({ origLogIds: ['g1'] }), parcel({ id: 'p2', lotAddress: '내성리 200', origLogIds: ['g2'] })], formData(m))
        expect(m.sampleLogs.map(l => l.heuktoramOptionalConsent)).toEqual(['Y', 'Y'])
    })

    it('신규 등록: 작물 분할 레코드 전부에 폼 값이 실린다', () => {
        choose('Y')
        const commonData = m._collectCommonData(formData(m))
        const recs = m._buildLogsForParcels(
            [parcel({ crops: [{ name: '벼', area: '1' }, { name: '콩', area: '2' }] })],
            { baseNumber: 5, isFillNumber: false, commonData, groupId: 'g' })
        expect(recs.map(r => [r.receptionNumber, r.heuktoramOptionalConsent])).toEqual([['5', 'Y'], ['5-1', 'Y']])
    })
})

describe('초기화 — 이전 접수자의 동의가 다음 접수로 넘어가지 않는다', () => {
    let m
    beforeEach(() => { m = createManager() })

    it.each(['cancelEditMode', 'resetForm', 'resetFormKeepReceptionInfo', '_resetFormPreservingSelects'])('%s → 미동의', (fn) => {
        choose('Y')
        m[fn]()
        expect(checked()).toBe('N')
    })

    it('기본값(checked 속성)이 사라져도 초기화는 미동의로 돌린다', () => {
        radio('N').removeAttribute('checked')
        choose('Y')
        m._resetFormPreservingSelects()
        expect(checked()).toBe('N')
    })
})
