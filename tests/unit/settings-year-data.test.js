import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'
import { collectExport, collectYearInventory, purgeYearData } from '../../src/settings/year-data.js'

// SLS-1-334: 전체 내보내기가 올해 접수만 담고, 연도 삭제가 검정결과·클라우드 실패를 빠뜨리던 문제

const TYPES = [
    { key: 'soil', name: '토양', storagePrefix: 'soilSampleLogs',
      extraKeys: ['soilTestResults'], purgeKeys: ['soilResultMirrorStale', 'soilResultMove'] },
    { key: 'compost', name: '가축분뇨퇴비', storagePrefix: 'compostSampleLogs', extraKeys: ['compostTestResults'] },
]
const LAYOUT = { rev: 'r1', prev: null, moves: {} }

let order      // 삭제가 일어난 순서
let idb        // 'soil|2022' → 결과 맵
let cloud      // 시료 종 → 조회 응답
const saved = {}

beforeEach(() => {
    for (const k of ['AnalysisDB', 'firestoreDb', 'electronAPI']) saved[k] = window[k]
    localStorage.clear()
    order = []
    idb = {}
    cloud = {}
    window.AnalysisDB = {
        init: vi.fn(async () => {}),
        listYears: async () => Object.keys(idb).map(k => k.split('|')),
        getMap: async (type, year) => idb[`${type}|${year}`] || {},
        deleteYear: vi.fn(async (type, year) => { order.push(`idb:${type}`); delete idb[`${type}|${year}`] }),
    }
    window.firestoreDb = { isEnabled: () => false }
    delete window.electronAPI
})
afterEach(() => { Object.assign(window, saved) })

function useCloud() {
    window.firestoreDb = {
        isEnabled: () => true,
        getAllWithMeta: vi.fn(async (type) => cloud[type] || { documents: [], fromCache: false }),
        delete: vi.fn(async (type, _y, id) => { order.push(`cloud:${type}:${id}`); return true }),
    }
}
function useElectron(writeFile, auth = { exists: false }) {
    window.electronAPI = {
        isElectron: true,
        getAutoSavePath: async (type, year) => `/자동저장/auto-save-${type}-${year}.json`,
        writeFile: vi.fn(writeFile),
        readAuthFile: async () => auth,
    }
}
const seed = (year) => {
    localStorage.setItem(`soilSampleLogs_${year}`, '[{"id":"a"}]')
    localStorage.setItem(`compostSampleLogs_${year}`, '[{"id":"b"},{"id":"c"}]')
    localStorage.setItem(`compostTestResults_${year}`, '{"b":{"n":1}}')
    localStorage.setItem(`soilTestResults_${year}`, '{"a_0_c0":{"pH":6}}')
    localStorage.setItem(`soilResultMirrorStale_${year}`, '1')
    localStorage.setItem(`soilResultMove_${year}`, '1')
    idb[`soil|${year}`] = { a_0_c0: { pH: 6 }, __layout__: LAYOUT }
}
const expectLocalKept = (year) => {
    expect(localStorage.getItem(`soilSampleLogs_${year}`)).not.toBeNull()
    expect(localStorage.getItem(`compostSampleLogs_${year}`)).not.toBeNull()
    expect(window.AnalysisDB.deleteYear).not.toHaveBeenCalled()
}

describe('전체 내보내기', () => {
    it('localStorage 와 IndexedDB 의 모든 연도를 담고 __layout__ 을 보존한다', async () => {
        seed(2022)
        localStorage.setItem('soilSampleLogs_2026', '[]')
        localStorage.setItem('waterSampleLogs_2022', '[1]')
        idb['soil|2021'] = { z_0_c0: { pH: 5 } }
        const { data, broken, resultsFailed } = await collectExport(TYPES)
        expect(Object.keys(data).sort()).toEqual(['compostSampleLogs_2022', 'compostTestResults_2022',
            'soilSampleLogs_2022', 'soilSampleLogs_2026', 'soilTestResults_2021', 'soilTestResults_2022'])
        expect(data.soilTestResults_2022.__layout__).toEqual(LAYOUT)
        expect(broken).toEqual([])
        expect(resultsFailed).toBe(false)
    })

    it('깨진 연도는 원문을 담고 알린다', async () => {
        localStorage.setItem('soilSampleLogs_2023', '[{"id":')
        const { data, broken } = await collectExport(TYPES)
        expect(data.soilSampleLogs_2023).toBe('[{"id":')
        expect(broken).toEqual(['soilSampleLogs_2023'])
    })

    it('검정결과 저장소를 못 열면 사본을 담고 표시한다', async () => {
        seed(2022)
        window.AnalysisDB.init.mockRejectedValue(new Error('열기 실패'))
        const { data, resultsFailed } = await collectExport(TYPES)
        expect(data.soilTestResults_2022).toEqual({ a_0_c0: { pH: 6 } })
        expect(resultsFailed).toBe(true)
    })
})

describe('연도 목록', () => {
    it('검정결과만 남은 연도와 깨진 연도도 나온다', async () => {
        idb['soil|2021'] = { a_0_c0: { pH: 6 }, __layout__: LAYOUT }
        localStorage.setItem('soilSampleLogs_2022', '깨짐')
        localStorage.setItem('soilSampleLogs_2023', '[]')
        localStorage.setItem('compostSampleLogs_2024', '[1,2]')
        expect(await collectYearInventory(TYPES)).toEqual([
            { year: 2021, count: 0, results: 1, broken: false },
            { year: 2022, count: 0, results: 0, broken: true },
            { year: 2024, count: 2, results: 0, broken: false },
        ])
    })
})

describe('연도 삭제', () => {
    it('검정결과와 사본·표시까지 지우고 다른 연도는 둔다', async () => {
        seed(2022); seed(2023)
        await purgeYearData(TYPES, 2022)
        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
        // 대장 키는 '[]'(지웠다는 표시)로 남고 나머지 2022 키는 없다
        expect(keys.filter(k => !k.endsWith('_2023')).sort()).toEqual(['compostSampleLogs_2022', 'soilSampleLogs_2022'])
        expect(localStorage.getItem('soilSampleLogs_2022')).toBe('[]')
        expect(keys).toHaveLength(8)
        expect((await collectYearInventory(TYPES)).map(r => r.year)).toEqual([2023])
        expect(Object.keys(idb)).toEqual(['soil|2023'])
    })

    it('모든 종을 조회한 뒤 클라우드 → 로컬 순으로 지운다', async () => {
        seed(2022); useCloud()
        cloud.soil = { documents: [{ id: 's1' }], fromCache: false }
        cloud.compost = { documents: [{ id: 'c1' }], fromCache: false }
        expect(await purgeYearData(TYPES, 2022)).toEqual({ cloud: 2 })
        expect(order).toEqual(['cloud:soil:s1', 'cloud:compost:c1', 'idb:soil', 'idb:compost'])
    })

    it.each([['조회 실패', { documents: [], fromCache: false, failed: true }],
        ['캐시 응답', { documents: [{ id: 'c1' }], fromCache: true }]])('뒤 종의 %s 면 아무것도 지우지 않는다', async (_n, res) => {
        seed(2022); useCloud()
        cloud.soil = { documents: [{ id: 's1' }], fromCache: false }
        cloud.compost = res
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('확인하지 못해')
        expect(window.firestoreDb.delete).not.toHaveBeenCalled()
        expectLocalKept(2022)
    })

    it('클라우드 문서 삭제가 false 면 멈추고 로컬을 남긴다', async () => {
        seed(2022); useCloud()
        cloud.soil = { documents: [{ id: 's1' }, { id: 's2' }], fromCache: false }
        window.firestoreDb.delete.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('2건 중 1건')
        expectLocalKept(2022)
    })

    it('클라우드 설정은 있는데 연결되지 않았으면 중단한다', async () => {
        seed(2022)
        localStorage.setItem('firebase_config', '{"apiKey":"k","projectId":"p"}')
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('연결되지 않아')
        localStorage.removeItem('firebase_config')
        useElectron(async () => ({ success: true }), { exists: true, content: '{"apiKey":"k","projectId":"p"}' })
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('연결되지 않아')
        expectLocalKept(2022)
    })

    it('값이 빈 설정·인증 파일은 클라우드 설정으로 보지 않는다', async () => {
        seed(2022)
        localStorage.setItem('firebase_config', '{"apiKey":"","projectId":""}')
        useElectron(async () => ({ success: true }), { exists: true, content: '{"apiKey":"","projectId":""}' })
        expect(await purgeYearData(TYPES, 2022)).toEqual({ cloud: 0 })
        expect(window.electronAPI.writeFile).toHaveBeenCalledTimes(2)
    })

    it('검정결과 저장소를 못 열면 중단한다', async () => {
        seed(2022); useCloud()
        cloud.soil = { documents: [{ id: 's1' }], fromCache: false }
        window.AnalysisDB.init.mockRejectedValue(new Error('열기 실패'))
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('검정결과')
        expect(window.firestoreDb.delete).not.toHaveBeenCalled()
        expectLocalKept(2022)
    })

    it('자동저장 파일을 못 비우면 실패로 알리고 목록에 남긴다', async () => {
        seed(2022)
        useElectron(async () => ({ success: false, error: '거부' }))
        await expect(purgeYearData(TYPES, 2022)).rejects.toThrow('/자동저장/auto-save-soil-2022.json')
        expectLocalKept(2022)
    })
})

describe('getAllWithMeta 실패 표시', () => {
    let db
    beforeAll(async () => {
        const before = window.firestoreDb
        await import('../../src/shared/firestore-db.js')
        db = window.firestoreDb
        window.firestoreDb = before
    })
    const config = window.firebaseConfig
    afterEach(() => { window.firebaseConfig = config })

    it.each([
        ['꺼짐', { isEnabled: () => false }],
        ['db 없음', { isEnabled: () => true, getDb: () => null }],
        ['조회 오류', { isEnabled: () => true, getDb: () => ({ collection: () => ({ get: async () => { throw new Error('x') } }) }) }],
    ])('%s → failed, getAll 은 그대로 빈 배열', async (_n, cfg) => {
        window.firebaseConfig = cfg
        expect(await db.getAllWithMeta('soil', 2022)).toMatchObject({ documents: [], failed: true })
        expect(await db.getAll('soil', 2022)).toEqual([])
    })

    it('정말 비었으면 failed 가 없다', async () => {
        window.firebaseConfig = { isEnabled: () => true, getDb: () => ({ collection: () => ({ get: async () => ({ metadata: { fromCache: false }, forEach() {} }) }) }) }
        expect((await db.getAllWithMeta('soil', 2022)).failed).toBeFalsy()
    })
})
