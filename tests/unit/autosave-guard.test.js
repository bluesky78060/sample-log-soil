import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'

// SLS-1-335: 자동저장이 백업 파일의 접수를 빈 목록이나 몇 건으로 덮던 결함의 회귀 가드
const files = new Map()
let failRead, writes
const pathOf = (type, year, folder = '/a') => `${folder}/auto-save-${type}-${year}.json`

beforeAll(async () => {
    window.electronAPI = { isElectron: true }
    await import('../../src/shared/file-api.js')
    await import('../../src/shared/utils.js')
    await import('../../src/shared/BaseSampleManager.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/shared/compost-pair.js')
    await import('../../src/compost/compost-script.js')
})

let folder
beforeEach(() => {
    localStorage.clear()
    files.clear()
    failRead = false
    writes = []
    folder = '/a'
    document.body.innerHTML = ''
    window.isElectron = true
    window.showToast = vi.fn()
    window.confirm = vi.fn(() => true)
    Object.assign(window.electronAPI, {
        getAutoSavePath: async (type, year) => pathOf(type, year, folder),
        getAutoSaveFolder: async () => folder,
        selectAutoSaveFolder: async () => { folder = '/b'; return { success: true, folder } },
        readAuthFile: async () => ({ exists: false }),
        readFile: async (p) => {
            if (failRead) return { success: false, error: 'EIO' }
            return files.has(p) ? { success: true, content: files.get(p) } : { success: false, notFound: true }
        },
        writeFile: async (p, content) => { writes.push(p); files.set(p, content); return { success: true } }
    })
})
afterEach(() => {
    vi.useRealTimers()
    window.firebaseConfig = { isEnabled: () => false }
    window.firestoreDb = { isEnabled: () => false }
})

const rec = (id, over = {}) => ({ id, receptionNumber: id, name: `가명${id}`, ...over })
const backup = (type, year, logs, f) => files.set(pathOf(type, year, f), JSON.stringify({ version: '2.0', data: logs }))
const inFile = (type, year, f) => {
    const parsed = JSON.parse(files.get(pathOf(type, year, f)))
    return (parsed.data || parsed).map(l => l.id)
}
const ids = (m) => m.sampleLogs.map(l => l.id)
const toasts = () => window.showToast.mock.calls.map(c => c[0]).join('\n')

function manager(type = 'compost') {
    const m = type === 'soil' ? new window.SoilSampleManager() : new window.CompostSampleManager()
    Object.assign(m, { filterAndRenderLogs: vi.fn(), updateRecordCount: vi.fn(), refreshLiquidNotes: vi.fn(),
        generateNextReceptionNumber: () => '1', log: () => {}, triggerAutoSave: vi.fn() })
    localStorage.setItem(`${type}AutoSaveEnabled`, 'true')
    return m
}
async function open(m, year) {
    m.selectedYear = String(year)
    await m.loadYearData(String(year))
}
async function add(m, log) {
    const change = m.beginLogChange()
    m.sampleLogs = [...m.sampleLogs, log]
    expect(m.commitLogChange(change)).toBe(true)
    await new Promise(r => setTimeout(r, 5))
}

describe.each(['soil', 'compost'])('%s 자동저장 파일 보호', (type) => {
    const KEY = `${type}SampleLogs_2025`

    it('저장값이 없는 연도로 바꾸면 백업을 되살리고, 3초 뒤 저장도 비우지 않는다', async () => {
        backup(type, 2025, [rec('1'), rec('2')])
        const m = manager(type)
        await open(m, 2026)
        await open(m, 2025)
        expect(ids(m)).toEqual(['1', '2'])
        expect(JSON.parse(localStorage.getItem(KEY)).map(l => l.id)).toEqual(['1', '2'])
        expect(window.confirm).not.toHaveBeenCalled()
        await m.performAutoSave()
        expect(inFile(type, 2025)).toEqual(['1', '2'])
    })

    it('저장값이 깨졌어도 백업에서 되살린다', async () => {
        localStorage.setItem(KEY, '[{"id":')
        backup(type, 2025, [rec('1')])
        const m = manager(type)
        await open(m, 2025)
        expect(ids(m)).toEqual(['1'])
    })

    it('저장값이 없거나 깨졌고 백업도 없으면 빈 목록을 쓰지 않는다', async () => {
        const m = manager(type)
        await open(m, 2025)
        await m.performAutoSave()
        localStorage.setItem(KEY, '{')
        await open(m, 2025)
        await m.performAutoSave()
        expect(writes).toEqual([])
    })

    it('방금 만든 파일은 낯선 파일이 아니다 — 등록 직후 지워도 묻지 않고 되살리지 않는다', async () => {
        const m = manager(type)
        await open(m, 2025)
        await add(m, rec('1'))
        if (!files.has(pathOf(type, 2025))) await m.performAutoSave()   // 파일은 딱 한 번 쓴다
        expect(inFile(type, 2025)).toEqual(['1'])
        const change = m.beginLogChange()
        m.sampleLogs = []
        expect(m.commitLogChange(change)).toBe(true)
        await m.performAutoSave()
        expect(window.confirm).not.toHaveBeenCalled()
        expect(ids(m)).toEqual([])
        expect(inFile(type, 2025)).toEqual([])
    })

    it('사용자가 전부 지운 빈 목록은 파일에도 쓴다', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('1')]))
        backup(type, 2025, [rec('1')])
        const m = manager(type)
        await open(m, 2025)
        const change = m.beginLogChange()
        m.sampleLogs = []
        m.commitLogChange(change)
        await vi.waitFor(() => expect(inFile(type, 2025)).toEqual([]))
        await open(m, 2025)
        expect(ids(m)).toEqual([])
        expect(window.confirm).not.toHaveBeenCalled()
    })

    it('읽지 못한 파일에는 쓰지 않고 한 번만 알린다', async () => {
        backup(type, 2025, [rec('1')])
        failRead = true
        const m = manager(type)
        await open(m, 2025)
        await add(m, rec('9'))
        expect(writes).toEqual([])
        expect(window.showToast.mock.calls.filter(c => c[0].includes('읽지 못해')).length).toBe(1)
        failRead = false
        await m.autoSaveToFile()   // 다시 읽히면 확인을 거쳐 합친다
        expect(inFile(type, 2025).sort()).toEqual(['1', '9'])
    })

    it('빠져 있던 USB 를 다시 꽂아 파일이 나타나면 다시 확인한다', async () => {
        const write = window.electronAPI.writeFile
        window.electronAPI.writeFile = async () => ({ success: false })
        const m = manager(type)
        await open(m, 2025)
        await add(m, rec('9'))
        window.electronAPI.writeFile = write
        backup(type, 2025, [rec('1')])
        await add(m, rec('10'))
        expect(window.confirm).toHaveBeenCalledTimes(1)
        expect(inFile(type, 2025).sort()).toEqual(['1', '10', '9'])
    })

    it('깨진 백업 파일도 덮지 않는다', async () => {
        files.set(pathOf(type, 2025), '{"data":[')
        const m = manager(type)
        await open(m, 2025)
        await add(m, rec('9'))
        expect(files.get(pathOf(type, 2025))).toBe('{"data":[')
    })

    it('목록에 없는 접수가 백업에 있으면 물어보고, 취소하면 덮지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('9')]))
        backup(type, 2025, [rec('1'), rec('2')])
        window.confirm = vi.fn(() => false)
        const m = manager(type)
        await open(m, 2025)
        await add(m, rec('10'))
        expect(inFile(type, 2025)).toEqual(['1', '2'])
        expect(window.confirm).toHaveBeenCalledTimes(1)

        window.confirm = vi.fn(() => true)
        await m.startAutoSave()   // 토글·폴더 버튼은 다시 묻는다
        expect(inFile(type, 2025).sort()).toEqual(['1', '10', '2', '9'])
        expect(ids(m).sort()).toEqual(['1', '10', '2', '9'])
    })

    it('연도 삭제([] 파일 + 키 없음) 뒤 다시 열면 비어 있고, 새 접수는 저장된다', async () => {
        files.set(pathOf(type, 2025), '[]')
        const m = manager(type)
        await open(m, 2025)
        expect(ids(m)).toEqual([])
        expect(window.confirm).not.toHaveBeenCalled()
        await add(m, rec('9'))
        await m.performAutoSave()
        expect(inFile(type, 2025)).toEqual(['9'])
    })

    it('연도 삭제 뒤 옛 폴더의 백업은 묻지 않고 되살리지 않는다', async () => {
        localStorage.setItem(KEY, '[]')   // 연도 삭제가 남기는 표시
        backup(type, 2025, [rec('1')])
        window.confirm = vi.fn(() => false)
        const m = manager(type)
        await open(m, 2025)
        expect(window.confirm).toHaveBeenCalledTimes(1)
        expect(ids(m)).toEqual([])
    })

    it('껐다 다시 켜면 파일을 다시 확인한다 — 그새 늘어난 접수를 덮지 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('1')]))
        backup(type, 2025, [rec('1')])
        const m = manager(type)
        await open(m, 2025)
        backup(type, 2025, [rec('1'), rec('2')])
        window.confirm = vi.fn(() => false)
        await m.startAutoSave()
        expect(inFile(type, 2025)).toEqual(['1', '2'])
    })

    it('자동저장이 꺼져 있으면 묻지도 쓰지도 않는다', async () => {
        localStorage.setItem(KEY, JSON.stringify([rec('9')]))
        backup(type, 2025, [rec('1')])
        const m = manager(type)
        localStorage.setItem(`${type}AutoSaveEnabled`, 'false')
        await open(m, 2025)
        await add(m, rec('10'))
        expect(window.confirm).not.toHaveBeenCalled()
        expect(inFile(type, 2025)).toEqual(['1'])
    })
})

describe('ID 없이 저장된 옛 대장', () => {
    it('이번에 붙인 id가 파일과 달라도 같은 접수로 본다', async () => {
        localStorage.setItem('compostSampleLogs_2025', JSON.stringify([{ receptionNumber: '1', name: '가명' }]))
        backup('compost', 2025, [{ id: 'other', receptionNumber: '1', name: '가명' }])
        const m = manager()
        await open(m, 2025)
        expect(m.sampleLogs).toHaveLength(1)
        expect(window.confirm).not.toHaveBeenCalled()
    })
})

describe('클라우드를 쓰는 PC', () => {
    const cloud = (documents, fromCache = false) => {
        window.firebaseConfig = { isEnabled: () => true }
        window.firestoreDb = { isEnabled: () => true, batchSave: vi.fn(async () => true), getAllWithMeta: async () => ({ documents, fromCache }) }
    }

    it('빈 응답(오류 포함)이면 되살리지도 덮지도 않고 알린다', async () => {
        cloud([])
        backup('compost', 2025, [rec('1'), rec('2')])
        const m = manager()
        await open(m, 2025)
        await add(m, rec('9'))
        expect(ids(m)).toEqual(['9'])
        expect(inFile('compost', 2025)).toEqual(['1', '2'])
        expect(window.confirm).not.toHaveBeenCalled()
        expect(toasts()).toContain('목록에 없는 접수 2건')
    })

    it('설정은 있는데 연결하지 못한 상태에서도 되살리지 않는다', async () => {
        window.electronAPI.readAuthFile = async () => ({ exists: true, content: '{"apiKey":"k","projectId":"p"}' })
        backup('compost', 2025, [rec('1')])
        const m = manager()
        await open(m, 2025)
        expect(ids(m)).toEqual([])
        expect(inFile('compost', 2025)).toEqual(['1'])
    })

    it('서버에서 지워진 것이 확인된 접수는 백업에서도 빠진다 — 자동저장이 멈추지 않는다', async () => {
        cloud([rec('1', { syncedAt: 1 })])
        backup('compost', 2025, [rec('1', { syncedAt: 1 }), rec('2', { syncedAt: 1 })])
        const m = manager()
        await open(m, 2025)
        await m.performAutoSave()
        expect(inFile('compost', 2025)).toEqual(['1'])
    })

    it('캐시 응답이면 지워졌다고 보지 않는다', async () => {
        cloud([rec('1', { syncedAt: 1 })], true)
        backup('compost', 2025, [rec('1', { syncedAt: 1 }), rec('2', { syncedAt: 1 })])
        const m = manager()
        await open(m, 2025)
        await m.performAutoSave()
        expect(inFile('compost', 2025)).toEqual(['1', '2'])
    })
})

describe('연도 경합', () => {
    it('파일을 읽는 사이 연도가 바뀌면 앞 연도 백업을 새 연도에 넣지 않는다', async () => {
        backup('compost', 2025, [rec('old')])
        const read = window.electronAPI.readFile
        let release
        const gate = new Promise(r => { release = r })
        window.electronAPI.readFile = async (p) => { if (p.includes('2025')) await gate; return read(p) }
        const m = manager()
        const first = open(m, 2025)
        await new Promise(r => setTimeout(r, 5))
        const second = open(m, 2026)
        await second
        release()
        await first
        expect(ids(m)).toEqual([])
        expect(localStorage.getItem('compostSampleLogs_2026')).toBeNull()
        expect(writes).toEqual([])
    })

    it('새 연도 목록을 기다리는 동안 옛 목록을 새 연도 파일에 쓰지 않는다', async () => {
        localStorage.setItem('compostSampleLogs_2025', JSON.stringify([rec('old')]))
        const m = manager()
        await open(m, 2025)
        m.selectedYear = '2026'
        await m.autoSaveToFile()
        expect(writes).toEqual([])
    })
})

describe('폴더 선택·토글', () => {
    const setup = async () => {
        document.body.innerHTML = '<input type="checkbox" id="autoSaveToggle"><button id="selectAutoSaveFolderBtn"></button><div id="autoSaveStatus"><span class="status-text"></span></div>'
        const m = manager()
        await open(m, 2025)
        m.setupAutoSaveHandlers()
        return m
    }

    it('기존 백업이 있는 폴더를 고르면 먼저 되살린다', async () => {
        backup('compost', 2025, [rec('1')], '/b')
        const m = await setup()
        document.getElementById('autoSaveToggle').checked = true
        document.getElementById('selectAutoSaveFolderBtn').click()
        await vi.waitFor(() => expect(ids(m)).toEqual(['1']))
        await vi.waitFor(() => expect(writes).toEqual([pathOf('compost', 2025, '/b')]))
        expect(inFile('compost', 2025, '/b')).toEqual(['1'])
    })

    it('토글을 켤 때 막히면 활성화됐다고 하지 않고 오류를 표시한다', async () => {
        const m = await setup()
        await add(m, rec('9'))
        files.set(pathOf('compost', 2025, '/a'), 'x')
        m._autoSaveCheckedPath = null
        writes = []
        const toggle = document.getElementById('autoSaveToggle')
        toggle.checked = true
        toggle.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(toasts()).toContain('읽지 못해'))
        await new Promise(r => setTimeout(r, 5))
        expect(writes).toEqual([])
        expect(toasts()).not.toContain('활성화되었습니다')
        expect(document.getElementById('autoSaveStatus').classList.contains('error')).toBe(true)
    })
})

describe('웹 파일 핸들', () => {
    it('연도 키 판정을 걸지 않는다', async () => {
        const m = manager('soil')
        window.isElectron = false
        const write = vi.fn()
        m.autoSaveFileHandle = { createWritable: async () => ({ write, close: async () => {} }) }
        expect(await m.autoSaveToFile()).toBe(true)
        expect(JSON.parse(write.mock.calls[0][0]).data).toEqual([])
    })
})
