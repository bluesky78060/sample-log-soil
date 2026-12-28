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

describe('JSON 「추가」 — 새 ID로 떼어 낸 사본은 기존 그룹·묶음·액비 짝에서도 떨어진다', () => {
    const merge = (cur, loaded, dedupe) => window.SampleUtils.mergeJSONDataDetailed(cur, loaded, dedupe)
    const cur = [
        { id: 's1', groupId: 'G', sampleBundleId: 'B', pairId: 'P', name: '원본' },
        { id: 's2', groupId: 'G', sampleBundleId: 'B', pairId: 'P', name: '원본2' },
    ]

    it('사본의 groupId·sampleBundleId·pairId는 새 값, 원본은 그대로', () => {
        const { data } = merge(cur, [{ ...cur[0], name: '다른대장' }], true)
        const copy = data.find(l => l.name === '다른대장')
        for (const k of ['groupId', 'sampleBundleId', 'pairId']) expect(copy[k]).not.toBe(cur[0][k])
        expect(data.filter(l => l.groupId === 'G').map(l => l.id).sort()).toEqual(['s1', 's2'])
    })

    it('같은 가져온 그룹의 사본들(과 함께 온 새 기록)은 한 새 그룹으로 묶인다', () => {
        const { data } = merge(cur, [{ ...cur[0], name: 'x1' }, { ...cur[1], name: 'x2' }, { id: 'n', groupId: 'G', name: '새' }], true)
        const imported = data.filter(l => ['x1', 'x2', '새'].includes(l.name))
        expect(new Set(imported.map(l => l.groupId)).size).toBe(1)
        expect(imported[0].groupId).not.toBe('G')
    })

    it('떼어 낸 사본이 없으면 새 기록은 예전처럼 기존 그룹에 붙고, 입력은 바꾸지 않는다', () => {
        const loaded = [{ id: 'n', groupId: 'G', name: '새' }]
        const { data } = merge(cur, loaded, true)
        expect(data.find(l => l.id === 'n').groupId).toBe('G')
        const loaded2 = [{ ...cur[0], name: '다른' }, { id: 'n2', groupId: 'G' }]
        merge(cur, loaded2, true)
        expect(loaded2[1].groupId).toBe('G')
    })
})
