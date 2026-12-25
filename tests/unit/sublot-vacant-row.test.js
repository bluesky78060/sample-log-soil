import { describe, it, expect, beforeAll } from 'vitest'

// SLS-1-315 리뷰 A2: 상위 작물이 없어도 흙토람 대표 지번 행이 있다. 합성 자료만 쓴다.

let S, RR, heuk

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') window.DOMPurify.addHook = () => {}
    await import('../../src/shared/sanitize.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sublot-identity.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/heuktoram/heuktoram-script.js')
    S = window.SubLotIdentity
    RR = window.SoilResultRemap
    heuk = Object.create(window.HeuktoramManager.prototype)
})

const parcel = (crops, subLots) => ({ lotAddress: '내성리 5', crops, subLots })

describe('A2 — 상위 작물이 없어도 대표 지번 행이 있다', () => {
    const log = () => ({ id: 'y', receptionNumber: '8', parcels: [parcel([], [{ lotAddress: '5-1', crops: [{ name: '고추', area: '1' }] }])] })

    it('흙토람 행: 대표 지번(빈 작물) + 하위필지', () => {
        const rows = heuk._rowsForLog(log())
        expect(rows.map(r => [r.key, r.displayNumber, r.isSubLot, r.subLot?.lotAddress || ''])).toEqual([
            ['y_0_c0', '8', false, ''], ['y_0_s0_c0', '8-1', true, '5-1']])
    })

    it('결과 이동이 세는 행 키가 흙토람과 같다', () => {
        expect([...RR.rowKeySet(log())]).toEqual(heuk._rowsForLog(log()).map(r => r.key))
    })

    it('작물을 모두 하위필지로 보내면 그 결과는 하위필지 행으로 옮겨지고 대표 행은 빈다', () => {
        const before = { id: 'y', parcels: [parcel([{ name: '고추', area: '1' }], [{ lotAddress: '5-1', crops: [] }])] }
        const after = { id: 'y', parcels: [parcel([], [{ lotAddress: '5-1', crops: [{ name: '고추', area: '1', _resultKey: 'y_0_c0' }] }])] }
        const plan = RR.plan([before], [after], { y_0_c0: { pH: '6.1' } })
        expect(plan.patch.puts.y_0_s0_c0).toEqual({ pH: '6.1' })
        expect(plan.patch.deletes).toContain('y_0_c0')
        expect(plan.lost).toEqual([])
    })

    it('작물 없던 대표 행의 결과는 _vacantResultKey로 잇고, 저장본에는 표시가 남지 않는다', () => {
        const before = { id: 'y', parcels: [parcel([], [])] }
        const after = { id: 'y', parcels: [{ ...parcel([], []), _vacantResultKey: 'y_0_c0' }] }
        const plan = RR.plan([before], [after], { y_0_c0: { pH: '6.1' } })
        expect(plan.noop).toBe(true)
        expect(plan.lost).toEqual([])
        expect(RR.stripTags(after).parcels[0]).not.toHaveProperty('_vacantResultKey')
    })
})
