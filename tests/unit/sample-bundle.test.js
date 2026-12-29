import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest'

// 한 시료 묶음 (SLS-1-312, sample-log-electron SAMPL-1-200 이식).
// 데이터 손실 위험(다른 시료에 결과가 들어감)이 있는 변경이라
// "묶이지 말아야 할 것이 묶이지 않는다"는 음성 시험을 양성과 같은 비중으로 둔다.
let SB, RG, SLR, Manager
const W = window
let savedToast

beforeAll(async () => {
    // 흙토람 런타임(heuktoram-entry.js)과 같은 순서로 싣는다
    await import('../../src/shared/sanitize.js')
    await import('../../src/shared/address-parser.js')
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js') // 결과 행 키 (SLS-1-314) — 런타임 entry와 같이 싣는다
    await import('../../src/soil/reception-group.js')
    await import('../../src/soil/reception-number.js')
    await import('../../src/shared/lot-address-parser.js')
    await import('../../src/shared/xlsx-package.js')
    await import('../../src/soil/soil-result-importer.js')
    await import('../../src/heuktoram/heuktoram-result-importer.js')
    await import('../../src/heuktoram/heuktoram-script.js')
    SB = W.SampleBundle
    RG = W.ReceptionGroup
    SLR = W.SoilLogRecord
    Manager = W.HeuktoramManager
    savedToast = W.showToast
    W.showToast = () => {}
})
afterAll(() => { W.showToast = savedToast })

/** 접수 레코드 (필지 1개·작물 1개) */
const rec = (id, rn, over = {}) => ({
    id, receptionNumber: rn, landClass1: '농가의뢰', groupId: 'G', sampleBundleId: '',
    parcels: [{ id: `p-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '100' }], category: '밭', purpose: '', note: '' }],
    ...over
})

describe('SampleBundle — 기본', () => {
    it('bundleIdOf: 문자열만, 공백은 묶음 아님', () => {
        expect(SB.bundleIdOf({ sampleBundleId: ' b1 ' })).toBe('b1')
        expect(SB.bundleIdOf({ sampleBundleId: '' })).toBe('')
        expect(SB.bundleIdOf({ sampleBundleId: null })).toBe('')
        expect(SB.bundleIdOf({})).toBe('')
        expect(SB.bundleIdOf(null)).toBe('')
    })
    it('대표 = 가장 앞 번호 (가지번호까지, 숫자 비교)', () => {
        const m = [rec('a', '7'), rec('b', '5-1'), rec('c', '6'), rec('d', '5')]
        expect(SB.representativeOf(m).id).toBe('d')
        expect(SB.representativeOf(m.filter(l => l.id !== 'd')).id).toBe('b')
        expect(SB.representativeOf([rec('x', '10'), rec('y', '9')]).id).toBe('y')
    })
    it('labelOf: 이어지면 5~7, 아니면 5, 7, 성토는 F', () => {
        expect(SB.labelOf([rec('a', '5'), rec('b', '5-1'), rec('c', '6'), rec('d', '7')])).toBe('5~7')
        expect(SB.labelOf([rec('a', '5'), rec('b', '7')])).toBe('5, 7')
        expect(SB.labelOf([rec('a', 'F3'), rec('b', 'F4')])).toBe('F3~F4')
    })
    it('isTrivial: 본번 2개 미만이면 묶음 구실을 못 한다', () => {
        expect(SB.isTrivial([rec('a', '5'), rec('b', '5-1')])).toBe(true)
        expect(SB.isTrivial([rec('a', '5'), rec('b', '6')])).toBe(false)
    })
})

describe('SampleBundle — 폼 번호 → id', () => {
    it('필지 1개뿐인 묶음을 찾는다', () => {
        expect(SB.singletonBundles([1, 1, 2, 0])).toEqual([2])
        expect(SB.singletonBundles([1, 1, 2, 2])).toEqual([])
        expect(SB.singletonBundles([0, 0])).toEqual([])
    })
    it('묶음마다 다른 id, 같은 묶음은 같은 id, 묶음 없음은 빈 값', () => {
        let n = 0
        expect(SB.resolveBundleIds([1, 2, 1, 0, 2], new Map(), () => `id${++n}`))
            .toEqual(['id1', 'id2', 'id1', '', 'id2'])
    })
    it('되살린 번호는 예전 id를 잇고, 새 묶음은 예전 id와 겹치지 않는다', () => {
        const seq = ['old-1', 'fresh']
        expect(SB.resolveBundleIds([1, 2], new Map([[1, 'old-1']]), () => seq.shift())).toEqual(['old-1', 'fresh'])
    })
    it('restoreBundleNos: 처음 나온 순서로 1, 2', () => {
        const r = SB.restoreBundleNos(['B', '', 'A', 'B', 'A'])
        expect(r.nos).toEqual([1, 0, 2, 1, 2])
        expect([...r.idsByNo.entries()]).toEqual([[1, 'B'], [2, 'A']])
    })
})

describe('SampleBundle.isResultSibling — 결과를 함께 쓰는 레코드', () => {
    it('같은 묶음이면 번호가 달라도 함께', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '7', { sampleBundleId: 'B1' }))).toBe(true)
    })
    it('🚨 음성: groupId만 같은 과거 다필지 접수는 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5'), rec('b', '6'))).toBe(false)
    })
    it('🚨 음성: 같은 접수의 묶음 1과 묶음 2는 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '7', { sampleBundleId: 'B2' }))).toBe(false)
    })
    it('🚨 음성: 묶음 id가 같아도 경지구분이 다르면 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }),
            rec('b', '6', { sampleBundleId: 'B1', landClass1: '공익직불제' }))).toBe(false)
    })
    it('기존 규칙 유지: 같은 본번(5, 5-1)은 묶음이 없어도 함께 (경지구분은 지금처럼 보지 않는다)', () => {
        expect(SB.isResultSibling(rec('a', '5'), rec('b', '5-1'))).toBe(true)
        expect(SB.isResultSibling(rec('a', '5'), rec('b', '5-1', { landClass1: '공익직불제' }))).toBe(true)
    })
    it('🚨 음성: 본번이 같아도 서로 다른 묶음(동명이번호 접수)은 함께가 아니다', () => {
        expect(SB.isResultSibling(rec('a', '5', { sampleBundleId: 'B1' }), rec('x', '5', { sampleBundleId: 'B2' }))).toBe(false)
    })
})

describe('ReceptionGroup — 완료를 묶음 단위로', () => {
    const logs = [
        rec('a', '5', { sampleBundleId: 'B1' }), rec('a1', '5-1', { sampleBundleId: 'B1' }),
        rec('b', '6', { sampleBundleId: 'B1' }),
        rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' }),
        rec('e', '9')
    ]
    it('묶음 1 하나를 완료하면 묶음 1 전체(번호 달라도)', () => {
        expect(RG.findRelatedLogs(logs, logs[2]).map(l => l.id).sort()).toEqual(['a', 'a1', 'b'])
    })
    it('🚨 음성: 같은 접수(groupId)의 묶음 2·묶음 없는 번호는 함께 완료되지 않는다', () => {
        const ids = RG.findRelatedLogs(logs, logs[0]).map(l => l.id)
        expect(ids).not.toContain('c')
        expect(ids).not.toContain('e')
        expect(RG.findRelatedLogs(logs, logs[5]).map(l => l.id)).toEqual(['e'])
    })
    it('접수번호 문자열로 부르면 종전대로 본번 그룹만', () => {
        expect(RG.findRelatedLogs(logs, '6').map(l => l.id)).toEqual(['b'])
    })
    it('일괄 완료도 묶음까지 넓히고 다른 묶음은 넣지 않는다', () => {
        expect([...RG.computeBulkTargetIds(logs, ['d'])].sort()).toEqual(['c', 'd'])
        expect([...RG.computeBulkTargetIds(logs, ['e'])]).toEqual(['e'])
    })
})

describe('buildSoilLogRecord — sampleBundleId', () => {
    const parcel = { lotAddress: '내성리 1', subLots: [], crops: [{ name: '고추', area: '1' }] }
    it('묶음이 아니면 빈 값을 명시한다 (Firestore merge에서 옛 값이 남지 않게)', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 1 })
        expect(Object.prototype.hasOwnProperty.call(r, 'sampleBundleId')).toBe(true)
        expect(r.sampleBundleId).toBe('')
    })
    it('그룹 수정에서 묶음을 풀면 기존 값을 덮어 비운다', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 2,
            isGroupEdit: true, existingLog: { id: 'x', sampleBundleId: 'OLD' }, sampleBundleId: '' })
        expect(r.sampleBundleId).toBe('')
    })
    it('그룹 수정에서 undefined면 기존 값을 잇는다', () => {
        const r = SLR.buildSoilLogRecord(parcel, { receptionNumber: '1', groupId: 'g', index: 0, totalParcels: 1,
            isGroupEdit: true, existingLog: { id: 'x', sampleBundleId: 'OLD' } })
        expect(r.sampleBundleId).toBe('OLD')
    })
})

/** 실제 HeuktoramManager를 DOM 없이 세운다 */
function manager(logs, pre = null, existing = {}) {
    const m = Object.create(Manager.prototype)
    Object.assign(m, { selectedYear: '2027', testResults: existing, selectedKeys: new Set(),
        preSelectedLogIds: pre, sampleLogs: logs })
    m.resultFields = ['testDate', 'pH', 'organicMatter']
    m.fieldRanges = {}
    m.buildFlatRows()
    return m
}
const keyOf = (m, id) => m.allRows.find(r => r.log.id === id).key

describe('흙토람 결과 복사 (실제 HeuktoramManager.syncToSiblings)', () => {
    it('묶음 한 번호에 입력하면 묶인 번호 전체에 들어간다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '6.2')
        expect(['a', 'b', 'c'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['6.2', '6.2', '6.2'])
    })
    it('🚨 음성: groupId만 같은 과거 다필지 접수에는 복사되지 않는다', () => {
        const m = manager([rec('a', '5'), rec('b', '6'), rec('c', '7')])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
        expect(m.testResults[keyOf(m, 'c')]?.pH).toBeUndefined()
    })
    it('🚨 음성: 같은 접수의 묶음 1 결과가 묶음 2로 넘어가지 않는다', () => {
        const m = manager([
            rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
            rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' })])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        m.handleCellEdit(keyOf(m, 'd'), 'pH', '5.1')
        expect(['a', 'b', 'c', 'd'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['6.2', '6.2', '5.1', '5.1'])
    })
    it('토양 목록에서 묶음 일부만 골라 열어도 화면에 없는 번호에 복사된다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })], new Set(['b']))
        expect(m.flatRows.map(r => r.log.id)).toEqual(['b'])
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '6.0')
        expect(m.testResults[keyOf(m, 'a')]?.pH).toBe('6.0')
    })
    it('🚨 음성 (electron 리뷰 결함 a): 고르지 않은 다른 접수의 동명이번호(다른 묶음)에는 복사되지 않는다', () => {
        const m = manager([
            rec('a', '5', { groupId: 'G1', sampleBundleId: 'B1' }), rec('b', '6', { groupId: 'G1', sampleBundleId: 'B1' }),
            rec('x', '5', { groupId: 'G2', sampleBundleId: 'B2' }), rec('y', '9', { groupId: 'G2', sampleBundleId: 'B2' })],
        new Set(['a']))
        m.testResults[keyOf(m, 'x')] = { pH: '7.5' }
        m.testResults[keyOf(m, 'y')] = { pH: '7.5' }
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '5.5')
        expect(['a', 'b', 'x', 'y'].map(id => m.testResults[keyOf(m, id)]?.pH)).toEqual(['5.5', '5.5', '7.5', '7.5'])
    })
    it('🚨 음성 (결함 a): 화면 밖 행에는 본번이 같다는 이유만으로 복사하지 않는다 (묶음 없는 동명이번호)', () => {
        const m = manager([rec('a', '5', { groupId: 'G1' }), rec('x', '5', { groupId: 'G2' })], new Set(['a']))
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '5.5')
        expect(m.testResults[keyOf(m, 'x')]?.pH).toBeUndefined()
    })
    it('화면에 함께 있는 5·5-1은 지금처럼 함께 복사된다 (회귀)', () => {
        const m = manager([rec('a', '5'), rec('b', '5-1')], new Set(['a', 'b']))
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.6')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBe('6.6')
    })
    it('일괄 적용(검정일·용도구분)도 묶인 번호에 함께 쓰고, 다른 묶음의 동명이번호에는 쓰지 않는다', () => {
        const m = manager([
            rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
            rec('x', '5', { groupId: 'G2', sampleBundleId: 'B2' }), rec('y', '9', { groupId: 'G2', sampleBundleId: 'B2' })],
        new Set(['a']))
        Object.assign(m, { bulkTestDateInput: { value: '2027-05-01' }, bulkUsageCodeSelect: { value: '2' },
            saveTestResults: () => Promise.resolve(true), render: () => {} })
        m.selectedKeys = new Set([keyOf(m, 'a')])
        m.applyBulkValues()
        expect(['a', 'b', 'x', 'y'].map(id => m.testResults[keyOf(m, id)]?.usageCode)).toEqual(['2', '2', undefined, undefined])
        expect(m.testResults[keyOf(m, 'b')]?.testDate).toBe('2027-05-01')
    })
    describe('검정일 일괄 선택·삭제 (실제 bindEvents 콜백)', () => {
        function wired(logs, pre) {
            const m = manager(logs, pre)
            const input = document.createElement('input')
            const clearBtn = document.createElement('button')
            clearBtn.id = 'clearTestDateBtn'
            document.body.appendChild(clearBtn)
            Object.assign(m, { bulkTestDateInput: input, saveTestResults: () => Promise.resolve(true), render: () => {} })
            m.bindEvents()
            return { m, input, clearBtn }
        }
        afterEach(() => { document.getElementById('clearTestDateBtn')?.remove() })
        const seedLogs = () => [
            rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
            rec('x', '5', { groupId: 'G2', sampleBundleId: 'B2' }), rec('y', '9', { groupId: 'G2', sampleBundleId: 'B2' })]
        const dates = (m) => ['a', 'b', 'x', 'y'].map(id => m.testResults[keyOf(m, id)]?.testDate)

        it('🚨 묶음 일부만 연 화면에서 검정일을 고르면 화면 밖 묶음 구성원에도 들어간다', () => {
            const { m, input } = wired(seedLogs(), new Set(['a']))
            input.value = '2026-12-22'
            input.dispatchEvent(new Event('change'))
            expect(dates(m)).toEqual(['2026-12-22', '2026-12-22', undefined, undefined])
        })
        it('🚨 묶음 일부만 연 화면에서 검정일을 지우면 다시 열어도 되살아나지 않는다', () => {
            const { m, clearBtn } = wired(seedLogs(), new Set(['a']))
            m.testResults[keyOf(m, 'a')] = { testDate: '2026-12-22' }
            m.testResults[keyOf(m, 'b')] = { testDate: '2026-12-22' }
            m.testResults[keyOf(m, 'x')] = { testDate: '2026-11-01' }
            m.testResults[keyOf(m, 'y')] = { testDate: '2026-11-01' }
            const prevConfirm = window.confirm
            window.confirm = () => true
            try { clearBtn.click() } finally { window.confirm = prevConfirm }
            expect(dates(m)).toEqual(['', '', '2026-11-01', '2026-11-01'])
            m.reconcileBundleResults() // loadData가 여는 때마다 부른다
            expect(dates(m)).toEqual(['', '', '2026-11-01', '2026-11-01'])
        })
    })
    it('값을 지우면 묶음 전체에서 지워진다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })])
        m.handleCellEdit(keyOf(m, 'a'), 'pH', '6.2')
        m.handleCellEdit(keyOf(m, 'b'), 'pH', '')
        expect(m.testResults[keyOf(m, 'a')].pH).toBe('')
    })
    it('옛 하위필지 레코드: 같은 레코드의 하위필지 행에는 지금처럼 복사된다 (회귀)', () => {
        const legacy = rec('a', '5')
        legacy.parcels[0].subLots = [{ lotAddress: '내성리 5-1', crops: [{ name: '콩', area: '1' }] }]
        const m = manager([legacy, rec('b', '6')])
        const rows = m.allRows.filter(r => r.log.id === 'a')
        expect(rows.map(r => r.displayNumber)).toEqual(['5', '5-1'])
        m.handleCellEdit(rows[0].key, 'pH', '7.0')
        expect(m.testResults[rows[1].key].pH).toBe('7.0')
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
    })
})

describe('reconcileBundleResults — 묶음에 나중에 넣은 번호 채우기', () => {
    it('빈 칸만 묶음 값으로 채우고, 값이 갈린 칸은 덮지 않고 알린다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
        m.testResults[keyOf(m, 'a')] = { pH: '6.2', organicMatter: '20' }
        m.testResults[keyOf(m, 'b')] = { organicMatter: '25' }
        const out = m.reconcileBundleResults()
        expect(m.testResults[keyOf(m, 'b')].pH).toBe('6.2')
        expect(m.testResults[keyOf(m, 'c')].pH).toBe('6.2')
        expect(m.testResults[keyOf(m, 'b')].organicMatter).toBe('25')
        expect(m.testResults[keyOf(m, 'c')]?.organicMatter).toBeUndefined()
        expect(out.conflicts).toEqual([{ label: '5~7', field: 'organicMatter' }])
    })
    it('🚨 음성 (electron 리뷰 결함 b): 같은 묶음 id라도 경지구분이 섞이면 채우지 않고 충돌로 알린다', () => {
        const m = manager([rec('a', '5', { sampleBundleId: 'B' }), rec('b', '6', { sampleBundleId: 'B', landClass1: '공익직불제' })])
        m.testResults[keyOf(m, 'a')] = { pH: '6.2' }
        const out = m.reconcileBundleResults()
        expect(m.testResults[keyOf(m, 'b')]?.pH).toBeUndefined()
        expect(out.filled).toBe(0)
        expect(out.conflicts).toEqual([{ label: '5~6', field: 'landClass1' }])
    })
    it('🚨 음성: groupId만 같은 레코드는 채우지 않는다', () => {
        const m = manager([rec('a', '5'), rec('b', '6')])
        m.testResults[keyOf(m, 'a')] = { pH: '6.2' }
        m.reconcileBundleResults()
        expect(m.testResults[keyOf(m, 'b')]).toBeUndefined()
    })
})

describe('흙토람 결과 엑셀 가져오기 — 묶음 충돌', () => {
    function preview(logs, rows, existing = {}) {
        const m = manager(logs, null, existing)
        m.resultFields = ['pH']
        // 화면이 쓰는 설정(setupResultImporter)을 그대로 쓴다 — 배선(bundleOf·getSiblingRows)까지 시험한다.
        // init()만 DOM을 묶으므로 막는다.
        const Real = W.HeuktoramResultImporter
        W.HeuktoramResultImporter = class extends Real { init() {} }
        try { m.setupResultImporter() } finally { W.HeuktoramResultImporter = Real }
        const imp = m.resultImporter
        imp._parseInput = () => ({ rows, headers: [], maxCol: 2 })
        imp._state.matchKeyCol = 0
        imp._state.fieldMapping = { pH: 1 }
        imp._recomputePreview()
        return imp._state.preview
    }
    const bundled = () => [rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }),
        rec('c', '7', { sampleBundleId: 'B2' }), rec('d', '8', { sampleBundleId: 'B2' })]

    it('묶음 안 번호끼리 값이 다르면 그 칸은 저장하지 않고 경고', () => {
        const p = preview(bundled(), [['5', '6.2'], ['6', '5.8'], ['7', '5.0']])
        const by = Object.fromEntries(p.matched.map(x => [x.sampleNumber, x.willApply]))
        expect(by).toEqual({ 5: false, 6: false, 7: true })
        expect(p.warnings.join(' ')).toContain('(5: 6.2, 6: 5.8)')
        expect(p.stats.matchedCells).toBe(1)
    })
    it('🚨 음성: 다른 묶음(같은 접수)끼리 값이 달라도 충돌이 아니다', () => {
        const p = preview(bundled(), [['5', '6.2'], ['7', '5.0']])
        expect(p.matched.every(x => x.willApply)).toBe(true)
        expect(p.warnings.length).toBe(0)
    })
    it('🚨 음성: groupId만 같은 레코드끼리 값이 달라도 충돌이 아니다', () => {
        const p = preview([rec('a', '5'), rec('b', '6')], [['5', '6.2'], ['6', '5.8']])
        expect(p.matched.every(x => x.willApply)).toBe(true)
    })
    it('묶인 다른 번호에 이미 다른 값이 있으면 기존값 충돌로 잡힌다(빈칸만 채우기에서 덮지 않게)', () => {
        const p = preview(bundled(), [['5', '6.2']], { b_0_c0: { pH: '5.5' } })
        expect(p.matched[0].hasConflict).toBe(true)
        expect(p.matched[0].oldValue).toBe('5.5')
    })
    it('자기 칸은 새 값과 같아도 묶인 다른 번호 값이 다르면 충돌이다 (복사가 그 값을 덮는다)', () => {
        const p = preview(bundled(), [['5', '6.2']], { a_0_c0: { pH: '6.2' }, b_0_c0: { pH: '5.5' } })
        expect(p.matched[0].hasConflict).toBe(true)
    })
})

describe('접수대장 가져오기 — 「묶음」 열 왕복', () => {
    const fns = () => W.SoilResultImporter._fns
    const run = (rows, dupPolicy) => fns().computePreview({
        rows, mapping: { receptionNumber: 0, name: 1, lotAddress: 2, sampleBundle: 3 }, logs: [], dupPolicy
    })

    it('「묶음」 헤더를 자동 매핑한다', () => {
        expect(fns().computeAutoMapping(['접수번호', '성명', '필지 주소', '묶음']).sampleBundle).toBe(3)
    })
    it('같은 값끼리 묶고, 두 묶음은 따로, 묶음 없는 행은 그대로', () => {
        const p = run([
            ['5', '홍', '내성리 1', '5~6'], ['6', '홍', '내성리 2', '5~6'],
            ['7', '홍', '내성리 3', '7~8'], ['8', '홍', '내성리 4', '7~8'], ['9', '홍', '내성리 5', '']])
        const keys = p.items.map(it => it.bundleKey ?? '')
        expect(keys[0]).toBe(keys[1])
        expect(keys[2]).toBe(keys[3])
        expect(keys[0]).not.toBe(keys[2])
        expect(keys[4]).toBe('')
        expect(p.stats.bundles).toBe(2)
        const plan = fns().planImportGroups(p.items)
        const roots = p.items.map(it => plan.get(it)?.root ?? '')
        expect(roots[0]).toBe(roots[1])
        expect(roots[2]).toBe(roots[3])
        expect(roots[0]).not.toBe(roots[2])
        expect(roots[4]).toBe('')
        // 그룹 수정이 두 번호를 한 카드로 합치지 않도록 필지 자리가 다르다
        expect(p.items.slice(0, 2).map(it => plan.get(it).parcelIndex)).toEqual([1, 2])
    })
    // 이 저장소의 가져오기는 5-1을 5의 중복으로 본다(기존 동작) — 덮어쓰기 정책일 때만 5-1이 저장된다
    it('작물 분할(5, 5-1)과 묶음이 겹치면 5·5-1은 같은 필지 자리', () => {
        const p = run([['5', '홍', '내성리 1', '5~6'], ['5-1', '홍', '내성리 1', '5~6'], ['6', '홍', '내성리 2', '5~6']], 'overwrite')
        const plan = fns().planImportGroups(p.items)
        const slots = p.items.map(it => plan.get(it))
        expect(new Set(slots.map(s => s.root)).size).toBe(1)
        expect(slots.map(s => s.parcelIndex)).toEqual([1, 1, 2])
    })
    // 접수번호는 경지구분마다 따로 매겨져 「5~6」이 두 번 나올 수 있다
    it('경지구분이 다른 같은 표시의 묶음은 합치지 않는다', () => {
        const p = fns().computePreview({
            rows: [['5', '홍', '내성리 1', '5~6', '농가의뢰'], ['6', '홍', '내성리 2', '5~6', '농가의뢰'],
                ['5', '김', '오록리 1', '5~6', '전략'], ['6', '김', '오록리 2', '5~6', '전략']],
            mapping: { receptionNumber: 0, name: 1, lotAddress: 2, sampleBundle: 3, landClass1: 4 }, logs: []
        })
        expect(p.items.map(it => it.status)).toEqual(['new', 'new', 'new', 'new'])
        expect(p.stats.bundles).toBe(2)
        const plan = fns().planImportGroups(p.items)
        const roots = p.items.map(it => plan.get(it).root)
        expect(roots[0]).toBe(roots[1])
        expect(roots[2]).toBe(roots[3])
        expect(roots[0]).not.toBe(roots[2])
        expect(p.items.map(it => plan.get(it).parcelIndex)).toEqual([1, 2, 1, 2])
    })
    it('한 묶음 표시에 경지구분이 섞여 경지구분마다 번호가 하나뿐이면 묶지 않는다', () => {
        const p = fns().computePreview({
            rows: [['5', '홍', '내성리 1', '5~6', '농가의뢰'], ['6', '홍', '내성리 2', '5~6', '전략']],
            mapping: { receptionNumber: 0, name: 1, lotAddress: 2, sampleBundle: 3, landClass1: 4 }, logs: []
        })
        expect(p.items.map(it => it.bundleKey)).toEqual([undefined, undefined])
        expect(p.droppedBundles).toEqual(['5~6'])
    })
    it('번호가 하나뿐인 묶음(일부만 내보낸 대장)은 묶지 않고 알린다', () => {
        const p = run([['5', '홍', '내성리 1', '5~6'], ['9', '홍', '내성리 5', '']])
        expect(p.items[0].bundleKey).toBeUndefined()
        expect(p.droppedBundles).toEqual(['5~6'])
    })
})

describe('흙토람 내보내기 — 묶음은 지번마다 자기 번호의 「필지」 행', () => {
    function rowsOut(logs, pick = () => true) {
        const m = manager(logs)
        m.collectYearInput = { value: '2027' }
        m.resultFields = ['pH']
        m.handleCellEdit(m.allRows[0].key, 'pH', '6.2')
        const data = m.buildWorksheetData(m.flatRows.filter(pick))
        return data.slice(4).map(r => ({ kind: r[0], no: r[7], pH: r[34] }))
    }
    it('5, 6, 7 묶음 → 필지 5·6·7 각자 번호, 결과는 같다', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' }), rec('c', '7', { sampleBundleId: 'B1' })])
        expect(out).toEqual([
            { kind: '필지', no: '5', pH: '6.2' }, { kind: '필지', no: '6', pH: '6.2' }, { kind: '필지', no: '7', pH: '6.2' }])
    })
    it('일부만 골라 내보내면 고른 행만 나간다 (묶음 자동 확장 안 함)', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })], r => r.log.id === 'b')
        expect(out).toEqual([{ kind: '필지', no: '6', pH: '6.2' }])
    })
    it('작물 분할 5-1은 지금처럼 「하위필지」 + 본번 5 (회귀)', () => {
        const out = rowsOut([rec('a', '5', { sampleBundleId: 'B1' }), rec('a1', '5-1', { sampleBundleId: 'B1' }), rec('b', '6', { sampleBundleId: 'B1' })])
        expect(out.map(o => [o.kind, o.no])).toEqual([['필지', '5'], ['하위필지', '5'], ['필지', '6']])
    })
})

// SLS-1-325 3차 리뷰 MAJOR 3: JSON 「추가」가 같은 ID·다른 내용을 새 ID 사본으로 더하던 때는, 사본이 원본과 같은 본번이라
// 사본의 결과 입력이 원본을 덮었다(pH 6.5 → 4.2). 이제 그 건은 불러오지 않는다 — 원본 말고 받을 행이 없다.
describe('JSON 「추가」 뒤 흙토람 결과 입력 (실제 mergeJSONDataDetailed + HeuktoramManager)', () => {
    beforeAll(async () => {
        await import('../../src/shared/utils.js')
        await import('../../src/shared/BaseSampleManager.js')
    })
    const add = (cur, loaded) => W.SampleUtils.mergeJSONDataDetailed(cur, loaded, true)

    it('내용 다른 같은 ID를 추가해도 대장에는 원본뿐이고, 결과 입력은 원본만 바꾼다', () => {
        const original = rec('A', '1', { name: 'A' })
        const merged = add([original], [{ ...original, name: 'B' }])
        expect(merged.conflicts).toHaveLength(1)
        const m = manager(merged.data, null, {})
        expect(m.allRows.map(r => r.log)).toEqual([original])
        m.testResults[keyOf(m, 'A')] = { pH: '6.5' }
        m.handleCellEdit(keyOf(m, 'A'), 'organicMatter', '21')
        expect(m.testResults).toEqual({ [keyOf(m, 'A')]: { pH: '6.5', organicMatter: '21' } })
    })

    it('함께 온 다른 번호의 새 접수에 결과를 입력해도 원본의 결과는 그대로다', () => {
        const original = rec('A', '1', { name: 'A' })
        const merged = add([original], [{ ...original, name: 'B' }, rec('N', '2', { name: '새접수' })])
        const m = manager(merged.data, null, {})
        expect(m.allRows.map(r => r.log.id).sort()).toEqual(['A', 'N'])
        m.testResults[keyOf(m, 'A')] = { pH: '6.5' }
        m.handleCellEdit(keyOf(m, 'N'), 'pH', '4.2')
        expect(m.testResults[keyOf(m, 'A')]).toEqual({ pH: '6.5' })
        expect(m.testResults[keyOf(m, 'N')].pH).toBe('4.2')
    })

    it('같은 백업을 다시 추가해도 결과를 받을 행이 늘지 않는다', () => {
        const original = rec('A', '1', { name: 'A' })
        const backup = [{ ...original, name: 'B' }, rec('N', '2')]
        const once = add([original], backup).data
        const twice = add(once, backup).data
        expect(manager(twice, null, {}).allRows).toHaveLength(2)
    })
})
