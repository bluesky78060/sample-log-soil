import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { createFakeFirestore, createPc, settle, stubs } from './helpers/fake-firestore.js'

// SLS-1-339: 동기화를 켠 PC 여러 대 — 다른 PC 의 수정이 되돌아가거나 삭제가 되살아나지 않는다.
// 실제 firestore-db.js·sync-utils.js 를 가짜 Firestore 위에서 돌린다. PC 는 저장소(localStorage)로 구분한다.

const YEAR = '2026'
const KEY = `compostSampleLogs_${YEAR}`
const COL = `compostSamples_${YEAR}`
const SOIL_KEY = `soilSampleLogs_${YEAR}`
const SOIL_COL = `soilSamples_${YEAR}`

let realDb, SyncUtils, fake, A, B, open
const originalStorage = global.localStorage

beforeAll(async () => {
    await import('../../src/shared/sync-utils.js')
    SyncUtils = window.SyncUtils
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/firestore-db.js')
    realDb = window.firestoreDb
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/shared/compost-results-store.js')
    await import('../../src/compost-analysis/compost-analysis-script.js')
})
beforeEach(() => {
    fake = createFakeFirestore()
    window.firestoreDb = realDb
    window.SyncUtils = SyncUtils
    window.firebaseConfig = { isEnabled: () => true, getDb: () => fake.db }
    A = createPc()
    B = createPc()
    open = []
    use(A)
})
afterEach(() => {
    open.forEach(m => m.destroy())
    vi.restoreAllMocks()
    delete window.firebaseInitialized
    delete window.firestoreInitialized
    window.firebaseConfig = { isEnabled: () => false }
    window.firestoreDb = { isEnabled: () => false }
    window.SyncUtils = undefined
    global.localStorage = originalStorage
})

const use = (pc) => { global.localStorage = pc.localStorage }
const rec = (id, over = {}) => ({
    id, receptionNumber: id.replace(/\D/g, '') || '1', name: `가명${id}`, isComplete: false,
    createdAt: '2026-05-01T00:00:00.000Z', updatedAt: '2026-05-01T00:00:00.000Z', ...over,
})
function compost() {
    const m = new window.BaseSampleManager({ moduleKey: 'compost', moduleName: '퇴비', storageKey: 'compostSampleLogs' })
    m.selectedYear = YEAR
    Object.assign(m, stubs(), { migrateCompletedField: (logs) => logs })
    open.push(m)
    return m
}
function soil() {
    const m = new window.SoilSampleManager()
    m.selectedYear = YEAR
    Object.assign(m, stubs(), { autoSaveToFile: vi.fn(), cancelEditMode: vi.fn() })
    open.push(m)
    return m
}
/** pc 에서 화면을 열어 연도를 읽는다 */
async function start(pc, make = compost) {
    use(pc)
    const m = make()
    await m.loadYearData(YEAR)
    await settle()
    return m
}
const add = (m, r) => { const c = m.beginLogChange(); m.sampleLogs.push(r); return m.commitLogChange(c) }
const edit = (m, id, patch, at = new Date(fake.now).toISOString()) => {
    const c = m.beginLogChange()
    m.sampleLogs = m.sampleLogs.map(l => (l.id === id ? { ...l, ...patch, updatedAt: at } : l))
    return m.commitLogChange(c)
}
const names = (m) => Object.fromEntries(m.sampleLogs.map(l => [l.id, l.name]))
const toasts = (m) => m.showToast.mock.calls.map(c => c[0]).join('\n')
const reload = async (m) => { m._firebaseCache.clear(); await m.loadYearData(YEAR); await settle() }
const pendingKeys = (pc) => pc.keys().filter(k => k.includes('CloudPending'))
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

describe('업로드 대상 — 고친 접수만', () => {
    it('다른 PC 가 고친 접수를, 무관한 접수의 저장이 옛 값으로 되돌리지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        const b = await start(B)
        edit(b, 'c1', { name: 'B가고침' })
        await settle()
        use(A)
        edit(a, 'c2', { name: 'A가고침' })
        await settle()
        expect(fake.doc(COL, 'c1').name).toBe('B가고침')
        expect(fake.doc(COL, 'c2').name).toBe('A가고침')
        await reload(a)
        expect(names(a)).toEqual({ c1: 'B가고침', c2: 'A가고침' })
    })

    it('분석 창이 대장에 쓴 함수율은, 접수 창이 다른 접수를 고칠 때 함께 올라가고 다시 읽어도 남는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        const page = new window.CompostAnalysisPage()
        page.year = YEAR
        page.cloudPc = true
        page.dirty = { c1: { moisture: '55' } }
        expect(page.writeBackToLogs()).toBe(true)
        edit(a, 'c2', { name: '고침' })
        await settle()
        expect(fake.doc(COL, 'c1').moisture).toBe('55')
        await reload(a)
        expect(a.sampleLogs.find(l => l.id === 'c1').moisture).toBe('55')
    })
})

describe('삭제', () => {
    it('실패한 삭제는 화면을 다시 열어도 되살아나지 않고, 다음에 클라우드에서도 지워진다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        fake.down = true
        await a.deleteSample('c1')
        await settle()
        fake.down = false
        const again = await start(A)
        expect(Object.keys(names(again))).toEqual(['c2'])
        expect(fake.ids(COL)).toEqual(['c2'])
    })

    it('삭제한 접수를 JSON 으로 되살리면 다시 올라가고, 다음 로드에서 지워지지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        const backup = JSON.parse(JSON.stringify(a.sampleLogs.find(l => l.id === 'c1')))
        await a.deleteSample('c1')
        await settle()
        expect(fake.ids(COL)).toEqual(['c2'])
        fake.down = true   // 되살릴 때 끊겨 있어도
        add(a, backup)
        await settle()
        fake.down = false
        const again = await start(A)
        expect(Object.keys(names(again)).sort()).toEqual(['c1', 'c2'])
        expect(fake.ids(COL)).toEqual(['c1', 'c2'])
    })

    it('다른 PC 가 그새 고친 접수의 삭제는 취소하고 번호를 알린다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        const b = await start(B)
        edit(b, 'c1', { name: 'B가고침' })
        await settle()
        use(A)
        await a.deleteSample('c1')
        await settle()
        expect(fake.doc(COL, 'c1')?.name).toBe('B가고침')
        expect(names(a)).toEqual({ c1: 'B가고침' })
        expect(toasts(a)).toMatch(/다른 PC.*1번.*지우지 않았습니다/s)
    })

    it('등록 → 업로드 → 즉시 삭제: 충돌 없이 지워진다', async () => {
        fake.serverWrite(COL, 'c9', rec('c9'))
        const a = await start(A)
        add(a, rec('c1'))
        await settle()
        expect(fake.ids(COL)).toEqual(['c1', 'c9'])
        await a.deleteSample('c1')
        await settle()
        expect(fake.ids(COL)).toEqual(['c9'])
        expect(toasts(a)).not.toContain('다른 PC')
        await reload(a)
        expect(Object.keys(names(a))).toEqual(['c9'])
    })

    it('조회가 끝나기 전에 지운 접수는 조회 결과로 되살아나지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        a._firebaseCache.clear()
        fake.beforeListReturn = async () => { await a.deleteSample('c1'); await settle() }
        await a.loadYearData(YEAR)
        await settle()
        expect(Object.keys(names(a))).toEqual(['c2'])
        expect(fake.ids(COL)).toEqual(['c2'])
    })

    it('「대체」 가져오기는 빠진 접수를 클라우드에서 지우지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        const a = await start(A)
        const c = a.beginLogChange()
        a.sampleLogs = [rec('c3')]
        expect(a.commitLogChange(c, { replace: true })).toBe(true)
        await settle()
        expect(fake.ids(COL)).toEqual(['c1', 'c2', 'c3'])
    })

    it('토양: 삭제 재시도가 무관한 레코드를 올리지 않는다', async () => {
        fake.serverWrite(SOIL_COL, 's1', rec('s1'))
        fake.serverWrite(SOIL_COL, 's2', rec('s2'))
        const a = await start(A, soil)
        fake.down = true
        await a.deleteSample('s1')
        await settle()
        fake.down = false
        fake.writes.length = 0
        window.dispatchEvent(new Event('online'))
        await settle()
        expect(fake.writes).toEqual([`-${SOIL_COL}/s1`])
    })
})

describe('수정', () => {
    it('수정 → 업로드 → 재수정(이 PC 시계가 1분 느림): 충돌 없이 마지막 수정이 남는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        const slow = () => new Date(fake.now - 60000).toISOString()
        edit(a, 'c1', { name: '첫수정' }, slow())
        await settle()
        edit(a, 'c1', { name: '둘째수정' }, slow())
        await settle()
        expect(fake.doc(COL, 'c1').name).toBe('둘째수정')
        expect(toasts(a)).not.toContain('다른 PC')
        await reload(a)
        expect(names(a)).toEqual({ c1: '둘째수정' })
    })

    it('업로드 중에 다시 고치면 충돌 없이 마지막 수정이 올라간다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        const gate = deferred()
        fake.gate = gate.promise
        const slow = () => new Date(fake.now - 60000).toISOString()
        edit(a, 'c1', { name: '첫수정' }, slow())
        await settle()
        edit(a, 'c1', { name: '둘째수정' }, slow())
        await settle()
        fake.gate = null
        gate.resolve()
        await settle()
        expect(fake.doc(COL, 'c1').name).toBe('둘째수정')
        expect(toasts(a)).not.toContain('다른 PC')
        await reload(a)
        expect(names(a)).toEqual({ c1: '둘째수정' })
    })

    it('오프라인 수정은 시계가 느려도 다른 PC 가 안 고쳤으면 올라간다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        fake.down = true
        edit(a, 'c1', { name: '오프라인수정' }, '2026-05-02T00:00:00.000Z')
        await settle()
        fake.down = false
        const again = await start(A)
        expect(names(again)).toEqual({ c1: '오프라인수정' })
        expect(fake.doc(COL, 'c1').name).toBe('오프라인수정')
    })

    it('오프라인 수정과 다른 PC 의 수정이 엇갈리면 클라우드 쪽을 남기고 번호를 알린다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        const b = await start(B)
        use(A)
        fake.down = true
        edit(a, 'c1', { name: 'A오프라인' }, '2027-01-01T00:00:00.000Z')   // 시계가 앞선 PC
        await settle()
        fake.down = false
        use(B)
        edit(b, 'c1', { name: 'B가고침' })
        await settle()
        const again = await start(A)
        expect(fake.doc(COL, 'c1').name).toBe('B가고침')
        expect(names(again)).toEqual({ c1: 'B가고침' })
        expect(toasts(again)).toMatch(/다른 PC.*1번/s)
    })

    it('시계가 앞선 PC 도 올린 뒤에는 다른 PC 의 새 수정을 받는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        edit(a, 'c1', { name: 'A가고침' }, '2027-01-01T00:00:00.000Z')
        await settle()
        const b = await start(B)
        edit(b, 'c1', { name: 'B가고침' })
        await settle()
        use(A)
        await reload(a)
        expect(names(a)).toEqual({ c1: 'B가고침' })
    })

    it('올린 직후 확인 조회가 실패해도 다음 수정이 충돌로 버려지지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        fake.afterCommit = () => { fake.down = true }
        edit(a, 'c1', { name: '첫수정' })
        await settle()
        fake.down = false
        edit(a, 'c1', { name: '둘째수정' }, new Date(fake.now + 5000).toISOString())
        await settle()
        expect(fake.doc(COL, 'c1').name).toBe('둘째수정')
        expect(toasts(a)).not.toContain('다른 PC')
    })

    it('조회가 끝나기 전에 등록·업로드한 접수를 「서버에서 지워졌다」로 보지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const a = await start(A)
        a._firebaseCache.clear()
        fake.beforeListReturn = async () => { add(a, rec('c2')); await settle() }
        await a.loadYearData(YEAR)
        await settle()
        expect(Object.keys(names(a)).sort()).toEqual(['c1', 'c2'])
    })
})

describe('올린 표시', () => {
    it('이 PC 가 등록해 올린 접수를 다른 PC 가 지우면 여기서도 지워진다', async () => {
        fake.serverWrite(COL, 'c9', rec('c9'))
        const a = await start(A)
        add(a, rec('c1'))
        await settle()
        const b = await start(B)
        await b.deleteSample('c1')
        await settle()
        use(A)
        await reload(a)
        expect(Object.keys(names(a))).toEqual(['c9'])
        expect(fake.ids(COL)).toEqual(['c9'])
    })

    it('cloudAt 은 클라우드 문서에 올리지 않는다', async () => {
        const a = await start(A)
        add(a, rec('c1'))
        await settle()
        edit(a, 'c1', { name: '고침' })
        await settle()
        expect(A.read(KEY)[0].cloudAt).toBeTruthy()
        expect('cloudAt' in fake.doc(COL, 'c1')).toBe(false)
    })

    it('마이그레이션의 둘째 묶음이 실패하면 실패로 알리고, 올라간 접수에만 표시한다', async () => {
        const logs = Array.from({ length: 451 }, (_, i) => rec(`c${i + 1}`))
        localStorage.setItem(KEY, JSON.stringify(logs))
        fake.failCommitAt = 1
        const r = await window.firestoreDb.migrate('compost', Number(YEAR), KEY)
        expect(r).toMatchObject({ success: false, count: 450 })
        const rows = A.read(KEY)
        expect(rows).toHaveLength(451)
        expect(rows.filter(l => l.syncedAt)).toHaveLength(450)
        expect(rows[450].syncedAt).toBeUndefined()
    })
})

describe('업그레이드 직후 (cloudAt 없는 옛 사본)', () => {
    const X = { seconds: 1780000000, nanoseconds: 0 }

    it('기본값만 채워진 사본은 올리지 않고 그대로 둔다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        const at = fake.doc(COL, 'c1').updatedAt
        localStorage.setItem(KEY, JSON.stringify([rec('c1', { moisture: '55', updatedAt: at, syncedAt: at })]))
        fake.writes.length = 0
        const a = await start(A)
        await reload(a)
        expect(fake.writes).toEqual([])
        expect(a.sampleLogs[0].moisture).toBe('55')
    })

    it('클라우드보다 나중에 고친 사본은 올린다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        localStorage.setItem(KEY, JSON.stringify([rec('c1', { name: '못올린수정', syncedAt: X, updatedAt: '2026-09-01T00:00:00.000Z' })]))
        const a = await start(A)
        expect(names(a)).toEqual({ c1: '못올린수정' })
        expect(fake.doc(COL, 'c1').name).toBe('못올린수정')
    })

    it('캐시 읽기에서 안 보이는 접수를 다시 올리지 않는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        localStorage.setItem(KEY, JSON.stringify([rec('c1', { syncedAt: X }), rec('c2', { syncedAt: X })]))
        fake.writes.length = 0
        fake.fromCache = true
        const a = await start(A)
        expect(Object.keys(names(a)).sort()).toEqual(['c1', 'c2'])
        expect(fake.writes).toEqual([])
    })
})

describe('오프라인으로 시작한 창', () => {
    function offlineStart() {
        let enabled = false
        localStorage.setItem('firebase_config', JSON.stringify({ apiKey: 'k', projectId: 'p' }))
        fake.down = true
        window.firebaseConfig = {
            isEnabled: () => enabled,
            initialize: async () => { enabled = !fake.down; return enabled },
            getDb: () => fake.db,
        }
    }

    it('등록·삭제가 연결된 뒤 올라가고, 다른 PC 의 접수도 받는다', async () => {
        fake.serverWrite(COL, 'c1', rec('c1'))
        fake.serverWrite(COL, 'c2', rec('c2'))
        await start(A)
        offlineStart()
        const a = compost()
        for (const fn of ['initUI', 'syncYearSelects', 'setupEventListeners', 'setupTypeSpecificEvents', 'handleHashChange']) a[fn] = () => {}
        a.getCurrentYear = () => Number(YEAR)
        await a.init()
        a.sampleLogs.length && await a.deleteSample('c1')
        add(a, rec('c3'))
        await settle()
        fake.serverWrite(COL, 'c4', rec('c4'))
        fake.down = false
        window.dispatchEvent(new Event('online'))
        await settle()
        expect(fake.ids(COL)).toEqual(['c2', 'c3', 'c4'])
        expect(Object.keys(names(a)).sort()).toEqual(['c2', 'c3', 'c4'])
        expect(pendingKeys(A)).toEqual([])
    })
})

describe('클라우드를 쓰지 않는 PC', () => {
    it('보류함 키도, 레코드의 새 필드도 생기지 않고 syncedAt 도 건드리지 않는다', async () => {
        window.firebaseConfig = { isEnabled: () => false }
        localStorage.setItem(KEY, JSON.stringify([rec('c1', { syncedAt: 1 }), rec('c2')]))
        const a = compost()
        await a.loadYearData(YEAR)
        edit(a, 'c1', { name: '고침' })
        await a.deleteSample('c2')
        const page = new window.CompostAnalysisPage()
        page.year = YEAR
        page.dirty = { c1: { moisture: '55' } }
        const before = A.read(KEY)[0].updatedAt
        page.writeBackToLogs()
        await settle()
        expect(A.keys()).toEqual([KEY])
        expect(A.read(KEY)).toEqual([rec('c1', { syncedAt: 1, name: '고침', moisture: '55', updatedAt: before })])
    })
})

describe('토양 — 빠진 작물 분할 필드', () => {
    it('분할을 푼 레코드를 올리면 클라우드의 옛 cropIndex·cropSplitCount 가 비고, 다시 받아도 고친 것으로 보지 않는다', async () => {
        fake.serverWrite(SOIL_COL, 's1', rec('s1', { cropIndex: 2, cropSplitCount: 3, sampleBundleId: '' }))
        const a = await start(A, soil)
        const c = a.beginLogChange()
        a.sampleLogs = a.sampleLogs.map(l => { const n = { ...l, updatedAt: new Date(fake.now).toISOString() }; delete n.cropIndex; delete n.cropSplitCount; return n })
        expect(a.commitLogChange(c)).toBe(true)
        await settle()
        expect(fake.doc(SOIL_COL, 's1')).toMatchObject({ cropIndex: null, cropSplitCount: null })
        const body = window.BaseSampleManager._body
        expect(body({ id: 1, cropIndex: null, cropSplitCount: null })).toBe(body({ id: 1 }))
        expect('cropSplitCount' in A.read(SOIL_KEY)[0]).toBe(false)
    })
})
