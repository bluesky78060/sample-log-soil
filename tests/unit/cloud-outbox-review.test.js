import { describe, it, expect, beforeAll, beforeEach } from 'vitest'
import { createFakeFirestore, createPc } from './helpers/fake-firestore.js'
import { enqueue, readOutbox, flushOutbox, forgetOldProject } from '../../src/shared/cloud-outbox.js'

// SLS-1-339 리뷰 지적 — 보류함 모듈을 직접 돌린다
const KEY = 'compostSampleLogs_2026'
const COL = 'compostSamples_2026'
let fake, pc, realDb
const originalStorage = global.localStorage

beforeAll(async () => {
    await import('../../src/shared/firestore-db.js')
    realDb = window.firestoreDb
})
beforeEach(() => {
    fake = createFakeFirestore()
    pc = createPc()
    global.localStorage = pc.localStorage
    window.firebaseConfig = { isEnabled: () => true, getDb: () => fake.db }
    window.firestoreDb = { ...realDb, isEnabled: () => true }
    return () => { global.localStorage = originalStorage }
})

const rec = (id, over = {}) => ({ id, receptionNumber: '1', name: '처음', updatedAt: '2026-05-01T00:00:00.000Z', ...over })
const write = (logs) => localStorage.setItem(KEY, JSON.stringify(logs))
const flush = () => flushOutbox('compost', 'compostSampleLogs', (l) => { const { cloudAt, syncedAt, ...rest } = l; return rest })
const edit = (name, updatedAt) => {
    const [l] = pc.read(KEY)
    delete l.syncedAt
    write([{ ...l, name, updatedAt: updatedAt || l.updatedAt }])
}

/** 클라우드에 올라가 표시까지 받은 c1 */
async function synced() {
    write([rec('c1')])
    enqueue('compost', 2026, [{ id: 'c1', op: 'up' }])
    await flush()
}

describe('확인 조회를 못 한 업로드', () => {
    async function uploadedButUnconfirmed(name, at) {
        await synced()
        edit(name, at)
        enqueue('compost', 2026, [{ id: 'c1', op: 'up', base: pc.read(KEY)[0].cloudAt }])
        const real = window.firestoreDb.getFromServer
        let calls = 0
        window.firestoreDb.getFromServer = (...a) => (++calls === 2 ? Promise.resolve(null) : real(...a))
        await flush()
        window.firestoreDb.getFromServer = real
    }

    it('그 뒤 다른 PC 가 고쳤으면 재시도가 덮지 않는다', async () => {
        await uploadedButUnconfirmed('A수정', '2100-01-01T00:00:00.000Z')   // A 의 시계가 앞섬
        fake.serverWrite(COL, 'c1', rec('c1', { name: 'B수정', updatedAt: '2000-01-01T00:00:00.000Z' }))
        const r = await flush()
        expect(fake.doc(COL, 'c1').name).toBe('B수정')
        expect(r.kept).toEqual(['1'])
    })

    it('자기 업로드를 다른 PC 의 수정으로 보지 않는다', async () => {
        await uploadedButUnconfirmed('A1')
        edit('A2')
        enqueue('compost', 2026, [{ id: 'c1', op: 'up', base: pc.read(KEY)[0].cloudAt }])
        const r = await flush()
        expect(r.kept).toEqual([])
        expect(fake.doc(COL, 'c1').name).toBe('A2')
    })
})

it('업로드 중 재수정의 보류함 쓰기가 실패해도 그 수정에 「올림」 표시를 붙이지 않는다', async () => {
    write([rec('c1')])
    enqueue('compost', 2026, [{ id: 'c1', op: 'up' }])
    fake.afterCommit = () => edit('둘째')
    await flush()
    const [l] = pc.read(KEY)
    expect(l.name).toBe('둘째')
    expect(l.syncedAt).toBeUndefined()
})

it('서버 시각이 없는 문서도 지워진다', async () => {
    fake.put(COL, 'c1', rec('c1'))
    write([])
    enqueue('compost', 2026, [{ id: 'c1', op: 'del' }])
    const r = await flush()
    expect(fake.doc(COL, 'c1')).toBeUndefined()
    expect(r.restored).toEqual([])
    expect(readOutbox('compost', 2026)).toEqual({})
})

it('Firebase 프로젝트가 바뀌면 옛 프로젝트의 표시와 보류분을 버린다 (접수는 남긴다)', async () => {
    forgetOldProject('old', ['soilSampleLogs', 'compostSampleLogs'])
    await synced()
    enqueue('compost', 2026, [{ id: 'x', op: 'del' }])
    forgetOldProject('old', ['soilSampleLogs', 'compostSampleLogs'])
    expect(pc.read(KEY)[0].syncedAt).toBeDefined()

    forgetOldProject('new', ['soilSampleLogs', 'compostSampleLogs'])
    const [l] = pc.read(KEY)
    expect(l.name).toBe('처음')
    expect(l).not.toHaveProperty('syncedAt')
    expect(l).not.toHaveProperty('cloudAt')
    expect(readOutbox('compost', 2026)).toEqual({})
})

it('많이 올릴 때는 보낸 사본을 적지 않는다 (저장 공간이 두 배가 된다)', async () => {
    const logs = Array.from({ length: 101 }, (_, i) => rec(`c${i}`))
    write(logs)
    enqueue('compost', 2026, logs.map(l => ({ id: l.id, op: 'up' })))
    let pending
    fake.afterCommit = () => { pending = readOutbox('compost', 2026) }
    await flush()
    expect(Object.values(pending).some(i => i.sent)).toBe(false)
})

it('확인을 못 한 뒤 다음 업로드까지 실패해도 내 수정을 버리지 않는다', async () => {
    await synced()
    edit('A1')
    enqueue('compost', 2026, [{ id: 'c1', op: 'up', base: pc.read(KEY)[0].cloudAt }])
    const real = window.firestoreDb.getFromServer
    let calls = 0
    window.firestoreDb.getFromServer = (...a) => (++calls === 2 ? Promise.resolve(null) : real(...a))
    await flush()
    window.firestoreDb.getFromServer = real

    edit('A2')
    enqueue('compost', 2026, [{ id: 'c1', op: 'up', base: pc.read(KEY)[0].cloudAt }])
    fake.failCommitAt = fake.commits
    await flush()
    const r = await flush()
    expect(r.kept).toEqual([])
    expect(fake.doc(COL, 'c1').name).toBe('A2')
})
