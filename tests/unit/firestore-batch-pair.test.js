import { describe, it, expect, beforeAll, beforeEach } from 'vitest'

// SLS-1-324 코드리뷰 MAJOR-3: batchSave는 450건마다 따로 commit 한다.
//   기존 449건 + 함께 접수한 2건이면 퇴비는 첫 묶음의 450번째, 액비는 둘째 묶음에 들어가
//   둘째 commit만 실패하면 클라우드에 퇴비만 남는다. 같은 pairId 는 한 묶음에 들어가야 한다.

let batches
let failBatchIndex

function installFakeDb() {
    batches = []
    window.firebaseConfig = {
        isEnabled: () => true,
        getDb: () => ({
            collection: () => ({ doc: (id) => ({ id }) }),
            batch: () => {
                const b = {
                    ids: [],
                    committed: false,
                    set(ref) { this.ids.push(ref.id) },
                    async commit() {
                        if (batches.indexOf(b) === failBatchIndex) throw new Error('commit 실패(시험)')
                        b.committed = true
                    },
                }
                batches.push(b)
                return b
            },
        }),
    }
}

const docs = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `d${from + i}`, receptionNumber: String(from + i + 1) }))

beforeAll(async () => {
    await import('../../src/shared/firestore-db.js')
})

beforeEach(() => {
    failBatchIndex = -1
    installFakeDb()
})

describe('batchSave 청크 — 같은 pairId 는 한 묶음', () => {
    it('기존 449건 + 쌍: 쌍이 둘째 묶음으로 함께 간다(첫 묶음 449건)', async () => {
        const all = [...docs(449), { id: 'pc', pairId: 'p1' }, { id: 'pl', pairId: 'p1' }]
        expect(await window.firestoreDb.batchSave('compost', 2026, all)).toBe(true)
        const where = (id) => batches.findIndex(b => b.ids.includes(id))
        expect(where('pc')).toBe(where('pl'))
        expect(batches.flatMap(b => b.ids).sort()).toEqual(all.map(d => d.id).sort())   // 한 건도 빠지거나 겹치지 않는다
        expect(batches.every(b => b.ids.length <= 450)).toBe(true)
    })

    it('둘째 묶음 commit 이 실패해도 클라우드에는 쌍이 둘 다 없거나 둘 다 있다', async () => {
        failBatchIndex = 1
        const all = [...docs(449), { id: 'pc', pairId: 'p1' }, { id: 'pl', pairId: 'p1' }]
        expect(await window.firestoreDb.batchSave('compost', 2026, all)).toBe(false)
        const saved = new Set(batches.filter(b => b.committed).flatMap(b => b.ids))
        expect(saved.has('pc')).toBe(saved.has('pl'))
    })

    it('쌍이 떨어져 있어도(다시 불러와 순서가 섞여도) 같은 묶음이다', async () => {
        const all = [{ id: 'pc', pairId: 'p1' }, ...docs(449), { id: 'pl', pairId: 'p1' }]
        await window.firestoreDb.batchSave('compost', 2026, all)
        const where = (id) => batches.findIndex(b => b.ids.includes(id))
        expect(where('pc')).toBe(where('pl'))
        expect(batches.flatMap(b => b.ids)).toHaveLength(451)
    })

    it('pairId 가 없는 문서는 기존과 똑같이 450건씩 순서대로 자른다', async () => {
        await window.firestoreDb.batchSave('soil', 2026, docs(1000))
        expect(batches.map(b => b.ids.length)).toEqual([450, 450, 100])
        expect(batches[0].ids[0]).toBe('d0')
        expect(batches[1].ids[0]).toBe('d450')
        expect(batches[2].ids[99]).toBe('d999')
    })
})
