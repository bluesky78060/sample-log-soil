import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'

// SLS-1-325: ID 없는 옛 접수의 id는 읽을 때 메모리에서만 붙고, 이 창의 다음 저장과 함께 저장소에 들어간다.
// 그 전에 저장소가 바뀌면(다른 창이 먼저 저장) 합치지 않고 저장을 거부한 뒤 다시 읽는다.
// 읽는 자리에서 id를 쓰지 않는다 — 읽기만 한 창이 다른 창의 저장을 덮던 결함(3차 리뷰 MAJOR 1)의 회귀 가드.

let realFirestoreDb
beforeAll(async () => {
    await import('../../src/shared/sync-utils.js')
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/firestore-db.js')
    realFirestoreDb = window.firestoreDb
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/soil/soil-script.js')
})
beforeEach(() => {
    localStorage.clear()
    vi.restoreAllMocks()
    window.firestoreDb = realFirestoreDb   // cloud()가 가짜로 바꾼다
    delete window.firebaseConfig
})

const KEY = 'compostSampleLogs_2026'
const SOIL_KEY = 'soilSampleLogs_2026'
const legacy = [{ receptionNumber: '1', name: '옛접수', isComplete: false }, { receptionNumber: '2', name: '옛접수2', isComplete: false }]
const stubs = () => ({ showToast: vi.fn(), log: () => {}, triggerAutoSave: vi.fn(), updateRecordCount: vi.fn(),
    filterAndRenderLogs: vi.fn(), onAfterSave: vi.fn() })

/** 지금 저장소 값을 읽은 창 (퇴비 = base 저장 경로) */
function openWindow() {
    const m = new window.BaseSampleManager({ moduleKey: 'compost', moduleName: '퇴비', storageKey: 'compostSampleLogs' })
    m.selectedYear = '2026'
    Object.assign(m, stubs(), { migrateCompletedField: (logs) => logs })
    m.sampleLogs = m._readStoredLogs(KEY)
    return m
}
function openSoilWindow() {
    const m = new window.SoilSampleManager()
    m.selectedYear = '2026'
    Object.assign(m, stubs(), { autoSaveToFile: vi.fn() })
    m.sampleLogs = m.migrateCompletedField(m._readStoredLogs(SOIL_KEY))
    return m
}
const stored = (key = KEY) => JSON.parse(localStorage.getItem(key) || '[]')
const quota = () => Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
const toasts = (m) => m.showToast.mock.calls.map(c => c[0]).join('\n')
/** n번 접수의 성명을 고쳐 저장한다 (사용자 조작) */
const rename = (m, number, name) => {
    const change = m.beginLogChange()
    m.sampleLogs.find(l => l.receptionNumber === number).name = name
    return m.commitLogChange(change)
}
const cloud = () => {
    const docs = new Map()
    let seconds = 1_800_000_000
    const batchSave = vi.fn((_t, _y, list, onChunk) => {
        list.forEach(d => docs.set(String(d.id), { ...d, updatedAt: { seconds: ++seconds, nanoseconds: 0 } }))
        onChunk?.(list.map(d => String(d.id)))
        return Promise.resolve(true)
    })
    const getFromServer = async (_t, _y, ids) => new Map(ids.map(id => [id, docs.get(id) || null]))
    window.firestoreDb = { isEnabled: () => true, batchSave, getFromServer }
    return { batchSave, list: () => [...docs.values()], uploadedIds: () => batchSave.mock.calls.flatMap(c => c[2]).map(d => String(d.id)) }
}
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 0)) }

describe('읽는 자리에서는 저장소에 쓰지 않는다', () => {
    it('ID 없는 옛 접수를 읽어도 저장소 문자열은 그대로이고, 메모리에만 서로 다른 id가 붙는다', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const before = localStorage.getItem(KEY)
        const setItem = vi.spyOn(localStorage, 'setItem')
        const a = openWindow()
        expect(setItem).not.toHaveBeenCalled()
        expect(localStorage.getItem(KEY)).toBe(before)
        expect(new Set(a.sampleLogs.map(l => l.id)).size).toBe(2)
        expect(a.sampleLogs.every(l => typeof l.id === 'string' && l.id !== '')).toBe(true)
    })

    it('다시 읽기(absorbStoredLogs)도 쓰지 않는다', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = openWindow()
        localStorage.setItem(KEY, JSON.stringify([...legacy, { receptionNumber: '3' }]))
        const before = localStorage.getItem(KEY)
        const setItem = vi.spyOn(localStorage, 'setItem')
        expect(a.absorbStoredLogs()).toBe(true)
        expect(setItem).not.toHaveBeenCalled()
        expect(localStorage.getItem(KEY)).toBe(before)
        expect(a.sampleLogs).toHaveLength(3)
    })

    it('3차 리뷰 MAJOR 1: 읽기만 한 창 B는 그새 성공한 A의 저장을 덮지 않는다', () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0]]))
        const realSet = localStorage.setItem.bind(localStorage)
        let pending = true
        let aSaved = null
        const saveInA = () => { pending = false; aSaved = rename(openWindow(), '1', 'A가 고침') }
        // B가 읽는 도중 쓰려 하면(예전 구현: 「읽은 값 그대로」 비교를 통과한 뒤의 id 쓰기) 그 쓰기 직전에 A의 저장을 끼워 넣는다
        vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (pending && k === KEY) saveInA()
            return realSet(k, v)
        })
        const b = openWindow()
        if (pending) saveInA()   // 읽기가 쓰지 않았다 — A는 그 뒤에 저장한다
        expect(aSaved).toBe(true)
        expect(b.sampleLogs[0].name).toBe('옛접수')
        expect(stored().map(l => l.name)).toEqual(['A가 고침'])
    })
})

describe('두 창이 ID 없는 대장을 읽고 차례로 저장한다', () => {
    function twoWindows() {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = openWindow()
        const b = openWindow()
        expect(b.sampleLogs.map(l => l.id)).not.toEqual(a.sampleLogs.map(l => l.id))
        return { a, b }
    }

    it('먼저 저장한 창(A)은 그대로 저장되고 id가 저장소에 들어간다', () => {
        const { a } = twoWindows()
        expect(rename(a, '1', 'A가 고침')).toBe(true)
        expect(stored().map(l => l.id)).toEqual(a.sampleLogs.map(l => l.id))
        expect(stored().map(l => l.name)).toEqual(['A가 고침', '옛접수2'])
    })

    it('나중 창(B)의 저장은 거부되고 다시 읽는다 — 중복도 유실도 없다', () => {
        const { a, b } = twoWindows()
        expect(rename(a, '1', 'A가 고침')).toBe(true)
        const afterA = localStorage.getItem(KEY)

        expect(rename(b, '2', 'B가 고침')).toBe(false)
        expect(b._lastCommitReason).toBe('legacy')
        expect(localStorage.getItem(KEY)).toBe(afterA)                       // 아무것도 쓰지 않았다
        expect(toasts(b)).toContain('저장하지 않았습니다')
        expect(b.sampleLogs.map(l => [l.id, l.name])).toEqual(stored().map(l => [l.id, l.name]))   // A의 id·수정을 읽어 들였다

        // 다시 시도하면 저장된다 — 이제 두 창이 같은 id를 본다
        expect(rename(b, '2', 'B가 고침')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['A가 고침', 'B가 고침'])
        expect(stored().map(l => l.id)).toEqual(a.sampleLogs.map(l => l.id))
        // A의 다음 저장도 B의 수정을 지우지 않는다
        expect(rename(a, '1', 'A가 또 고침')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['A가 또 고침', 'B가 고침'])
        expect(stored()).toHaveLength(2)
    })

    it('나중 창의 신규 접수도 같다 — 거부 뒤 다시 접수하면 옛 접수는 한 건씩이다', () => {
        const { a, b } = twoWindows()
        expect(rename(a, '1', 'A가 고침')).toBe(true)
        const add = () => {
            const change = b.beginLogChange()
            b.sampleLogs.push({ id: 'new-3', receptionNumber: '3', name: '새접수' })
            return b.commitLogChange(change)
        }
        expect(add()).toBe(false)
        expect(stored().map(l => l.receptionNumber)).toEqual(['1', '2'])
        expect(add()).toBe(true)
        expect(stored().map(l => l.receptionNumber).sort()).toEqual(['1', '2', '3'])
    })

    it('나중 창의 배경 저장도 두 건을 만들지 않고, 다시 읽은 뒤 클라우드로 가지 않는다', async () => {
        const { a, b } = twoWindows()
        expect(rename(a, '1', 'A가 고침')).toBe(true)
        const afterA = localStorage.getItem(KEY)
        const { batchSave } = cloud()
        b.sampleLogs[1].isComplete = true
        await b.saveLogs()
        expect(localStorage.getItem(KEY)).toBe(afterA)
        expect(batchSave).not.toHaveBeenCalled()
        expect(b.sampleLogs.map(l => l.id)).toEqual(a.sampleLogs.map(l => l.id))
        expect(b.filterAndRenderLogs).toHaveBeenCalled()
    })

    it('토양(saveLogs 오버라이드)도 같다', () => {
        localStorage.setItem(SOIL_KEY, JSON.stringify(legacy))
        const a = openSoilWindow()
        const b = openSoilWindow()
        expect(rename(a, '1', 'A가 고침')).toBe(true)
        expect(rename(b, '2', 'B가 고침')).toBe(false)
        expect(rename(b, '2', 'B가 고침')).toBe(true)
        expect(stored(SOIL_KEY).map(l => l.name)).toEqual(['A가 고침', 'B가 고침'])
        expect(stored(SOIL_KEY).map(l => l.id)).toEqual(a.sampleLogs.map(l => l.id))
    })

    it('한 번 저장한 뒤에는 보통의 병합이다 (ID 있는 대장은 거부하지 않는다)', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        expect(rename(openWindow(), '1', '먼저 저장')).toBe(true)   // id가 들어갔다
        const a = openWindow()
        const b = openWindow()
        expect(rename(a, '1', 'A')).toBe(true)
        expect(rename(b, '2', 'B')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['A', 'B'])
    })

    it('ID 있는 대장을 읽은 뒤 다른 창이 ID 없는 값을 직접 썼으면(설정 창 복원 등) 합쳐 쓰면서 id를 준다 — 쓴 문자열에 ID 없는 접수가 남지 않는다', () => {
        localStorage.setItem(KEY, JSON.stringify([{ id: 'k1', receptionNumber: '1', name: '가' }]))
        const a = openWindow()
        localStorage.setItem(KEY, JSON.stringify([{ id: 'k1', receptionNumber: '1', name: '가' }, { receptionNumber: '7', name: '복원된 옛접수' }]))
        expect(rename(a, '1', '고침')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['고침', '복원된 옛접수'])
        expect(stored().every(l => typeof l.id === 'string' && l.id !== '')).toBe(true)
        // 다음 저장은 보통의 병합이다 — 그 접수가 두 건이 되지 않는다
        const b = openWindow()
        expect(rename(b, '7', 'B가 고침')).toBe(true)
        expect(rename(a, '1', '또 고침')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['또 고침', 'B가 고침'])
    })

    it('그 합쳐 쓰기가 용량으로 실패하면 방금 준 id는 버려진다 — 클라우드로 나가지 않고, 다음 저장에서 그 접수가 두 건이 되지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ id: 'k1', receptionNumber: '1', name: '가' }]))
        const a = openWindow()
        localStorage.setItem(KEY, JSON.stringify([{ id: 'k1', receptionNumber: '1', name: '가' }, { receptionNumber: '7', name: '복원된 옛접수' }]))
        const { uploadedIds } = cloud()
        const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota() })
        await a.saveLogs()
        expect(uploadedIds()).toEqual([])
        expect(a.sampleLogs.map(l => l.id)).toEqual(['k1'])
        spy.mockRestore()
        await a.saveLogs()
        expect(stored().map(l => l.receptionNumber)).toEqual(['1', '7'])
        expect(a.sampleLogs.map(l => l.id)).toEqual(stored().map(l => l.id))
    })

    it('저장소 값이 깨져 있으면 거부하지 않고 예전처럼 덮어써 고친다', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = openWindow()
        localStorage.setItem(KEY, '{깨짐')
        expect(rename(a, '1', '고침')).toBe(true)
        expect(stored().map(l => l.name)).toEqual(['고침', '옛접수2'])
    })
})

describe('메모리에만 있는 id는 로컬에 써지기 전에 클라우드로 나가지 않는다', () => {
    it('퇴비: 저장이 성공하면 고친 옛 접수가 올라가고, 나머지는 다음 연도 로드가 올린다', async () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const { uploadedIds, list } = cloud()
        const a = cloudWindow()
        expect(rename(a, '1', '고침')).toBe(true)
        await settle()
        a.loadFromFirebase = async () => ({ data: list(), fromCache: false })
        const idOf = (n) => stored().find(l => l.receptionNumber === n).id
        expect(uploadedIds()).toEqual([idOf('1')])
        await a.loadYearData('2026')
        await settle()
        expect(uploadedIds()).toEqual([idOf('1'), idOf('2')])
    })

    it('퇴비: 사용자 조작이 용량으로 실패하면 아무것도 올리지 않는다', () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = openWindow()
        const { batchSave } = cloud()
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota() })
        expect(rename(a, '1', '고침')).toBe(false)
        expect(batchSave).not.toHaveBeenCalled()
    })

    it('토양: 주소 검증 표시는 아직 안 써진 옛 접수를 올리지 않는다', async () => {
        localStorage.setItem(SOIL_KEY, JSON.stringify([legacy[0], { id: 'k', receptionNumber: '9', isComplete: false }]))
        const a = openSoilWindow()
        const { uploadedIds } = cloud()
        a._enqueueCloud('2026', a.sampleLogs)
        await a._flushCloud()
        expect(uploadedIds()).toEqual(['k'])
    })

    it('토양: 주소 검증 표시의 배경 쓰기가 실패하면 아무것도 올리지 않는다', async () => {
        localStorage.setItem(SOIL_KEY, JSON.stringify([legacy[0], { id: 'k', receptionNumber: '9', isComplete: false }]))
        const a = openSoilWindow()
        const { uploadedIds } = cloud()
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota() })
        a._persistVerificationMarks('2026', new Map(a.sampleLogs.map(l => [String(l.id), true])))
        await settle()
        expect(uploadedIds()).toEqual([])
    })

    /** 클라우드가 켜진 창 — loadYearData가 서버 응답(res)과 로컬을 병합한다 */
    const cloudWindow = (res) => {
        const m = openWindow()
        Object.assign(m, { _firebaseCache: new Map(), FileAPI: null, onAfterLoad: () => null, getAdditionalMigrations: () => [] })
        window.firebaseConfig = { isEnabled: () => true }
        m.loadFromFirebase = async () => res
        return m
    }
    const C = { id: 'c1', receptionNumber: '5', syncedAt: 1 }           // 서버에 있는 접수
    const D = { id: 'd', receptionNumber: '7', name: '지워짐', syncedAt: 1 }   // 올린 적 있는데 서버에서 지워진 접수

    it('연도 로드(클라우드 병합): 옛 접수가 있어도 병합 결과를 캐시한다 — 옛 접수는 ID 없는 그대로 쓰고 올리지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0], { id: 'k', receptionNumber: '9' }]))
        const a = cloudWindow({ data: [C], fromCache: false })
        const { batchSave, uploadedIds } = cloud()
        await a.loadYearData('2026')
        await settle()
        expect(stored().map(({ cloudAt, syncedAt, ...l }) => l)).toEqual([legacy[0], { id: 'c1', receptionNumber: '5' }, { id: 'k', receptionNumber: '9' }])   // 옛 접수에 id가 써지지 않았다
        expect(a.sampleLogs.map(l => l.receptionNumber)).toEqual(['1', '5', '9'])
        expect(a.sampleLogs.every(l => typeof l.id === 'string' && l.id !== '')).toBe(true)
        expect(uploadedIds()).toEqual(['k'])                    // 로컬 전용 중 ID가 저장돼 있는 것만
        // 첫 저장이 id를 쓰고, 그때 올린다
        batchSave.mockClear()
        expect(rename(a, '1', '고침')).toBe(true)
        await settle()
        expect(stored().map(l => l.receptionNumber)).toEqual(['1', '5', '9'])
        expect(stored().every(l => l.id)).toBe(true)
        expect(uploadedIds()).toEqual([String(stored()[0].id)])
    })

    it('4차 리뷰 MAJOR: 서버 삭제를 확인한 접수는 첫 저장 전에 오프라인으로 다시 읽어도 되살아나지 않고 다시 올라가지도 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0], D]))
        const a = cloudWindow({ data: [C], fromCache: false })
        const { uploadedIds } = cloud()
        await a.loadYearData('2026')
        expect(a.sampleLogs.map(l => l.receptionNumber)).toEqual(['1', '5'])
        expect(stored()).toEqual([legacy[0], C])                // 삭제가 저장소에도 반영됐다

        // 저장하지 않은 채 오프라인: 메모리 캐시가 만료된 뒤 같은 연도를 다시 읽는다(삭제 보류 읽기)
        a._firebaseCache.clear()
        a.loadFromFirebase = async () => ({ data: [C], fromCache: true })
        await a.loadYearData('2026')
        expect(a.sampleLogs.map(l => l.receptionNumber)).toEqual(['1', '5'])
        expect(stored()).toEqual([legacy[0], C])
        expect(uploadedIds()).toEqual([])                       // D도, 아직 안 써진 옛 접수도 올리지 않는다

        // 그 뒤 첫 저장: 옛 접수는 한 건으로 id를 받는다
        await a.saveLogs()
        expect(stored().map(l => l.receptionNumber)).toEqual(['1', '5'])
        expect(stored().every(l => l.id)).toBe(true)
    })

    it('연도 로드를 되풀이해도 저장소 문자열이 같다 — 읽어 둔 다른 창의 저장이 까닭 없이 거부되지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0], C]))
        const a = cloudWindow({ data: [C], fromCache: false })
        cloud()
        await a.loadYearData('2026')
        const cached = localStorage.getItem(KEY)
        const b = openWindow()
        a._firebaseCache.clear()
        await a.loadYearData('2026')
        expect(localStorage.getItem(KEY)).toBe(cached)
        expect(rename(b, '1', 'B가고침')).toBe(true)
        expect(stored().map(l => [l.receptionNumber, l.name])).toEqual([['1', 'B가고침'], ['5', undefined]])
    })

    it('병합 캐시가 저장소를 바꿨으면, 그 전에 읽어 둔 창의 저장은 거부되고 다시 읽는다 — 옛 접수는 한 건이다', async () => {
        localStorage.setItem(KEY, JSON.stringify([legacy[0], D]))
        const b = openWindow()                                  // 캐시 쓰기 전의 대장을 읽은 창
        const a = cloudWindow({ data: [C], fromCache: false })
        cloud()
        await a.loadYearData('2026')
        expect(rename(b, '1', 'B가고침')).toBe(false)
        expect(b._lastCommitReason).toBe('legacy')
        expect(stored()).toEqual([legacy[0], C])
        expect(rename(b, '1', 'B가고침')).toBe(true)
        expect(stored().map(l => [l.receptionNumber, l.name])).toEqual([['1', 'B가고침'], ['5', undefined]])
        // A는 B가 쓴 id를 모른다 — A의 저장도 거부된 뒤 다시 읽어 한 건으로 남는다
        expect(rename(a, '1', 'A가고침')).toBe(false)
        expect(rename(a, '1', 'A가고침')).toBe(true)
        expect(stored().map(l => [l.receptionNumber, l.name])).toEqual([['1', 'A가고침'], ['5', undefined]])
        expect(new Set(stored().map(l => l.id)).size).toBe(2)
    })

    it('토양(자체 마이그레이션·후처리 경로)도 같다 — 삭제된 접수는 오프라인 재읽기에서 되살아나지 않는다', async () => {
        const soilLegacy = { receptionNumber: '1', name: '옛토양', isComplete: false }
        localStorage.setItem(SOIL_KEY, JSON.stringify([soilLegacy, { ...D, isComplete: false }]))
        const a = openSoilWindow()
        Object.assign(a, { _firebaseCache: new Map(), FileAPI: null })
        window.firebaseConfig = { isEnabled: () => true }
        const { uploadedIds } = cloud()
        const soilC = { ...C, isComplete: false }
        a.loadFromFirebase = async () => ({ data: [soilC], fromCache: false })
        await a.loadYearData('2026')
        expect(stored(SOIL_KEY).map(l => [l.receptionNumber, l.id])).toEqual([['1', undefined], ['5', 'c1']])

        a._firebaseCache.clear()
        a.loadFromFirebase = async () => ({ data: [soilC], fromCache: true })
        await a.loadYearData('2026')
        expect(a.sampleLogs.map(l => l.receptionNumber)).toEqual(['1', '5'])
        expect(stored(SOIL_KEY).map(l => [l.receptionNumber, l.id])).toEqual([['1', undefined], ['5', 'c1']])
        expect(uploadedIds()).toEqual([])
    })

    it('연도 로드(클라우드 병합): ID 없는 접수가 없으면 예전처럼 캐시하고 로컬 전용분을 올린다', async () => {
        localStorage.setItem(KEY, JSON.stringify([{ id: 'k', receptionNumber: '9' }]))
        const a = cloudWindow({ data: [C], fromCache: false })
        const { uploadedIds } = cloud()
        await a.loadYearData('2026')
        await settle()
        expect(stored().map(l => l.id).sort()).toEqual(['c1', 'k'])
        expect(uploadedIds()).toEqual(['k'])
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

    it('마이그레이션이 id를 쓴 뒤, 그 전에 읽어 둔 접수 창의 저장은 거부되고 그 id를 읽어 들인다', async () => {
        localStorage.setItem(KEY, JSON.stringify(legacy))
        const a = openWindow()
        window.firebaseConfig = { isEnabled: () => true, getDb: () => null }
        await window.firestoreDb.migrate('compost', 2026, KEY)
        const migrated = stored().map(l => l.id)
        expect(rename(a, '1', '고침')).toBe(false)
        expect(a.sampleLogs.map(l => l.id)).toEqual(migrated)
        expect(stored()).toHaveLength(2)
    })
})
