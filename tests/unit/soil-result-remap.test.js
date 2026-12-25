import { describe, it, expect, beforeAll } from 'vitest'

// SLS-1-314: 접수 수정 때 검정결과를 새 행 키로 옮기는 계획.
let R
beforeAll(async () => {
    await import('../../src/soil/soil-result-remap.js')
    R = window.SoilResultRemap
})

const log = (id, crops, over = {}) => ({
    id, receptionNumber: '7',
    parcels: [{ lotAddress: '내성리 5', crops: crops.map(name => ({ name, area: '1' })), subLots: [] }],
    ...over,
})
/** 수정 화면이 단 표시를 흉내 낸다 */
const tagged = (l) => ({
    ...l,
    parcels: l.parcels.map((p, pi) => ({
        ...p,
        crops: R.tagCrops(p.crops, R.rowKeySet(l), l.id, pi),
        subLots: R.tagSubLots(p.subLots, l.id, pi),
    })),
})
const dropCrop = (l, ci) => ({ ...l, parcels: l.parcels.map((p, pi) => pi === 0 ? { ...p, crops: p.crops.filter((_, i) => i !== ci) } : p) })
/** 적용 뒤 결과 행 (행 구성 표지 제외) */
const after = (m, p) => R.splitLayout(R.applyTo(m, p.patch)).rows
const addCrop = (l, name) => ({ ...l, parcels: l.parcels.map((p, pi) => pi === 0 ? { ...p, crops: [...p.crops, { name, area: '1' }] } : p) })

describe('plan', () => {
    const old = log('x', ['고추', '배추', '무'])
    const map = { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' }, other_0_c0: { pH: '9' } }

    it('첫 작물을 지우면 남은 작물 결과가 따라 옮겨지고, 지운 작물 결과는 lost로 알린다', () => {
        const p = R.plan([old], [dropCrop(tagged(old), 0)], map)
        expect(after(map, p)).toEqual({ x_0_c0: { pH: '6.2' }, x_0_c1: { pH: '6.3' }, other_0_c0: { pH: '9' } })
        expect(p.lost.map(x => x.key)).toEqual(['x_0_c0'])
        expect(p.lost[0].label).toBe('7 · 내성리 5 · 고추')
        expect(p.noop).toBe(false)
    })

    it('아무것도 안 바꾸면 할 일이 없다', () => {
        expect(R.plan([old], [tagged(old)], map).noop).toBe(true)
    })

    it('결과 없는 끝 작물을 지우는 것은 묻지 않는다 — 행 구성 표지만 바꾼다', () => {
        const p = R.plan([old], [dropCrop(tagged(old), 2)], { x_0_c0: { pH: '6.1' } })
        expect(p.lost).toEqual([])
        expect(p.stale).toEqual([])
        expect(p.patch.deletes).toEqual([])
        expect(Object.keys(p.patch.puts)).toEqual([R.LAYOUT_KEY])
        expect(p.noop).toBe(false)
    })

    it('결과가 하나도 없어도 자리가 바뀌면 표지를 바꾼다 — 옛 흙토람 화면의 저장을 막는 근거', () => {
        const p = R.plan([old], [dropCrop(tagged(old), 0)], { [R.LAYOUT_KEY]: { rev: 'r1' } })
        expect(p.expected[R.LAYOUT_KEY]).toEqual({ rev: 'r1' })
        expect(p.patch.puts[R.LAYOUT_KEY].rev).not.toBe('r1')
    })

    it('자리가 그대로면 표지도 안 쓴다 (작물 개명 포함)', () => {
        const t = tagged(old)
        t.parcels[0].crops[1] = { ...t.parcels[0].crops[1], name: '얼갈이' }
        const p = R.plan([old], [t], map)
        expect(p.noop).toBe(true)
        expect(p.patch).toEqual({ deletes: [], puts: {} })
    })

    it('inverse는 commit을 되돌린다', () => {
        const m0 = { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' }, [R.LAYOUT_KEY]: { rev: 'r1' } }
        const p = R.plan([old], [dropCrop(tagged(old), 0)], m0)
        const m1 = R.applyTo(m0, p.patch)
        const back = R.inverse(p.expected, p.patch)
        Object.keys(back.expected).forEach(k => expect(R.stableJson(m1[k])).toBe(R.stableJson(back.expected[k])))
        const m2 = R.applyTo(m1, back.patch)
        Object.keys(m2).forEach(k => { if (m2[k] === undefined) delete m2[k] })
        expect(m2).toEqual(m0)
    })

    it('새로 넣은 작물은 그 자리에 남은 예전 결과를 받지 않는다 (stale로 알리고 지운다)', () => {
        const before = log('x', ['고추', '배추'])
        const p = R.plan([before], [addCrop(tagged(before), '감자')], { x_0_c0: { pH: '6.1' }, x_0_c2: { pH: '7' } })
        expect(p.stale.map(x => x.key)).toEqual(['x_0_c2'])
        expect(after({ x_0_c0: { pH: '6.1' }, x_0_c2: { pH: '7' } }, p)).toEqual({ x_0_c0: { pH: '6.1' } })
    })

    it('같은 원래 행을 둘이 들고 있으면 앞의 것만 잇는다 — 결과를 복사하지 않는다', () => {
        const t = tagged(log('x', ['고추']))
        const dup = { ...t, parcels: [{ ...t.parcels[0], crops: [t.parcels[0].crops[0], { ...t.parcels[0].crops[0], name: '고추2' }] }] }
        const p = R.plan([log('x', ['고추'])], [dup], { x_0_c0: { pH: '6.1' } })
        expect(after({ x_0_c0: { pH: '6.1' } }, p)).toEqual({ x_0_c0: { pH: '6.1' } })
    })

    it('다른 레코드로 옮겨 간 작물(그룹 수정)도 결과를 잇는다', () => {
        const a = log('a', ['고추']), b = log('b', ['배추'])
        a.parcels[0].subLots = ['내성리 5-9']
        const ta = tagged(a), tb = tagged(b)
        // a를 지우면 b가 첫 작물 레코드가 되어 하위 지번을 받는다
        const nb = { ...tb, parcels: [{ ...tb.parcels[0], subLots: ta.parcels[0].subLots }] }
        const m = { a_0_c0: { pH: '6.1' }, b_0_c0: { pH: '6.2' }, a_0_s0_c0: { pH: '7.7' } }
        const p = R.plan([a, b], [nb], m)
        expect(after(m, p)).toEqual({ b_0_c0: { pH: '6.2' }, b_0_s0_c0: { pH: '7.7' } })
        expect(p.lost.map(x => x.key)).toEqual(['a_0_c0'])
    })

    it('결과 맵을 모르면(null) 자리가 바뀔 때 할 일이 있다고 본다', () => {
        expect(R.plan([old], [dropCrop(tagged(old), 0)], null).noop).toBe(false)
        expect(R.plan([old], [tagged(old)], null).noop).toBe(true)
    })

    it('빈 값만 든 결과는 잃는 결과로 세지 않는다', () => {
        const p = R.plan([old], [dropCrop(tagged(old), 0)], { x_0_c0: { pH: '', testDate: '' } })
        expect(p.lost).toEqual([])
    })
})

describe('stripTags', () => {
    it('표시를 빼고, 문자열이던 빈 하위 지번은 문자열로 되돌린다', () => {
        const l = log('x', ['고추'])
        l.parcels[0].subLots = ['내성리 5-9', { lotAddress: '내성리 5-8', crops: [{ name: '상추', area: '1' }] }]
        const t = tagged(l)
        expect(t.parcels[0].crops[0]._resultKey).toBe('x_0_c0')
        expect(t.parcels[0].subLots[0]).toMatchObject({ _wasString: true, _resultKey: 'x_0_s0_c0' })
        expect(R.stripTags(t)).toEqual(l)
        expect(JSON.stringify(R.stripTags(t))).not.toMatch(/_resultKey|_wasString/)
    })

    it('작물을 넣은 문자열 하위 지번은 객체로 남는다 (예전 모달 저장과 같다)', () => {
        const l = log('x', ['고추'])
        l.parcels[0].subLots = ['내성리 5-9']
        const t = tagged(l)
        t.parcels[0].subLots[0].crops = [{ name: '상추', area: '1' }]
        expect(R.stripTags(t).parcels[0].subLots[0]).toEqual({ lotAddress: '내성리 5-9', crops: [{ name: '상추', area: '1' }] })
    })
})

describe('rowsOf — 흙토람 행 키와 같다', () => {
    it('필지 없음·작물 없음(대표 지번 행 하나)·빈 하위 지번·하위 지번 작물', () => {
        expect(R.rowsOf({ id: 'n', parcels: [] }).map(r => r.key)).toEqual(['n_0_0'])
        const l = { id: 'k', parcels: [
            { crops: [], subLots: ['a', { lotAddress: 'b', crops: [{ name: '상추' }, { name: '시금치' }] }] },
            { subLots: [] },
        ] }
        expect(R.rowsOf(l).map(r => r.key)).toEqual(['k_0_c0', 'k_0_s0_c0', 'k_0_s1_c0', 'k_0_s1_c1', 'k_1_c0'])
    })
})

describe('표지의 moves — 옛 배치로 입력하던 화면이 새 키를 안다', () => {
    it('앞 작물을 지우면 뒤 작물의 옛 키는 새 키로, 지운 작물은 null', () => {
        const o = log('x', ['고추', '배추', '무'])
        const p = R.plan([o], [dropCrop(tagged(o), 0)], { x_0_c1: { pH: '6.2' } })
        const marker = p.patch.puts[R.LAYOUT_KEY]
        expect(marker.moves).toEqual({ x_0_c0: null, x_0_c1: 'x_0_c0', x_0_c2: 'x_0_c1' })
        expect(marker.prev).toBe(null)
        expect(R.movesBetween(undefined, marker)).toEqual(marker.moves)
    })

    it('바로 다음 배치가 아니면 알 수 없고, 같은 배치면 그대로다', () => {
        const a = { rev: 'a', prev: null, moves: {} }
        const b = { rev: 'b', prev: 'a', moves: { k_0_c1: 'k_0_c0' } }
        const c = { rev: 'c', prev: 'b', moves: {} }
        expect(R.movesBetween(a, b)).toEqual(b.moves)
        expect(R.movesBetween(a, c)).toBe(null)
        expect(R.movesBetween(b, a)).toBe(null) // 되돌림(undo)
        expect(R.movesBetween(b, b)).toEqual({})
    })
})
