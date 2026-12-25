import { describe, it, expect, beforeAll } from 'vitest'

// SLS-1-315 리뷰 A1: 옛 꼬리표 배정을 실제 이동으로 옮긴다. 합성 자료만 쓴다.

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

describe('A1 — migrateParcels', () => {
    it('하위필지를 가리키는 꼬리표 작물을 옮기고 꼬리표를 뗀다', () => {
        const p = parcel([{ name: '고추', area: '1' }, { name: '깨', area: '2', subLotTarget: '5-1', _resultKey: 'x_0_c1' }],
            [{ lotAddress: '5-1', crops: [{ name: '무', area: '3' }] }])
        expect(S.needsMigration([p])).toBe(true)
        expect(S.migrateParcels([p])).toBe(1)
        expect(p.crops.map(c => c.name)).toEqual(['고추'])
        expect(p.subLots[0].crops).toEqual([{ name: '무', area: '3' }, { name: '깨', area: '2', _resultKey: 'x_0_c1' }])
        expect(S.needsMigration([p])).toBe(false)
        expect(S.migrateParcels([p])).toBe(0)
    })

    it('문자열 하위필지는 객체로 바꿔 넣는다', () => {
        const p = parcel([{ name: '깨', area: '2', subLotTarget: '5-1' }], ['5-1'])
        S.migrateParcels([p])
        expect(p.crops).toEqual([])
        expect(p.subLots).toEqual([{ lotAddress: '5-1', crops: [{ name: '깨', area: '2' }] }])
    })

    it('가리킬 하위필지가 없으면(분할 레코드의 형제) 꼬리표를 보존한다', () => {
        const p = parcel([{ name: '깨', area: '2', subLotTarget: '5-1' }], [])
        expect(S.needsMigration([p])).toBe(false)
        expect(S.migrateParcels([p])).toBe(0)
        expect(p.crops[0].subLotTarget).toBe('5-1')
    })

    it('같은 입력이 이미 하위필지에 있으면 두 번 넣지 않는다', () => {
        const p = parcel([{ name: '깨', area: '2', subLotTarget: '5-1' }], [{ lotAddress: '5-1', crops: [{ name: '깨', area: '2' }] }])
        S.migrateParcels([p])
        expect(p.subLots[0].crops).toHaveLength(1)
    })
})
