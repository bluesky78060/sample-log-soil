import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// 토양 클라우드 올리기(_flushCloud)의 직렬화·실패 처리 (SLS-1-122 → SLS-1-339 보류함).
// 여러 PC 사이의 정합성은 cloud-outbox.test.js 가 본다.

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/soil/soil-script.js')
})

const KEY = 'soilSampleLogs_2026'
const BOX = 'soilCloudPending_2026'
const at = (seconds) => ({ seconds, nanoseconds: 0 })
const pending = () => Object.keys(JSON.parse(localStorage.getItem(BOX) || '{}')).sort()

let m, docs
beforeEach(() => {
    localStorage.clear()
    m = new window.SoilSampleManager()
    m.selectedYear = '2026'
    Object.assign(m, { showToast: vi.fn(), log: () => {}, filterAndRenderLogs: vi.fn(), updateRecordCount: vi.fn(), triggerAutoSave: vi.fn() })
    m._cloudConfigured = true
    vi.spyOn(m, '_handleCloudSyncFailure')
    docs = new Map()
})
afterEach(() => {
    m.destroy()
    delete window.firestoreDb
})

const db = (over = {}) => {
    window.firestoreDb = {
        isEnabled: () => true,
        getFromServer: vi.fn(async (_t, _y, ids) => new Map(ids.map(id => [id, docs.get(id) || null]))),
        batchSave: vi.fn(async (_t, _y, list) => { list.forEach(l => docs.set(l.id, { ...l, updatedAt: at(9) })); return true }),
        delete: vi.fn(async (_t, _y, id) => docs.delete(id)),
        ...over
    }
    return window.firestoreDb
}
const seedUp = (...ids) => {
    m.sampleLogs = ids.map(id => ({ id, receptionNumber: '1', isComplete: false }))
    localStorage.setItem(KEY, JSON.stringify(m.sampleLogs))
    m._enqueueCloud('2026', m.sampleLogs)
}
/** 올린 적 있는 접수를 지워 둔 상태 */
const seedDel = (...ids) => {
    ids.forEach(id => docs.set(id, { id, updatedAt: at(1) }))
    localStorage.setItem(KEY, '[]')
    m._enqueueCloud('2026', [], ids.map(id => ({ id, op: 'del', base: at(1) })))
}

describe('토양 _flushCloud', () => {
    it('Firebase 가 꺼져 있으면 호출하지 않고 보류로 남긴다', async () => {
        const d = db({ isEnabled: () => false })
        seedUp('A')
        await m._flushCloud()
        expect(d.getFromServer).not.toHaveBeenCalled()
        expect(pending()).toEqual(['A'])
    })

    it('보류가 없으면 아무것도 호출하지 않는다', async () => {
        const d = db()
        await m._flushCloud()
        expect(d.getFromServer).not.toHaveBeenCalled()
        expect(m._handleCloudSyncFailure).not.toHaveBeenCalled()
    })

    it('동시에 두 번 불러도 업로드가 겹치지 않고, 두 번째는 남은 것만 본다', async () => {
        let active = 0
        let maxActive = 0
        const d = db()
        const save = d.batchSave
        d.batchSave = vi.fn(async (...args) => {
            maxActive = Math.max(maxActive, ++active)
            await new Promise(r => setTimeout(r, 5))
            active--
            return save(...args)
        })
        seedUp('A')
        await Promise.all([m._flushCloud(), m._flushCloud()])
        expect(maxActive).toBe(1)
        expect(d.batchSave).toHaveBeenCalledTimes(1)
        expect(pending()).toEqual([])
    })

    it.each([
        ['거부', () => Promise.reject(new Error('network'))],
        ['false', () => Promise.resolve(false)],
    ])('업로드가 %s 로 끝나면 보류로 남기고 알린 뒤, 다음 호출이 다시 올린다', async (_name, fail) => {
        const d = db({ batchSave: vi.fn(fail) })
        seedUp('A')
        await m._flushCloud()
        expect(pending()).toEqual(['A'])
        expect(m._handleCloudSyncFailure).toHaveBeenCalled()
        await m._flushCloud()
        expect(d.batchSave).toHaveBeenCalledTimes(2)
    })

    it('일부 삭제가 실패하면 실패한 것만 남기고, 온라인 복귀가 그것만 다시 지운다', async () => {
        const d = db({ delete: vi.fn(async (_t, _y, id) => id !== 'BAD') })
        seedDel('GOOD', 'BAD')
        await m._flushCloud()
        expect(pending()).toEqual(['BAD'])
        expect(m._handleCloudSyncFailure).toHaveBeenCalled()
        d.delete = vi.fn(async () => true)
        window.dispatchEvent(new Event('online'))
        await vi.waitFor(() => expect(pending()).toEqual([]))
        expect(d.delete.mock.calls.map(c => c[2])).toEqual(['BAD'])
    })
})
