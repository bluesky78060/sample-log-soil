import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-325: 같은 PC의 다른 창이 저장한 접수를 이 창의 옛 목록으로 덮어쓰던 결함,
// 저장이 실패해도 조작을 메모리에 남겨 성공처럼 보이던 결함의 회귀 가드.
// utils.js는 싣지 않는다 — base-quota.test.js와 같은 이유(setup.js localStorage 목).

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/shared/compost-pair.js')
})

const YEAR = '2026'
const KEY = `compostSampleLogs_${YEAR}`
const rec = (id, over = {}) => ({ id, receptionNumber: id, name: `가명${id}`, ...over })

const quotaError = () => {
    const e = new Error('quota')
    e.name = 'QuotaExceededError'
    return e
}

/** 저장소에 seed를 쓰고 로드한 것과 같은 상태의 관리자 (기준값까지 맞춘다) */
function loadedManager(seed) {
    localStorage.setItem(KEY, JSON.stringify(seed))
    const m = new window.BaseSampleManager({ moduleKey: 'compost', moduleName: '퇴비테스트', storageKey: 'compostSampleLogs' })
    m.selectedYear = YEAR
    m.sampleLogs = m._readStoredLogs(KEY)
    m.showToast = vi.fn()
    m.log = () => {}
    m.triggerAutoSave = vi.fn()
    m.updateRecordCount = vi.fn()
    m.filterAndRenderLogs = vi.fn()
    m.onAfterSave = vi.fn()
    m.migrateCompletedField = (logs) => logs   // 퇴비와 같다 (base 구현은 completed를 채운다)
    return m
}

const stored = () => JSON.parse(localStorage.getItem(KEY) || '[]')
const otherWindow = (fn) => localStorage.setItem(KEY, JSON.stringify(fn(stored())))
const ids = (arr) => arr.map(l => l.id).sort()

beforeEach(() => { localStorage.clear(); sessionStorage.removeItem('storageQuotaWarned') })
afterEach(() => { vi.restoreAllMocks(); delete window.firestoreDb })

describe('mergeStoredLogs — 3방향 병합 규칙', () => {
    const merge = (b, m, t) => window.BaseSampleManager.mergeStoredLogs(b, m, t)

    it('다른 창이 더한 것은 남긴다', () => {
        const r = merge([rec('1')], [rec('1'), rec('2')], [rec('1'), rec('8')])
        expect(ids(r.logs)).toEqual(['1', '2', '8'])
        expect(r.conflicts).toEqual([])
    })

    it('다른 창이 지운 것을 되살리지 않는다 (이 창이 안 고쳤으면 충돌도 아니다)', () => {
        const r = merge([rec('1'), rec('2')], [rec('1'), rec('2')], [rec('2')])
        expect(ids(r.logs)).toEqual(['2'])
        expect(r.conflicts).toEqual([])
    })

    it('이 창이 지운 것은 지운다', () => {
        const r = merge([rec('1'), rec('2')], [rec('2')], [rec('1'), rec('2')])
        expect(ids(r.logs)).toEqual(['2'])
    })

    it('다른 창의 수정을 옛 값으로 되돌리지 않는다', () => {
        const r = merge([rec('1')], [rec('1')], [rec('1', { name: '다른창' })])
        expect(r.logs[0].name).toBe('다른창')
    })

    it('양쪽이 같은 접수를 다르게 고치면 다른 창의 것을 남기고 충돌로 알린다', () => {
        const r = merge([rec('1')], [rec('1', { name: '이창' })], [rec('1', { name: '다른창' })])
        expect(r.logs[0].name).toBe('다른창')
        expect(r.conflicts).toEqual(['id:1'])
    })

    it('이 창이 고친 것을 다른 창이 지웠으면 되살리지 않고 충돌로 알린다', () => {
        const r = merge([rec('1')], [rec('1', { name: '이창' })], [])
        expect(r.logs).toEqual([])
        expect(r.conflicts).toEqual(['id:1'])
    })

    it('이 창이 지운 것을 다른 창이 고쳤으면 지우지 않고 충돌로 알린다', () => {
        const r = merge([rec('1')], [], [rec('1', { name: '다른창' })])
        expect(r.logs.map(l => l.name)).toEqual(['다른창'])
        expect(r.conflicts).toEqual(['id:1'])
    })
})

describe('saveLogs — 쓰기 직전 다른 창의 변경과 합친다', () => {
    it('다른 창이 8번을 저장한 뒤 이 창이 접수해도 8번이 남는다 (퇴비 1건 접수 재현)', async () => {
        const m = loadedManager([rec('7')])
        otherWindow(logs => [...logs, rec('8')])
        m.sampleLogs.push(rec('9'))
        await m.saveLogs()
        expect(ids(stored())).toEqual(['7', '8', '9'])
        expect(ids(m.sampleLogs)).toEqual(['7', '8', '9'])
    })

    it('설정 창이 연도 데이터를 지운 뒤 이 창이 저장해도 지운 것이 되살아나지 않는다', async () => {
        const m = loadedManager([rec('1'), rec('2')])
        localStorage.removeItem(KEY)
        m.sampleLogs.push(rec('3'))
        await m.saveLogs()
        expect(ids(stored())).toEqual(['3'])
    })

    it('기준을 모르면(로드 없이 만든 목록) 예전처럼 쓴다', async () => {
        const m = loadedManager([])
        m._lastLogsKey = undefined
        localStorage.setItem(KEY, JSON.stringify([rec('x')]))
        m.sampleLogs = [rec('1')]
        await m.saveLogs()
        expect(ids(stored())).toEqual(['1'])
    })

    it('쓴 뒤의 기준은 다시 읽은 값이 아니라 이 창이 쓴 그 문자열이다', async () => {
        const m = loadedManager([rec('1')])
        m.sampleLogs.push(rec('2'))
        await m.saveLogs()
        expect(m._lastLogsRaw).toBe(JSON.stringify(m.sampleLogs))
    })
})

describe('commitLogChange — 저장이 실패하면 조작을 되돌린다', () => {
    it('용량 초과면 false, 메모리·저장소는 조작 전, 클라우드도 부르지 않는다', () => {
        const batchSave = vi.fn().mockResolvedValue(true)
        window.firestoreDb = { isEnabled: () => true, batchSave }
        const m = loadedManager([rec('1')])
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quotaError() })

        const change = m.beginLogChange()
        m.sampleLogs.push(rec('2'))
        expect(m.commitLogChange(change, { inputKept: true })).toBe(false)

        expect(ids(m.sampleLogs)).toEqual(['1'])
        expect(ids(stored())).toEqual(['1'])
        expect(batchSave).not.toHaveBeenCalled()
        expect(m.triggerAutoSave).not.toHaveBeenCalled()
        const msg = m.showToast.mock.calls.map(c => c[0]).join('\n')
        expect(msg).toContain('저장하지 못했습니다')
        expect(msg).toContain('입력은 그대로 두었습니다')
    })

    it('제자리에서 고친 레코드도 옛 값으로 돌아간다', () => {
        const m = loadedManager([rec('1', { name: '옛값' })])
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quotaError() })
        const change = m.beginLogChange()
        m.sampleLogs[0].name = '새값'
        expect(m.commitLogChange(change)).toBe(false)
        expect(m.sampleLogs[0].name).toBe('옛값')
    })

    it('같은 접수를 다른 창이 먼저 고쳤으면 쓰지 않고, 그 창의 값을 들인다', () => {
        const m = loadedManager([rec('1'), rec('2')])
        otherWindow(logs => logs.map(l => l.id === '1' ? { ...l, name: '다른창' } : l))
        const before = localStorage.getItem(KEY)

        const change = m.beginLogChange()
        m.sampleLogs.find(l => l.id === '1').name = '이창'
        expect(m.commitLogChange(change)).toBe(false)

        expect(localStorage.getItem(KEY)).toBe(before)
        expect(m.sampleLogs.find(l => l.id === '1').name).toBe('다른창')
        expect(m._lastCommitReason).toBe('conflict')
        expect(m.showToast.mock.calls.map(c => c[0]).join('\n')).toContain('다른 창에서')
    })

    it('충돌이 이번 조작과 무관하면 저장한다 (그 레코드는 다른 창의 것을 남긴다)', () => {
        const m = loadedManager([rec('1'), rec('2')])
        otherWindow(logs => logs.map(l => l.id === '1' ? { ...l, name: '다른창' } : l))
        const change = m.beginLogChange()
        m.sampleLogs.find(l => l.id === '2').name = '이창'
        expect(m.commitLogChange(change)).toBe(true)
        const byId = Object.fromEntries(stored().map(l => [l.id, l.name]))
        expect(byId).toEqual({ 1: '다른창', 2: '이창' })
    })

    it('되돌릴 때 기준을 모르면 저장소 값으로 메모리를 갈아 끼우지 않는다 (메모리에만 있는 복원본 보호)', () => {
        const m = loadedManager([])
        m._lastLogsKey = undefined
        m.sampleLogs = [rec('restored')]
        vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quotaError() })
        const change = m.beginLogChange()
        m.sampleLogs.push(rec('new'))
        expect(m.commitLogChange(change)).toBe(false)
        expect(ids(m.sampleLogs)).toEqual(['restored'])
    })

    it('base deleteSample: 다른 창이 그새 더한 접수를 지우지 않는다', async () => {
        const m = loadedManager([rec('1'), rec('2')])
        otherWindow(logs => [...logs, rec('3')])
        expect(await m.deleteSample('1')).toBe(true)
        expect(ids(stored())).toEqual(['2', '3'])
    })
})

describe('리뷰 후속 — 연도 전환·던지는 저장·같은 id 두 건', () => {
    it('다른 연도를 읽어 둔 채(연도 전환의 클라우드 로드 대기)면 새 연도 키에 쓰지 않는다', async () => {
        const batchSave = vi.fn().mockResolvedValue(true)
        window.firestoreDb = { isEnabled: () => true, batchSave }
        const m = loadedManager([rec('a1')])
        const keyB = 'compostSampleLogs_2025'
        localStorage.setItem(keyB, JSON.stringify([rec('b1')]))
        m.selectedYear = '2025'   // syncYearSelects가 바꾸고 loadYearData가 아직 읽기 전

        const change = m.beginLogChange()
        m.sampleLogs[0].name = '바꿈'
        expect(m.commitLogChange(change)).toBe(false)
        expect(m._lastCommitReason).toBe('stale')

        await m.saveLogs()   // 배경 저장도 같다 — 클라우드에도 올리지 않는다
        expect(JSON.parse(localStorage.getItem(keyB)).map(l => l.id)).toEqual(['b1'])
        expect(batchSave).not.toHaveBeenCalled()
    })

    it('saveLogs가 쓰기 전에 던지면 성공으로 보고하지 않는다', () => {
        const m = loadedManager([rec('1')])
        m.onBeforeSave = () => { throw new Error('boom') }
        vi.spyOn(console, 'error').mockImplementation(() => {})
        const change = m.beginLogChange()
        m.sampleLogs.push(rec('2'))
        expect(m.commitLogChange(change)).toBe(false)
        expect(ids(m.sampleLogs)).toEqual(['1'])
        expect(ids(stored())).toEqual(['1'])
    })

    it('같은 id 두 건: 다른 창이 앞의 것을 고쳐도 되돌리지 않는다', () => {
        const merge = (b, mi, t) => window.BaseSampleManager.mergeStoredLogs(b, mi, t)
        const base = [rec('d', { v: 1 }), rec('d', { v: 2 })]
        const r = merge(base, base, [rec('d', { v: 99 }), rec('d', { v: 2 })])
        expect(r.logs.map(l => l.v)).toEqual([99, 2])
    })

    it('같은 id 두 건: 이 창은 앞의 것, 다른 창은 뒤의 것을 고치면 둘 다 남는다', () => {
        const merge = (b, mi, t) => window.BaseSampleManager.mergeStoredLogs(b, mi, t)
        const base = [rec('d', { v: 1 }), rec('d', { v: 2 })]
        const r = merge(base, [rec('d', { v: 55 }), rec('d', { v: 2 })], [rec('d', { v: 1 }), rec('d', { v: 77 })])
        expect(r.logs.map(l => l.v)).toEqual([55, 77])
        expect(r.conflicts).toEqual([])
    })
})

describe('soil — 마이그레이션만으로 「고쳤다」가 되지 않는다', () => {
    it('옛 레코드(isComplete 없음)를 다른 창이 고쳐도 이 창의 무관한 저장이 충돌을 만들지 않는다', async () => {
        const key = `soilSampleLogs_${YEAR}`
        localStorage.setItem(key, JSON.stringify([{ id: 'a', receptionNumber: '1' }, { id: 'b', receptionNumber: '2' }]))
        const m = new window.SoilSampleManager()
        m.selectedYear = YEAR
        m.sampleLogs = m.migrateCompletedField(m._readStoredLogs(key))
        m.showToast = vi.fn()
        m.log = () => {}
        m.updateRecordCount = vi.fn()
        m.filterAndRenderLogs = vi.fn()
        m.autoSaveToFile = vi.fn()

        // 다른 창(같은 앱)이 a를 고쳐 저장 — 그 창도 마이그레이션을 거친 모양으로 쓴다
        const other = m.migrateCompletedField(JSON.parse(localStorage.getItem(key)))
        other[0].name = '다른창'
        localStorage.setItem(key, JSON.stringify(other))

        const change = m.beginLogChange()
        m.sampleLogs.find(l => l.id === 'b').isComplete = true
        expect(m.commitLogChange(change)).toBe(true)
        const saved = Object.fromEntries(JSON.parse(localStorage.getItem(key)).map(l => [l.id, l]))
        expect(saved.a.name).toBe('다른창')
        expect(saved.b.isComplete).toBe(true)
        expect(m.showToast.mock.calls.map(c => c[0]).join('\n')).not.toContain('다른 창에서')
    })
})

describe('퇴비 통계 표기 (SLS-1-325 #3)', () => {
    it('가축분액비는 가축분뇨발효액으로, 닭/오리·닭·오리는 닭·오리 등으로 합친다', () => {
        const CP = window.CompostPair
        expect(CP.canonicalSampleType('가축분액비')).toBe('가축분뇨발효액')
        expect(CP.canonicalSampleType('가축분뇨발효액')).toBe('가축분뇨발효액')
        expect(CP.canonicalSampleType('가축분퇴비')).toBe('가축분퇴비')
        for (const v of ['닭/오리', '닭', '오리', '닭·오리 등']) expect(CP.canonicalAnimalType(v)).toBe('닭·오리 등')
        expect(CP.canonicalAnimalType('돼지')).toBe('돼지')
        expect(CP.canonicalAnimalType('')).toBe('')
        expect(CP.canonicalAnimalType(undefined)).toBe(undefined)
    })
})

// ---------------------------------------------------------------- 2차 독립 리뷰 (REQUEST_CHANGES) 회귀 가드

const SOIL_KEY = `soilSampleLogs_${YEAR}`
function soilManager(seed) {
    localStorage.setItem(SOIL_KEY, JSON.stringify(seed))
    const m = new window.SoilSampleManager()
    m.selectedYear = YEAR
    m.sampleLogs = m.migrateCompletedField(m._readStoredLogs(SOIL_KEY))
    m.showToast = vi.fn()
    m.log = () => {}
    m.updateRecordCount = vi.fn()
    m.filterAndRenderLogs = vi.fn()
    m.autoSaveToFile = vi.fn()
    return m
}
const soilStored = () => JSON.parse(localStorage.getItem(SOIL_KEY) || '[]')
const toasts = (m) => m.showToast.mock.calls.map(c => c[0]).join('\n')

describe('R2-1 ID 없는 옛 접수 — 두 창이 따로 ID를 붙여도 한 건으로 남는다', () => {
    it('퇴비(base): 다른 창이 ID를 붙여 저장한 뒤 이 창이 다른 접수를 저장해도 옛 접수는 한 건, 다른 창의 ID', async () => {
        const legacy = { receptionNumber: '1', name: '옛접수' }
        const m = loadedManager([legacy])
        otherWindow(() => [{ ...legacy, id: 'B-ID' }])
        m.sampleLogs.push(rec('2'))
        await m.saveLogs()
        const ones = stored().filter(l => l.receptionNumber === '1')
        expect(ones.map(l => l.id)).toEqual(['B-ID'])
        expect(stored()).toHaveLength(2)
        expect(m.sampleLogs.filter(l => l.receptionNumber === '1').map(l => l.id)).toEqual(['B-ID'])
    })

    it('토양: 같은 상황에서 옛 접수가 두 건이 되지 않는다', async () => {
        const legacy = { receptionNumber: '1', name: '옛접수', isComplete: false }
        const m = soilManager([legacy])
        localStorage.setItem(SOIL_KEY, JSON.stringify([{ ...legacy, id: 'B-ID' }]))
        const change = m.beginLogChange()
        m.sampleLogs.push({ id: 'n2', receptionNumber: '2', isComplete: false })
        expect(m.commitLogChange(change)).toBe(true)
        expect(soilStored().filter(l => l.receptionNumber === '1').map(l => l.id)).toEqual(['B-ID'])
        expect(soilStored()).toHaveLength(2)
    })
})

describe('R2-2 JSON 「기존 데이터 대체」 — 그새 다른 창이 바꿨으면 대체하지 않는다', () => {
    it('다른 창이 접수를 더했으면 false, 저장소는 그대로, 목록은 최신으로', () => {
        const m = loadedManager([rec('1')])
        otherWindow(logs => [...logs, rec('2')])
        const change = m.beginLogChange()
        m.sampleLogs = [rec('9')]
        expect(m.commitLogChange(change, { replace: true })).toBe(false)
        expect(ids(stored())).toEqual(['1', '2'])
        expect(ids(m.sampleLogs)).toEqual(['1', '2'])
        expect(toasts(m)).toContain('대체하지 않았습니다')
    })

    it('그새 바뀐 것이 없으면(또는 최신을 본 뒤 다시 고르면) 대체한다', () => {
        const m = loadedManager([rec('1')])
        otherWindow(logs => [...logs, rec('2')])
        let change = m.beginLogChange()
        m.sampleLogs = [rec('9')]
        m.commitLogChange(change, { replace: true })
        change = m.beginLogChange()
        m.sampleLogs = [rec('9')]
        expect(m.commitLogChange(change, { replace: true })).toBe(true)
        expect(ids(stored())).toEqual(['9'])
    })
})

describe('R2-3 키 순서·동기화 메타데이터만 다른 것은 「고쳤다」가 아니다', () => {
    it('다른 창이 키 순서만 바꿔 저장해도 이 창의 수정은 충돌이 아니다', () => {
        const m = loadedManager([rec('1', { a: 1, b: 2 })])
        otherWindow(logs => logs.map(l => Object.fromEntries(Object.entries(l).reverse())))
        const change = m.beginLogChange()
        m.sampleLogs[0].name = '이창'
        expect(m.commitLogChange(change)).toBe(true)
        expect(stored()[0].name).toBe('이창')
    })

    it('다른 창의 전체 동기화가 syncedAt·updatedAt만 바꿨으면 이 창의 수정을 받고 syncedAt은 남긴다', () => {
        const m = loadedManager([rec('1', { updatedAt: 't0' })])
        otherWindow(logs => logs.map(l => ({ ...l, updatedAt: 't-server', syncedAt: { seconds: 5, nanoseconds: 0 } })))
        const change = m.beginLogChange()
        Object.assign(m.sampleLogs[0], { name: '이창', updatedAt: 't1' })
        expect(m.commitLogChange(change)).toBe(true)
        const [r] = stored()
        expect(r.name).toBe('이창')
        expect(r.updatedAt).toBe('t1')
        expect(r.syncedAt).toEqual({ seconds: 5, nanoseconds: 0 })
    })

    it('업무 값이 실제로 다르면 여전히 충돌이다', () => {
        const m = loadedManager([rec('1')])
        otherWindow(logs => logs.map(l => ({ ...l, name: '다른창', syncedAt: 1 })))
        const change = m.beginLogChange()
        m.sampleLogs[0].name = '이창'
        expect(m.commitLogChange(change)).toBe(false)
    })
})

describe('R2-4 토양 클라우드 업로드는 그 기록의 연도로 간다', () => {
    it('VWorld 검증 중 연도를 바꾸면 표시는 원래 연도 대장에 쓰고, 클라우드도 원래 연도로 올린다', async () => {
        const OTHER = '2025'
        const m = soilManager([{ id: 'v1', receptionNumber: '1', lotAddress: '내성리 1', isComplete: false }])
        localStorage.setItem(`soilSampleLogs_${OTHER}`, JSON.stringify([{ id: 'x1', receptionNumber: '1', isComplete: false }]))
        const saves = []
        window.firestoreDb = { isEnabled: () => true, save: vi.fn(async (t, y, id) => { saves.push([y, id]); return true }) }
        let resolve
        m.validateParcelAddress = () => new Promise(r => { resolve = r })
        const run = m.validateAndMarkLogs([m.sampleLogs[0]])
        // 검증을 기다리는 사이 연도 전환이 끝났다
        m.selectedYear = OTHER
        m.sampleLogs = m._readStoredLogs(`soilSampleLogs_${OTHER}`)
        resolve(true)
        await run
        expect(soilStored()[0].addressVerified).toBe(true)
        expect(JSON.parse(localStorage.getItem(`soilSampleLogs_${OTHER}`))[0].addressVerified).toBeUndefined()
        expect(saves).toEqual([[Number(YEAR), 'v1']])
    })

    it('보류된 클라우드 삭제는 연도를 바꾼 뒤 재시도해도 지운 연도에서 지운다', async () => {
        const m = soilManager([])
        const deletes = []
        window.firestoreDb = { isEnabled: () => true, delete: vi.fn(async (t, y, id) => { deletes.push([y, id]); return false }), batchSave: vi.fn(async () => true) }
        m._handleCloudSyncFailure = vi.fn()
        m.firebaseDeleteRecords(['d1'])
        await vi.waitFor(() => expect(m._pendingCloudDeletes.has('d1')).toBe(true))
        m.selectedYear = '2025'
        m._retryCloudSyncAction()
        await vi.waitFor(() => expect(deletes).toHaveLength(2))
        expect(deletes[1]).toEqual([Number(YEAR), 'd1'])
    })

    it('연도 전환의 로드를 기다리는 사이에는 전체 동기화로 다른 연도 목록을 올리지 않는다', async () => {
        const m = soilManager([{ id: 'a1', receptionNumber: '1', isComplete: false }])
        const batchSave = vi.fn(async () => true)
        window.firestoreDb = { isEnabled: () => true, batchSave }
        m.selectedYear = '2025'
        await m.firebaseBatchSync()
        expect(batchSave).not.toHaveBeenCalled()
    })
})

describe('R2-5 수정 폼 — 연 뒤 바뀐 칸을 되돌리는 저장을 가려낸다', () => {
    it('연 뒤 다른 값으로 바뀐 칸을 폼의 옛 값으로 되돌리면 덮어쓰기다', () => {
        const m = loadedManager([rec('1', { farmName: '옛농장', name: '옛이름' })])
        m._rememberEditSnapshot([m.sampleLogs[0]])
        m.sampleLogs[0] = { ...m.sampleLogs[0], farmName: '다른창농장' }   // 들인 다른 창의 변경
        expect(m._editWouldOverwrite([{ ...m.sampleLogs[0], farmName: '옛농장', name: '새이름' }])).toBe(true)
    })

    it('지금 값을 그대로 잇는 칸(이 창의 완료 토글 등)과 동기화 메타데이터는 충돌이 아니다', () => {
        const m = loadedManager([rec('1', { name: '옛이름', isComplete: false })])
        m._rememberEditSnapshot([m.sampleLogs[0]])
        Object.assign(m.sampleLogs[0], { isComplete: true, syncedAt: 1, addressVerified: true })
        expect(m._editWouldOverwrite([{ ...m.sampleLogs[0], name: '새이름', syncedAt: 2, addressVerified: undefined }])).toBe(false)
    })

    it('그룹을 통째로 갈아 끼울 때 연 뒤 그 그룹에 생긴 레코드나, 연 뒤 바뀐 레코드를 지우는 것도 덮어쓰기다', () => {
        const m = loadedManager([rec('1', { groupId: 'G' }), rec('2', { groupId: 'G' })])
        m._rememberEditSnapshot(m.sampleLogs.slice())
        const inG = l => l.groupId === 'G'
        expect(m._editWouldOverwrite(m.sampleLogs.slice(), inG)).toBe(false)
        m.sampleLogs.push(rec('3', { groupId: 'G' }))
        expect(m._editWouldOverwrite(m.sampleLogs.slice(0, 2), inG)).toBe(true)
        m.sampleLogs.pop()
        m.sampleLogs[1] = { ...m.sampleLogs[1], name: '다른창' }
        expect(m._editWouldOverwrite([m.sampleLogs[0]], inG)).toBe(true)
    })
})

// ---------------------------------------------------------------- 3차 독립 리뷰 (REQUEST_CHANGES) 회귀 가드

/** 저장소를 다시 쓰지 않고 지금 값을 읽은 또 하나의 창 */
function peerManager() {
    const m = new window.BaseSampleManager({ moduleKey: 'compost', moduleName: '퇴비테스트', storageKey: 'compostSampleLogs' })
    m.selectedYear = YEAR
    m.sampleLogs = m._readStoredLogs(KEY)
    Object.assign(m, { showToast: vi.fn(), log: () => {}, triggerAutoSave: vi.fn(), updateRecordCount: vi.fn(),
        filterAndRenderLogs: vi.fn(), onAfterSave: vi.fn(), migrateCompletedField: (logs) => logs })
    return m
}
const toggle = (m, i) => {
    const change = m.beginLogChange()
    m.sampleLogs[i].isComplete = !m.sampleLogs[i].isComplete
    return m.commitLogChange(change)
}

describe('R3-1 ID 없는 옛 접수 — 같은 저장본을 읽은 창은 같은 ID를 붙인다', () => {
    const legacy = { receptionNumber: '1', name: '옛접수', isComplete: false }

    it('같은 문자열을 읽으면 같은 id, 내용이 같은 두 건은 다른 id', () => {
        const m = loadedManager([legacy, { ...legacy }, rec('k')])
        const raw = localStorage.getItem(KEY)
        const a = m._parseStoredLogs(raw, KEY).map(l => l.id)
        expect(m._parseStoredLogs(raw, KEY).map(l => l.id)).toEqual(a)
        expect(a[0]).not.toBe(a[1])
        expect(a[2]).toBe('k')
    })

    it('두 창이 같은 옛 접수를 각각 완료로 바꿔도 한 건으로 남는다', () => {
        const a = loadedManager([legacy])
        const b = peerManager()
        expect(toggle(b, 0)).toBe(true)
        toggle(a, 0)
        expect(stored()).toHaveLength(1)
        expect(stored()[0].isComplete).toBe(true)
    })

    it('다른 창이 지운 옛 접수를 이 창이 고쳐 저장해도 되살리지 않는다', () => {
        const a = loadedManager([legacy, rec('2')])
        const b = peerManager()
        const change = b.beginLogChange()
        b.sampleLogs.splice(0, 1)
        expect(b.commitLogChange(change)).toBe(true)
        expect(toggle(a, 0)).toBe(false)
        expect(stored().map(l => l.receptionNumber)).toEqual(['2'])
    })

    it('내용이 같은 옛 두 건을 두 창이 서로 다른 쪽을 지우면 둘 다 지워진다', () => {
        const a = loadedManager([legacy, { ...legacy }])
        const b = peerManager()
        let change = b.beginLogChange()
        b.sampleLogs.splice(0, 1)
        expect(b.commitLogChange(change)).toBe(true)
        change = a.beginLogChange()
        a.sampleLogs.splice(1, 1)
        expect(a.commitLogChange(change)).toBe(true)
        expect(stored()).toHaveLength(0)
    })
})

describe('R3-2 토양 주소 검증 — 검증한 기록만 올린다', () => {
    it('같은 연도: 검증 표시가 없는 다른 기록은 업로드하지 않는다', async () => {
        const m = soilManager([
            { id: 'v1', receptionNumber: '1', lotAddress: '내성리 1', isComplete: false },
            { id: 'v2', receptionNumber: '2', lotAddress: '내성리 2', isComplete: false },
        ])
        const saves = []
        window.firestoreDb = { isEnabled: () => true, save: vi.fn(async (t, y, id) => { saves.push([y, id]); return true }) }
        m.validateParcelAddress = async () => true
        await m.validateAndMarkLogs([m.sampleLogs[0]])
        expect(saves).toEqual([[Number(YEAR), 'v1']])
        expect(soilStored().find(l => l.id === 'v1').addressVerified).toBe(true)
    })
})

describe('R3-3 보류 클라우드 삭제 — 같은 id가 두 연도에 있어도 각각 지운다', () => {
    it('두 연도의 삭제가 모두 실패했으면 재시도는 두 연도 모두 지우고, 실패한 연도만 남긴다', async () => {
        const m = soilManager([])
        const deletes = []
        let ok = () => false
        window.firestoreDb = { isEnabled: () => true, delete: vi.fn(async (t, y, id) => { deletes.push([y, id]); return ok(y) }), batchSave: vi.fn(async () => true) }
        m._handleCloudSyncFailure = vi.fn()
        m.firebaseDeleteRecords(['d1'])
        await vi.waitFor(() => expect(deletes).toHaveLength(1))
        m.selectedYear = '2025'
        m.firebaseDeleteRecords(['d1'])
        await vi.waitFor(() => expect(m._pendingCloudDeleteYears.get('d1')?.size).toBe(2))
        ok = (y) => y === 2025
        m._retryCloudSyncAction()
        await vi.waitFor(() => expect(m._pendingCloudDeleteYears.get('d1')?.size).toBe(1))
        expect(deletes.slice(2).sort()).toEqual([[2025, 'd1'], [Number(YEAR), 'd1']])
        expect(m._pendingCloudDeletes.has('d1')).toBe(true)
        expect([...m._pendingCloudDeleteYears.get('d1')]).toEqual([Number(YEAR)])
        ok = () => true
        m._retryCloudSyncAction()
        await vi.waitFor(() => expect(m._pendingCloudDeletes.has('d1')).toBe(false))
        expect(deletes.slice(4)).toEqual([[Number(YEAR), 'd1']])
    })
})

describe('R3-4 수정 폼 — 연 뒤 지워진 접수를 되살리지 않는다', () => {
    it('스냅샷의 레코드가 지금 목록에 없으면 덮어쓰기다', () => {
        const m = loadedManager([rec('1'), rec('2')])
        m._rememberEditSnapshot([m.sampleLogs[0]])
        const next = [{ ...m.sampleLogs[0], name: '새이름' }]
        expect(m._editWouldOverwrite(next)).toBe(false)
        m.sampleLogs.splice(0, 1)
        expect(m._editWouldOverwrite(next)).toBe(true)
    })
})
