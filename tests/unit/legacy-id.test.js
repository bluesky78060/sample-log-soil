import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

// SLS-1-325: ID 없는 옛 접수의 id — 읽는 자리에서 무작위로 붙여 곧바로 쓴다.
// 같은 PC의 뒤에 연 창은 그 id를 읽고, 다른 PC 사본은 다른 id라 클라우드에서 겹쳐 쓰지 않는다.

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/firestore-db.js')
})
beforeEach(() => { localStorage.clear(); vi.restoreAllMocks() })

const KEY = 'compostSampleLogs_2026'
const legacy = [{ receptionNumber: '1', name: '옛접수', isComplete: false }, { receptionNumber: '1', name: '옛접수', isComplete: false }]
function manager() {
    const m = new window.BaseSampleManager({ moduleKey: 'compost', moduleName: '퇴비', storageKey: 'compostSampleLogs' })
    m.selectedYear = '2026'
    Object.assign(m, { showToast: vi.fn(), log: () => {}, triggerAutoSave: vi.fn(), updateRecordCount: vi.fn(),
        filterAndRenderLogs: vi.fn(), onAfterSave: vi.fn(), migrateCompletedField: (logs) => logs })
    return m
}
const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]')
const quota = () => Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
const toggle = (m) => {
    const change = m.beginLogChange()
    m.sampleLogs[0].isComplete = !m.sampleLogs[0].isComplete
    return m.commitLogChange(change)
}

describe('옛 접수 id', () => {
    it('읽으면 곧바로 저장소에 써서, 뒤에 연 창이 같은 id를 읽는다', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = manager()
        a.sampleLogs = a._readStoredLogs(KEY)
        const ids = a.sampleLogs.map(l => l.id)
        expect(new Set(ids).size).toBe(2)
        expect(stored().map(l => l.id)).toEqual(ids)
        const b = manager()
        expect(b._readStoredLogs(KEY).map(l => l.id)).toEqual(ids)
    })

    it('같은 창은 같은 기록을 다시 읽어도 같은 id, 다른 창(다른 PC 사본)은 다른 id', () => {
        const raw = JSON.stringify(legacy)
        const a = manager()
        const first = a._parseStoredLogs(raw, KEY).map(l => l.id)
        expect(a._parseStoredLogs(raw, KEY).map(l => l.id)).toEqual(first)
        expect(manager()._parseStoredLogs(raw, KEY).some(l => first.includes(l.id))).toBe(false)
    })

    it('키를 주지 않은 읽기는 id를 붙이지 않는다', () => {
        expect(manager()._parseStoredLogs(JSON.stringify(legacy)).every(l => l.id === undefined)).toBe(true)
    })

    it('바로 쓰기가 용량으로 실패해도 저장소는 그대로이고, 다음 저장이 한 건으로 쓴다', () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0]]))
        const before = localStorage.getItem(KEY)
        const spy = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw quota() })
        const a = manager()
        a.sampleLogs = a._readStoredLogs(KEY)
        expect(localStorage.getItem(KEY)).toBe(before)
        spy.mockRestore()
        expect(toggle(a)).toBe(true)
        expect(stored()).toHaveLength(1)
        expect(stored()[0]).toMatchObject({ id: a.sampleLogs[0].id, isComplete: true })
    })

    it('바로 쓰기가 실패한 사이 다른 창이 id를 붙여 썼으면, 이 창의 수정은 충돌로 멈추고 두 건이 되지 않는다', () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0]]))
        const spy = vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw quota() })
        const a = manager()
        a.sampleLogs = a._readStoredLogs(KEY)
        spy.mockRestore()
        const b = manager()
        b.sampleLogs = b._readStoredLogs(KEY)
        expect(b.sampleLogs[0].id).not.toBe(a.sampleLogs[0].id)
        expect(toggle(b)).toBe(true)
        expect(toggle(a)).toBe(false)
        expect(stored()).toHaveLength(1)
        expect(stored()[0]).toMatchObject({ id: b.sampleLogs[0].id, isComplete: true })
    })
})

describe('설정 창 Firestore 마이그레이션 — 만든 id를 로컬에도 쓴다', () => {
    it('ID 없는 접수에 만든 id가 로컬 저장본에도 남는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ id: 'keep', receptionNumber: '0' }, ...legacy]))
        window.firebaseConfig = { isEnabled: () => true, getDb: () => null }
        await window.firestoreDb.migrate('compost', 2026, KEY)
        const rows = stored()
        expect(rows[0].id).toBe('keep')
        expect(new Set(rows.map(l => l.id)).size).toBe(3)
        expect(rows.every(l => typeof l.id === 'string' && l.id !== '')).toBe(true)
    })

    it('로컬에 못 쓰면 클라우드에도 올리지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const before = localStorage.getItem(KEY)
        const db = { batch: vi.fn() }
        window.firebaseConfig = { isEnabled: () => true, getDb: () => db }
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota() })
        const r = await window.firestoreDb.migrate('compost', 2026, KEY)
        expect(r.success).toBe(false)
        expect(db.batch).not.toHaveBeenCalled()
        expect(localStorage.getItem(KEY)).toBe(before)
    })
})

describe('두 창이 서로의 즉시 쓰기 전에 같은 옛 저장본을 읽었을 때(창 사이 비교-쓰기 경합)', () => {
    /** b가 a의 쓰기를 아직 못 본 채 읽고 쓴다 — 마지막 쓰기는 b */
    function race() {
        localStorage.setItem(KEY, JSON.stringify([legacy[0], { id: 'k', receptionNumber: '2', name: '다른접수', isComplete: false }]))
        const raw = localStorage.getItem(KEY)
        const a = manager()
        a.sampleLogs = a._readStoredLogs(KEY)
        const realGet = localStorage.getItem.bind(localStorage)
        const spy = vi.spyOn(localStorage, 'getItem').mockImplementation((k) => (k === KEY ? raw : realGet(k)))
        const b = manager()
        b.sampleLogs = b._readStoredLogs(KEY)
        spy.mockRestore()
        expect(b.sampleLogs[0].id).not.toBe(a.sampleLogs[0].id)
        return { a, b }
    }

    it('진 창(a)의 사용자 수정은 충돌로 멈추고, 저장소는 한 건이다', () => {
        const { a } = race()
        expect(toggle(a)).toBe(false)
        expect(stored().filter(l => l.receptionNumber === '1')).toHaveLength(1)
    })

    it('진 창(a)의 배경 저장도 두 건을 만들지 않는다 — 이긴 쪽 id 하나만 남는다', async () => {
        const { a, b } = race()
        a.sampleLogs[0].isComplete = true
        await a.saveLogs()
        const ones = stored().filter(l => l.receptionNumber === '1')
        expect(ones.map(l => l.id)).toEqual([b.sampleLogs[0].id])
        expect(a.sampleLogs.filter(l => l.receptionNumber === '1')).toHaveLength(1)
    })

    it('이긴 창(b)은 그대로 저장한다', () => {
        const { b } = race()
        expect(toggle(b)).toBe(true)
        expect(stored().filter(l => l.receptionNumber === '1')).toEqual([expect.objectContaining({ id: b.sampleLogs[0].id, isComplete: true })])
    })
})
