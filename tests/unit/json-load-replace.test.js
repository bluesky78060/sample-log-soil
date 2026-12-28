import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'

// SLS-1-325: JSON 불러오기에서 「대체」를 고르면 그 뜻이 저장까지 가야 한다 — 병합하면 다른 창의 새 접수가 조용히 남는다.

beforeAll(async () => { await import('../../src/shared/utils.js') })
afterEach(() => vi.restoreAllMocks())

const rec = (id) => ({ id, receptionNumber: id })

async function load({ current, confirmAnswer, electron = false }) {
    const setData = vi.fn()
    vi.spyOn(window, 'confirm').mockReturnValue(confirmAnswer)
    const common = { getData: () => current, setData, saveData: () => true, renderData: () => {}, showToast: () => {} }
    const text = JSON.stringify([rec('9')])
    if (electron) {
        const btn = document.createElement('button')
        window.SampleUtils.setupElectronLoadHandler({ buttonElement: btn, FileAPI: { openFile: async () => text }, ...common })
        btn.dispatchEvent(new Event('click'))
    } else {
        const input = document.createElement('input')
        window.SampleUtils.setupJSONLoadHandler({ inputElement: input, ...common })
        Object.defineProperty(input, 'files', { value: [{ text: async () => text }] })
        input.dispatchEvent(new Event('change'))
    }
    await vi.waitFor(() => expect(setData).toHaveBeenCalled())
    return setData.mock.calls[0]
}

describe('JSON 불러오기 — 대체 뜻을 setData에 알린다', () => {
    it('파일: 확인창에서 취소(대체)하면 { replace: true }', async () => {
        const [, opts] = await load({ current: [rec('1')], confirmAnswer: false })
        expect(opts).toEqual({ replace: true })
    })
    it('Electron 파일 메뉴도 같다', async () => {
        const [, opts] = await load({ current: [rec('1')], confirmAnswer: false, electron: true })
        expect(opts).toEqual({ replace: true })
    })
    it('추가를 고르면 replace가 없다', async () => {
        const [, opts] = await load({ current: [rec('1')], confirmAnswer: true })
        expect(opts).toBeUndefined()
    })
    it('대장이 비어 있으면(묻지 않음) 대체가 아니다 — 그새 다른 창이 넣은 접수를 지우지 않는다', async () => {
        const [, opts] = await load({ current: [], confirmAnswer: false })
        expect(opts?.replace).toBeFalsy()
    })
})

describe('JSON 「추가」 — 같은 ID인데 내용이 다른 접수를 버리거나 같은 ID 두 건으로 두지 않는다', () => {
    beforeAll(async () => { await import('../../src/shared/BaseSampleManager.js') })
    const merge = (cur, loaded, dedupe) => window.SampleUtils.mergeJSONDataDetailed(cur, loaded, dedupe)

    it('같은 ID인데 내용이 다르면(다른 대장에서 따로 고친 사본) 둘 다 남고 ID가 갈린다', () => {
        const mine = { id: 'x', receptionNumber: '1', name: '이 대장에서 고침' }
        const other = { id: 'x', receptionNumber: '1', name: '옛접수' }
        for (const dedupe of [true, false]) {
            const { data, renamed } = merge([mine], [other], dedupe)
            expect(data).toHaveLength(2)
            expect(new Set(data.map(l => l.id)).size).toBe(2)
            expect(data.map(l => l.name).sort()).toEqual(['옛접수', '이 대장에서 고침'])
            expect(renamed).toBe(1)
        }
    })

    it('ID와 업무 값이 같으면 중복 제거는 예전처럼 버린다 (동기화 메타데이터만 달라도)', () => {
        const { data, renamed } = merge([{ id: 'a', name: '가', syncedAt: 1 }], [{ id: 'a', name: '가', syncedAt: 2 }], true)
        expect(data).toHaveLength(1)
        expect(renamed).toBe(0)
    })

    it('중복 제거가 없으면 같은 ID 두 건이 되지 않게 새 ID로 더한다', () => {
        const { data } = merge([{ id: 'a', name: '가' }], [{ id: 'a', name: '가' }, { id: 'a', name: '나' }], false)
        expect(data).toHaveLength(3)
        expect(new Set(data.map(l => l.id)).size).toBe(3)
    })

    it('새 ID를 준 건이 있으면 불러오기 안내가 알린다', async () => {
        const toast = vi.fn()
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        const input = document.createElement('input')
        window.SampleUtils.setupJSONLoadHandler({ inputElement: input, getData: () => [{ id: '9', name: '이창' }], setData: () => {},
            saveData: () => true, renderData: () => {}, showToast: toast, deduplicateById: true })
        Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify([{ id: '9', name: '다른대장' }]) }] })
        input.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(toast).toHaveBeenCalled())
        expect(toast.mock.calls[0][0]).toContain('내용이 다른 1건')
        expect(toast.mock.calls[0][1]).toBe('warning')
    })
})
