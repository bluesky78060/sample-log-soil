import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest'

// SLS-1-317 B6: Firebase 모드에서 연도를 빠르게 두 번 바꾸면 늦게 끝난 앞 연도 읽기가 화면을 덮었다
beforeAll(async () => {
    await import('../../src/shared/sync-utils.js')
    await import('../../src/shared/BaseSampleManager.js')
})

let manager
let autoSaves
beforeEach(() => {
    localStorage.clear()
    manager = new window.BaseSampleManager({
        moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'test-autosave.json'
    })
    manager.filterAndRenderLogs = () => {}
    manager.updateRecordCount = () => {}
    autoSaves = []
    manager.triggerAutoSave = () => { autoSaves.push(manager.sampleLogs.map(l => l.id)) }
    manager._firebaseCache = new Map()
    manager._firebaseCacheTTL = 0
    manager._firebaseCacheMax = 10
    window.firebaseConfig = { isEnabled: () => true }
})
afterEach(() => { delete window.firebaseConfig })

const delay = (ms) => new Promise(r => setTimeout(r, ms))

describe('연도 전환 경합', () => {
    it('나중에 고른 연도의 자료가 남는다 — 늦게 끝난 앞 연도 읽기가 덮지 않는다', async () => {
        manager.loadFromFirebase = async (year) => {
            if (year === '2025') { await delay(30); return { data: [{ id: 'old-2025', updatedAt: '2025-01-01' }] } }
            await delay(1)
            return { data: [{ id: 'new-2026', updatedAt: '2026-01-01' }] }
        }
        const first = manager.loadYearData('2025')
        manager.selectedYear = '2026'
        const second = manager.loadYearData('2026')
        await Promise.all([first, second])
        expect(manager.sampleLogs.map(l => l.id)).toEqual(['new-2026'])
        // 화면 자료로 자동 저장할 때도 늦은 앞 연도 자료를 쓰지 않는다
        expect(autoSaves.every(ids => !ids.includes('old-2025'))).toBe(true)
    })

    it('차례대로 끝나면 둘 다 반영된다(마지막 연도가 남는다)', async () => {
        manager.loadFromFirebase = async (year) => ({ data: [{ id: `r-${year}`, updatedAt: `${year}-01-01` }] })
        await manager.loadYearData('2025')
        expect(manager.sampleLogs.map(l => l.id)).toEqual(['r-2025'])
        await manager.loadYearData('2026')
        expect(manager.sampleLogs.map(l => l.id)).toEqual(['r-2026'])
    })
})
