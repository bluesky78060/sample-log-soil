import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest'

// 결과 이동의 비교 후 쓰기와 localStorage 백업 사본 (SLS-1-315 리뷰 — 통합본 PR #66 재검토 대조)
let R
beforeAll(async () => {
    await import('../../src/soil/soil-result-remap.js')
    R = window.SoilResultRemap
})

const YEAR = '2026'
const LS = `soilTestResults_${YEAR}`

/** analysis-db.js applyPatch 와 같은 비교 후 쓰기를 하는 메모리 저장소 */
function fakeDb(initial) {
    const rows = JSON.parse(JSON.stringify(initial))
    let failRead = false
    return {
        rows,
        failNextReads(v) { failRead = v },
        init: async () => {},
        isReady: () => true,
        getMap: async () => {
            if (failRead) throw new Error('읽기 실패')
            return JSON.parse(JSON.stringify(rows))
        },
        applyPatch: async (_t, _y, expected, patch) => {
            const changed = Object.keys(expected).find(k => R.stableJson(rows[k] ?? null) !== R.stableJson(expected[k] ?? null))
            if (changed !== undefined) { const e = new Error('conflict'); e.name = 'ResultConflict'; throw e }
            patch.deletes.forEach(k => { delete rows[k] })
            Object.entries(patch.puts).forEach(([k, v]) => { rows[k] = JSON.parse(JSON.stringify(v)) })
        },
    }
}

const log = (crops) => ({
    id: 'x', receptionNumber: '7',
    parcels: [{ lotAddress: '내성리 5', crops: crops.map(name => ({ name, area: '1' })), subLots: [] }],
})
/** 수정 화면처럼 표시를 달고 첫 작물을 지운다 */
function dropFirst(l) {
    const crops = R.tagCrops(l.parcels[0].crops, R.rowKeySet(l), l.id, 0)
    return { ...l, parcels: [{ ...l.parcels[0], crops: crops.slice(1) }] }
}

let db
beforeEach(() => {
    localStorage.clear()
    db = fakeDb({ x_0_c0: { pH: '5.0' }, x_0_c1: { pH: '6.0' } })
    localStorage.setItem(LS, JSON.stringify(db.rows))
    window.AnalysisDB = db
})
afterEach(() => { vi.restoreAllMocks(); delete window.AnalysisDB })

describe('같은 이동을 두 창이 계산했을 때 (PR #66 1번)', () => {
    it('먼저 끝난 쪽만 적용되고 나중 쪽은 충돌로 막힌다 — 남은 결과가 지워지지 않는다', async () => {
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const a = R.plan([old], [dropFirst(old)], map)
        const b = R.plan([old], [dropFirst(old)], map)
        expect((await R.commit(YEAR, 'idb', a.expected, a.patch)).ok).toBe(true)
        expect(await R.commit(YEAR, 'idb', b.expected, b.patch)).toEqual({ ok: false, conflict: true })
        expect(R.splitLayout(db.rows).rows).toEqual({ x_0_c0: { pH: '6.0' } })
    })

    it('두 결과가 같은 값이어도 막힌다 (행 구성 표지까지 비교한다)', async () => {
        db.rows.x_0_c0 = { pH: '6.0' }
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const a = R.plan([old], [dropFirst(old)], map)
        const b = R.plan([old], [dropFirst(old)], map)
        expect((await R.commit(YEAR, 'idb', a.expected, a.patch)).ok).toBe(true)
        expect((await R.commit(YEAR, 'idb', b.expected, b.patch)).conflict).toBe(true)
        expect(R.splitLayout(db.rows).rows).toEqual({ x_0_c0: { pH: '6.0' } })
    })
})

describe('이동 전 배치로 줄 선 흙토람 저장 (PR #66 2번)', () => {
    it('옛 표지를 기대값으로 든 저장은 옮긴 뒤에 충돌로 막힌다', async () => {
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const queuedLayout = map[R.LAYOUT_KEY]
        const p = R.plan([old], [dropFirst(old)], map)
        expect((await R.commit(YEAR, 'idb', p.expected, p.patch)).ok).toBe(true)
        // 흙토람 저장 큐가 이동 전에 만든 것과 같은 모양 (heuktoram-script.js saveTestResults)
        const res = await R.commit(YEAR, 'idb',
            { x_0_c1: undefined, [R.LAYOUT_KEY]: queuedLayout }, { deletes: [], puts: { x_0_c1: { pH: '7.0' } } })
        expect(res.conflict).toBe(true)
        expect(db.rows.x_0_c1).toBeUndefined()
    })
})

describe('기본 저장소는 옮겼는데 백업 사본을 못 쓴 경우 (PR #66 4번)', () => {
    function failMirrorWrites() {
        const orig = localStorage.setItem.bind(localStorage)
        vi.spyOn(localStorage, 'setItem').mockImplementation((k, v) => {
            if (k === LS) throw new DOMException('quota', 'QuotaExceededError')
            return orig(k, v)
        })
    }

    it('백업 사본에 옛 배치가 남지 않는다 — 백업으로 열면 배추 행에 고추 결과가 붙지 않는다', async () => {
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const p = R.plan([old], [dropFirst(old)], map)
        failMirrorWrites()
        expect((await R.commit(YEAR, 'idb', p.expected, p.patch)).ok).toBe(true)
        vi.restoreAllMocks()
        expect(db.rows.x_0_c0).toEqual({ pH: '6.0' })
        const mirror = JSON.parse(localStorage.getItem(LS) || '{}')
        expect(mirror.x_0_c0?.pH).not.toBe('5.0')
        expect(R.mirrorStale(YEAR)).toBe(true)
    })

    it('다음에 기본 저장소를 읽으면 백업 사본을 다시 맞추고 표시를 지운다', async () => {
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const p = R.plan([old], [dropFirst(old)], map)
        failMirrorWrites()
        await R.commit(YEAR, 'idb', p.expected, p.patch)
        vi.restoreAllMocks()
        await R.readResults(YEAR)
        expect(R.mirrorStale(YEAR)).toBe(false)
        expect(JSON.parse(localStorage.getItem(LS))).toEqual(db.rows)
    })

    it('백업 사본도 맞으면 표시를 걸지 않는다', async () => {
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        const p = R.plan([old], [dropFirst(old)], map)
        await R.commit(YEAR, 'idb', p.expected, p.patch)
        expect(R.mirrorStale(YEAR)).toBe(false)
        expect(JSON.parse(localStorage.getItem(LS))).toEqual(db.rows)
    })
})

describe('읽은 뒤 지울 행에 들어온 결과 (PR #66 5번)', () => {
    it('결과가 없던 지울 행도 기대값에 들어 있어, 그사이 입력되면 이동이 충돌로 막힌다', async () => {
        db.rows.x_0_c1 = undefined
        delete db.rows.x_0_c1
        const old = log(['고추', '배추'])
        const { map } = await R.readResults(YEAR)
        // 배추(결과 없음)를 지운다 — 확인창 없이 저장되는 경우
        const p = R.plan([old], [{ ...old, parcels: [{ ...old.parcels[0], crops: R.tagCrops(old.parcels[0].crops, R.rowKeySet(old), 'x', 0).slice(0, 1) }] }], map)
        expect(p.lost).toEqual([])
        expect('x_0_c1' in p.expected).toBe(true)
        db.rows.x_0_c1 = { pH: '7.7' } // 다른 창이 그사이 입력
        expect((await R.commit(YEAR, 'idb', p.expected, p.patch)).conflict).toBe(true)
        expect(db.rows.x_0_c1).toEqual({ pH: '7.7' })
    })
})
