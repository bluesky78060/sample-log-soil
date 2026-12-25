import { describe, it, expect, beforeAll } from 'vitest'

// SLS-1-317 B7: 대장의 하위번호 행(5-1, 5-2)을 가져오면 별개 접수가 되거나(자동부여) 중복으로 버려졌다.
// 같은 지번이면 작물 분할 레코드, 다른 지번이면 대표 레코드의 하위필지로 묶는다.
beforeAll(async () => {
    await import('../../src/soil/reception-number.js')
    await import('../../src/soil/soil-result-importer.js')
})
const preview = (o) => window.SoilResultImporter._fns.computePreview(o)
const MAP = { receptionNumber: 0, name: 1, lotAddress: 2, cropsDisplay: 3, area: 4 }
const ROWS = [
    ['5', '홍길동', '내성리 5', '고추', '100'],
    ['5-1', '홍길동', '내성리 5', '배추', '50'],   // 같은 지번 → 작물 분할
    ['5-2', '홍길동', '내성리 6', '벼', '200'],    // 다른 지번 → 하위필지
    ['7', '김철수', '내성리 7', '무', '30'],
]
const view = (r) => r.items.map(it => [it.status, it.display])

describe('하위번호 묶기', () => {
    it('자동부여면 대표만 새 번호를 받고 하위번호는 그 번호를 잇는다', () => {
        const r = preview({ rows: ROWS, mapping: MAP, autoNumber: true, logs: [] })
        expect(view(r)).toEqual([['new', '1'], ['new', '1-1'], ['sub', '1-2'], ['new', '2']])
        expect(r.stats).toMatchObject({ new: 3, sub: 1, dup: 0, err: 0 })
        expect(r.willImport).toBe(3)
    })

    it('번호를 그대로 쓰면 하위번호가 중복으로 버려지지 않는다', () => {
        const r = preview({ rows: ROWS, mapping: MAP, autoNumber: false, logs: [] })
        expect(view(r)).toEqual([['new', '5'], ['new', '5-1'], ['sub', '5-2'], ['new', '7']])
    })

    it('대표 행이 중복으로 건너뛰면 하위번호 행도 함께 건너뛴다', () => {
        const r = preview({ rows: ROWS, mapping: MAP, autoNumber: false, dupPolicy: 'skip',
            logs: [{ receptionNumber: '5', landClass1: '농가의뢰' }] })
        expect(r.items.slice(0, 3).map(it => [it.status, it.skip])).toEqual([['dup', true], ['dup', true], ['dup', true]])
        expect(r.willImport).toBe(1)
    })

    it('본번 행이 없거나 번호가 이어지지 않으면 묶지 않는다(추측하지 않는다)', () => {
        const noLeader = preview({ rows: ROWS.slice(1), mapping: MAP, autoNumber: true, logs: [] })
        expect(noLeader.items.every(it => it.status === 'new' && !it.member)).toBe(true)
        const gap = preview({ rows: [ROWS[0], ROWS[2]], mapping: MAP, autoNumber: true, logs: [] })
        expect(gap.items.map(it => it.status)).toEqual(['new', 'new'])
    })

    it('지번주소가 비었거나 매핑되지 않으면 묶지 않는다', () => {
        const { lotAddress: _l, ...noAddr } = MAP // eslint-disable-line no-unused-vars
        const r = preview({ rows: ROWS.map(([a, b, , d, e]) => [a, b, '', d, e]), mapping: MAP, autoNumber: true, logs: [] })
        expect(r.items.some(it => it.status === 'sub')).toBe(false)
    })

    it('같은 지번 행이 하위필지 뒤에 오면 모두 하위필지로 접는다 — 번호 계산이 어긋나지 않게', () => {
        const rows = [ROWS[0], ['5-1', '홍길동', '내성리 6', '벼', '200'], ['5-2', '홍길동', '내성리 5', '배추', '50']]
        const r = preview({ rows, mapping: MAP, autoNumber: true, logs: [] })
        expect(view(r)).toEqual([['new', '1'], ['sub', '1-1'], ['sub', '1-2']])
    })
})
