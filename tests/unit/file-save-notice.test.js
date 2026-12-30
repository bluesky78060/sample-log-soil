import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

// SLS-1-336: 취소는 null, 실패는 false — 실패만 화면에 알린다.
let api
beforeAll(async () => {
    window.electronAPI = { isElectron: true }
    await import('../../src/shared/file-api.js')
    await import('../../src/shared/utils.js')
    await import('../../src/shared/BaseSampleManager.js')
})
beforeEach(() => {
    api = window.electronAPI
    api.saveFileDialog = async () => '/x/a.json'
    api.openFileDialog = async () => '/x/a.json'
    api.writeFile = async () => ({ success: false, error: 'x' })
    api.readFile = async () => ({ success: false, error: 'x' })
})
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); document.body.innerHTML = '' })

const saveJson = (showToast) => window.SampleUtils.saveJSON({
    sampleType: '토양', data: [{ id: '1' }], FileAPI: window.createFileAPI('soil'), filePrefix: 'x', showToast
})

async function clickLoad() {
    const showToast = vi.fn()
    const btn = document.createElement('button')
    const FileAPI = window.createFileAPI('soil')
    const open = vi.spyOn(FileAPI, 'openFile')
    window.SampleUtils.setupElectronLoadHandler({ buttonElement: btn, FileAPI, getData: () => [], setData: vi.fn(), saveData: vi.fn(), renderData: vi.fn(), showToast })
    btn.click()
    await open.mock.results[0].value
    await new Promise(r => setTimeout(r))
    return showToast
}

describe('저장·열기 실패 안내', () => {
    it('저장 실패는 오류로 알린다', async () => {
        const toast = vi.fn()
        expect(await saveJson(toast)).toBe(false)
        expect(toast).toHaveBeenCalledWith(expect.stringContaining('저장하지 못했습니다'), 'error')
    })
    it('저장 취소는 알리지 않는다', async () => {
        api.saveFileDialog = async () => null
        const toast = vi.fn()
        expect(await saveJson(toast)).toBe(null)
        expect(toast).not.toHaveBeenCalled()
    })
    it('열기 실패는 알리고 취소는 알리지 않는다', async () => {
        expect(await clickLoad()).toHaveBeenCalledWith(expect.stringContaining('열지 못했습니다'), 'error')
        api.openFileDialog = async () => null
        expect(await clickLoad()).not.toHaveBeenCalled()
    })
})

describe('자동저장 실패 표시', () => {
    it('실패하면 상태가 error, 다음에 성공하면 active 로 돌아온다', async () => {
        document.body.innerHTML = '<div id="autoSaveStatus"><span class="status-text"></span></div>'
        localStorage.setItem('soilAutoSaveEnabled', 'true')
        const fake = Object.assign(Object.create(window.BaseSampleManager.prototype), {
            moduleKey: 'soil', storageKey: 'soilSampleLogs', selectedYear: '2026', _lastLogsKey: 'soilSampleLogs_2026',
            sampleLogs: [{ id: '1' }], log: () => {},
            FileAPI: { autoSavePath: '/x/auto-save-soil-2026.json', loadAutoSave: async () => null, autoSave: async () => false }
        })
        const status = document.getElementById('autoSaveStatus')
        await fake.performAutoSave()
        expect(status.classList.contains('error')).toBe(true)
        fake.FileAPI.autoSave = async () => true
        await fake.performAutoSave()
        expect(status.classList.contains('error')).toBe(false)
        expect(status.classList.contains('active')).toBe(true)
    })
})
