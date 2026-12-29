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

describe('JSON 「추가」 — 이미 있는 ID는 불러오지 않는다 (사본을 만들지 않는다)', () => {
    beforeAll(async () => { await import('../../src/shared/BaseSampleManager.js') })
    const merge = (cur, loaded, dedupe) => window.SampleUtils.mergeJSONDataDetailed(cur, loaded, dedupe)

    it('같은 ID인데 내용이 다르면 지금 것을 두고 그 건은 불러오지 않는다 — 건수와 건을 돌려준다', () => {
        const mine = { id: 'x', receptionNumber: '1', name: '이 대장에서 고침' }
        const other = { id: 'x', receptionNumber: '1', name: '옛접수' }
        for (const dedupe of [true, false]) {
            const r = merge([mine], [other], dedupe)
            expect(r.data).toEqual([mine])
            expect(r.data[0]).toBe(mine)
            expect(r).toMatchObject({ added: 0, same: 0, conflicts: [other] })
        }
    })

    it('ID 자료형만 달라도(1 과 "1") 같은 접수다', () => {
        const r = merge([{ id: '1', name: '가' }], [{ id: 1, name: '나' }], true)
        expect(r.data).toHaveLength(1)
        expect(r.conflicts).toHaveLength(1)
    })

    it('ID와 업무 값이 같으면 조용히 건너뛴다 (동기화 메타데이터만 달라도, 중복 제거 여부와 무관하게)', () => {
        for (const dedupe of [true, false]) {
            const r = merge([{ id: 'a', name: '가', syncedAt: 1 }], [{ id: 'a', name: '가', syncedAt: 2 }], dedupe)
            expect(r.data).toHaveLength(1)
            expect(r).toMatchObject({ added: 0, same: 1, conflicts: [] })
        }
    })

    it('파일 안에 같은 ID가 두 번 있어도 한 건만 들어온다', () => {
        const r = merge([{ id: 'k' }], [{ id: 'a', name: '가' }, { id: 'a', name: '가' }, { id: 'a', name: '나' }], false)
        expect(r.data.map(l => l.id)).toEqual(['k', 'a'])
        expect(r).toMatchObject({ added: 1, same: 1 })
        expect(r.conflicts.map(l => l.name)).toEqual(['나'])
    })

    it('새 접수는 그룹·묶음·짝 값을 그대로 달고 들어오고, 입력과 기존 기록은 바뀌지 않는다', () => {
        const cur = [{ id: 's1', groupId: 'G', sampleBundleId: 'B', pairId: 'P', name: '원본' }]
        const loaded = [{ ...cur[0], name: '다른대장' }, { id: 'n', groupId: 'G', sampleBundleId: 'B', pairId: 'P', name: '새' }]
        const snapshot = JSON.stringify([cur, loaded])
        const r = merge(cur, loaded, true)
        expect(r.data.map(l => l.id)).toEqual(['n', 's1'])
        expect(r.data.find(l => l.id === 'n')).toEqual(loaded[1])
        expect(JSON.stringify([cur, loaded])).toBe(snapshot)
    })

    it('3차 리뷰 MAJOR 2: 같은 백업을 다시 추가해도 늘지 않는다 (내용 다른 a + 신규 n, 같은 그룹·묶음)', () => {
        const cur = [{ id: 'a', receptionNumber: '1', groupId: 'G', sampleBundleId: 'B', name: '원본' }]
        const backup = [
            { id: 'a', receptionNumber: '1', groupId: 'G', sampleBundleId: 'B', name: '다른내용' },
            { id: 'n', receptionNumber: '2', groupId: 'G', sampleBundleId: 'B', name: '신규' },
        ]
        for (const dedupe of [true, false]) {
            const once = merge(cur, backup, dedupe)
            expect(once.data.map(l => l.id).sort()).toEqual(['a', 'n'])
            expect(once).toMatchObject({ added: 1, same: 0 })
            const twice = merge(once.data, backup, dedupe)
            expect(twice.data.map(l => l.id).sort()).toEqual(['a', 'n'])
            expect(twice).toMatchObject({ added: 0, same: 1 })
            expect(twice.conflicts.map(l => l.name)).toEqual(['다른내용'])
            const thrice = merge(twice.data, backup, dedupe)
            expect(thrice.data).toHaveLength(2)
            expect(thrice.data.find(l => l.id === 'a').name).toBe('원본')
        }
    })
})

describe('JSON 「추가」 안내 — 실제로 더한 건수만 세고, 불러오지 않은 건은 건수와 접수번호로 알린다', () => {
    beforeAll(async () => { await import('../../src/shared/BaseSampleManager.js') })

    async function add(current, loaded) {
        const toast = vi.fn()
        const setData = vi.fn()
        vi.spyOn(window, 'confirm').mockReturnValue(true)
        const input = document.createElement('input')
        window.SampleUtils.setupJSONLoadHandler({ inputElement: input, getData: () => current, setData,
            saveData: () => true, renderData: () => {}, showToast: toast, deduplicateById: true })
        Object.defineProperty(input, 'files', { value: [{ text: async () => JSON.stringify(loaded) }] })
        input.dispatchEvent(new Event('change'))
        await vi.waitFor(() => expect(toast).toHaveBeenCalled())
        return { text: toast.mock.calls[0][0], type: toast.mock.calls[0][1], data: setData.mock.calls[0][0] }
    }

    it('내용이 다른 같은 접수는 불러온 건수에 넣지 않고 번호를 알린다', async () => {
        const { text, type, data } = await add(
            [{ id: '9', receptionNumber: '12', name: '이창' }, { id: '8', receptionNumber: '13', name: '같음' }],
            [{ id: '9', receptionNumber: '12', name: '다른대장' }, { id: '8', receptionNumber: '13', name: '같음' }, { id: '7', receptionNumber: '14' }])
        expect(text).toContain('1건의 데이터를 불러왔습니다.')
        expect(text).toContain('이미 있는 1건은 건너뛰었습니다.')
        expect(text).toContain('1건은 같은 접수가 이미 있고 내용이 달라 불러오지 않았습니다(접수번호 12).')
        expect(type).toBe('warning')
        expect(data.map(l => l.id)).toEqual(['7', '9', '8'])
    })

    it('불러오지 않은 건이 많으면 번호는 10개까지만 적고 나머지는 건수로 알린다', async () => {
        const cur = Array.from({ length: 12 }, (_, i) => ({ id: `i${i}`, receptionNumber: String(i + 1), name: '이창' }))
        const { text } = await add(cur, cur.map(l => ({ ...l, name: '다른대장' })))
        expect(text).toContain('0건의 데이터를 불러왔습니다.')
        expect(text).toContain('12건은 같은 접수가 이미 있고 내용이 달라 불러오지 않았습니다(접수번호 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 외 2건).')
    })

    it('건너뛴 것이 없으면 예전 문구 그대로, 성공으로 알린다', async () => {
        const { text, type } = await add([{ id: '1' }], [{ id: '2' }, { id: '3' }])
        expect(text).toBe('2건의 데이터를 불러왔습니다.')
        expect(type).toBe('success')
    })
})
