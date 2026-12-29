import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// SLS-1-328: 올해 데이터가 없으면 작년 대장이 열려 새해 접수가 작년에 저장됐다
beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/shared/utils.js')
})

let manager
beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2027, 0, 2, 10))
    manager = new window.BaseSampleManager({
        moduleKey: 'test', moduleName: '테스트', storageKey: 'testSampleLogs', autoSaveFile: 'test-autosave.json'
    })
})
afterEach(() => { vi.useRealTimers() })

describe('처음 여는 연도', () => {
    it('작년 데이터만 있어도 올해를 연다', async () => {
        localStorage.setItem('testSampleLogs_2026', JSON.stringify([{ id: 'a' }]))
        for (const m of ['initFirebase', 'initAutoSave', 'loadYearData']) manager[m] = vi.fn()
        for (const m of ['initUI', 'syncYearSelects', 'setupEventListeners', 'setupTypeSpecificEvents', 'handleHashChange']) manager[m] = () => {}
        await manager.init()
        expect(manager.loadYearData).toHaveBeenCalledWith('2027')
    })

    it('연도 없는 옛 키는 연도별 대장이 하나도 없을 때만 올해로 옮긴다', () => {
        localStorage.setItem('testSampleLogs', JSON.stringify([{ id: 'old' }]))
        manager.selectedYear = '2027'
        manager.migrateYearlessData()
        expect(JSON.parse(localStorage.getItem('testSampleLogs_2027'))).toEqual([{ id: 'old' }])

        localStorage.removeItem('testSampleLogs_2027')
        localStorage.setItem('testSampleLogs_2026', '[]')
        manager.migrateYearlessData()
        expect(localStorage.getItem('testSampleLogs_2027')).toBeNull()
    })
})

describe('자동 저장 폴더 버튼', () => {
    it('누른 시점의 연도 파일을 쓴다 — 시작 연도를 고정하면 다른 연도 목록이 올해 파일에 섞인다', async () => {
        document.body.innerHTML = '<button id="selectAutoSaveFolderBtn"></button>'
        const getAutoSavePath = vi.fn(async () => '/tmp/x.json')
        window.isElectron = true
        window.electronAPI = { selectAutoSaveFolder: async () => ({ success: true, folder: '/tmp' }), getAutoSavePath }
        let year = '2027'
        window.SampleUtils.setupAutoSaveFolderButton({ moduleKey: 'soil', FileAPI: {}, getSelectedYear: () => year })
        year = '2026'
        document.getElementById('selectAutoSaveFolderBtn').click()
        await vi.waitFor(() => expect(getAutoSavePath).toHaveBeenCalledWith('soil', '2026'))
        delete window.isElectron
        delete window.electronAPI
    })
})
