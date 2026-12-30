import { vi } from 'vitest'

/** Firestore compat 흉내. 서버 시각은 쓸 때마다 1초씩 간다 — 실제 firestore-db.js 를 그 위에서 돌린다 */
export function createFakeFirestore(startMs = Date.parse('2026-06-01T00:00:00Z')) {
    const cols = new Map()
    const col = (name) => cols.get(name) || cols.set(name, new Map()).get(name)
    const fake = {
        now: startMs, down: false, writes: [], commits: 0, failCommitAt: -1,
        gate: null,            // 있으면 commit 이 이 promise 를 기다린다 (업로드 중)
        afterCommit: null,     // commit 직후 한 번
        beforeListReturn: null, // 전체 조회가 목록을 뜬 뒤 돌려주기 전 한 번
        fromCache: false,
        doc: (name, id) => col(name).get(id),
        ids: (name) => [...col(name).keys()].sort(),
    }
    const stamp = () => {
        fake.now += 1000
        return { seconds: Math.floor(fake.now / 1000), nanoseconds: 123000000 }
    }
    const isServerTime = (v) => !!v && typeof v === 'object' && typeof v.isEqual === 'function'
    const alive = () => { if (fake.down) throw Object.assign(new Error('unavailable'), { code: 'unavailable' }) }
    const put = (name, id, data) => {
        const at = stamp()
        const next = { ...(col(name).get(id) || {}) }
        for (const [k, v] of Object.entries(data)) {
            if (v === undefined) throw new Error(`undefined 필드: ${k}`)
            next[k] = isServerTime(v) ? at : JSON.parse(JSON.stringify(v))
        }
        col(name).set(id, next)
        fake.writes.push(`${name}/${id}`)
    }
    fake.put = put      // 옛 버전 PC 등 밖에서 쓴 문서
    fake.serverWrite = (name, id, data) => {
        put(name, id, { ...data, id })
        const d = col(name).get(id)
        d.updatedAt = d.syncedAt = stamp()
    }
    const snap = (name, id) => {
        const d = col(name).get(id)
        return { id, exists: !!d, data: () => (d ? JSON.parse(JSON.stringify(d)) : undefined), ref: ref(name, id) }
    }
    const list = (docs) => ({ metadata: { fromCache: fake.fromCache }, empty: docs.length === 0, size: docs.length, forEach: (f) => docs.forEach(f) })
    const ref = (name, id) => ({
        name, id,
        get: async () => { alive(); return snap(name, id) },
        set: async (data) => { alive(); put(name, id, data) },
        delete: async () => { alive(); col(name).delete(id); fake.writes.push(`-${name}/${id}`) },
    })
    fake.db = {
        collection: (name) => ({
            doc: (id) => ref(name, id),
            get: async () => {
                alive()
                const docs = [...col(name).keys()].map(id => snap(name, id)).map(s => { const d = s.data(); return { id: s.id, data: () => d } })
                const hook = fake.beforeListReturn
                fake.beforeListReturn = null
                if (hook) await hook()
                return list(docs)
            },
            where: (field, _op, value) => ({
                get: async () => {
                    alive()
                    return list([...col(name).keys()].filter(id => col(name).get(id)[field] === value).map(id => snap(name, id)))
                },
            }),
        }),
        batch: () => {
            const ops = []
            return {
                set: (r, data) => ops.push([r, data]),
                commit: async () => {
                    if (fake.gate) await fake.gate
                    alive()
                    if (fake.commits++ === fake.failCommitAt) throw new Error('commit 실패(시험)')
                    ops.forEach(([r, data]) => put(r.name, r.id, data))
                    const hook = fake.afterCommit
                    fake.afterCommit = null
                    if (hook) hook()
                },
            }
        },
    }
    return fake
}

/** 저장소를 따로 가진 PC. use() 로 갈아 끼운다 */
export function createPc() {
    const map = new Map()
    return {
        localStorage: {
            getItem: (k) => (map.has(k) ? map.get(k) : null),
            setItem: (k, v) => { map.set(k, String(v)) },
            removeItem: (k) => { map.delete(k) },
            clear: () => map.clear(),
            get length() { return map.size },
            key: (i) => [...map.keys()][i] ?? null,
        },
        keys: () => [...map.keys()],
        read: (k) => JSON.parse(map.get(k) || '[]'),
    }
}

export const settle = async () => { for (let i = 0; i < 30; i++) await new Promise(r => setTimeout(r, 0)) }

export const stubs = () => ({
    showToast: vi.fn(), log: () => {}, triggerAutoSave: vi.fn(), updateRecordCount: vi.fn(),
    filterAndRenderLogs: vi.fn(), FileAPI: null,
})
