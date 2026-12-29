import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// SLS-1-315: 옛 하위필지 결함 5건 + 작물 배정 + 설정 「하위필지 접수」. 합성 데이터만 쓴다.
// 기준 구현: sample-log-electron SAMPL-1-203 (f189c36).

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')

let R, S, Setting, soil, heuk

beforeAll(async () => {
    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') window.DOMPurify.addHook = () => {}
    await import('../../src/shared/sanitize.js')
    globalThis.sanitizeHTML = window.sanitizeHTML
    globalThis.escapeHTML = window.escapeHTML
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/sublot-identity.js')
    await import('../../src/soil/sublot-setting.js')
    await import('../../src/soil/sample-bundle.js')
    await import('../../src/soil/soil-result-remap.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/heuktoram/heuktoram-script.js')
    R = window.SoilLogRecord
    S = window.SubLotIdentity
    Setting = window.SubLotSetting
    soil = Object.create(window.SoilSampleManager.prototype)
    heuk = Object.create(window.HeuktoramManager.prototype)
})

/** 상위 작물 2개 + 하위1 작물 2개 + 하위2 작물 1개 (설계 보고서의 재현 자료) */
const sublotLog = () => ({
    id: 'L1', receptionNumber: '5', name: '홍', parcels: [{
        lotAddress: '내성리 100', isMountain: true,
        crops: [{ name: '고추', area: '100' }, { name: '배추', area: '50', unit: 'pyeong' }],
        subLots: [
            { lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30' }, { name: '무', area: '20' }] },
            { lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
        ],
    }],
})

/** SLS-1-265 시절 저장본: 작물 2개로 나뉜 주작물 레코드(하위 지번 2개) */
const legacySplitLog = () => ({
    id: 'A', receptionNumber: '503', cropIndex: 1, cropSplitCount: 2, parcels: [{
        lotAddress: '내성리 100', crops: [{ name: '벼', area: '500' }],
        subLots: [
            { lotAddress: '내성리 101', crops: [{ name: '보리', area: '100' }] },
            { lotAddress: '내성리 102', crops: [{ name: '밀', area: '200' }, { name: '콩', area: '10' }] },
        ],
    }],
})

const listNumbers = (log) => soil.flattenLogsForTable([log]).map(r => [r._displayNumber, r._lotAddress])

describe('결함 1 — 흙토람 -N 번호가 목록과 같다', () => {
    it('하위필지 작물이 둘 이상이어도 하위필지 순번으로 센다', () => {
        const rows = heuk._rowsForLog(sublotLog())
        expect(rows.map(r => r.displayNumber)).toEqual(['5', '5', '5-1', '5-1', '5-2'])
        const byAddr = new Map(rows.map(r => [r.subLot ? r.subLot.lotAddress : '내성리 100 (산)', r.displayNumber]))
        for (const [num, lot] of listNumbers(sublotLog())) expect(byAddr.get(lot), lot).toBe(num)
    })

    it('옛 분할 레코드(cropSplitCount 2)는 저장된 번호 그대로 읽는다', () => {
        expect(listNumbers(legacySplitLog()).map(([n]) => n)).toEqual(['503', '503-2', '503-3'])
        expect(heuk._rowsForLog(legacySplitLog()).map(r => r.displayNumber)).toEqual(['503', '503-2', '503-3', '503-3'])
    })

    it('결과 저장 키와 필지구분은 바뀌지 않는다', () => {
        const rows = heuk._rowsForLog(sublotLog())
        expect(rows.map(r => r.key)).toEqual(['L1_0_c0', 'L1_0_c1', 'L1_0_s0_c0', 'L1_0_s0_c1', 'L1_0_s1_c0'])
        expect(rows.map(r => r.isSubLot)).toEqual([false, true, true, true, true])
    })
})

describe('결함 2 — 하위 행의 삭제가 접수 전체를 지운다', () => {
    it('목록은 접수 첫 행과 딸린 하위필지 행을 구분한다', () => {
        const list = soil.flattenLogsForTable([sublotLog()])
        expect(list.map(r => r._isFirstRow)).toEqual([true, false, false])
        expect(list.map(r => r._displayNumber)).toEqual(['5', '5-1', '5-2'])
    })

    it('삭제 확인 문구가 함께 지워질 하위필지를 적는다', () => {
        expect(soil.deleteConfirmText(sublotLog())).toContain('하위필지 2개(5-1, 5-2)도 함께 삭제')
        expect(soil.deleteConfirmText(legacySplitLog())).toContain('하위필지 2개(503-2, 503-3)')
        expect(soil.deleteConfirmText({ receptionNumber: '6', parcels: [{ subLots: [] }] })).toBe('정말 삭제하시겠습니까?')
    })
})

describe('결함 3 — 등록결과에 하위필지 작물·면적이 나온다', () => {
    it('하위필지마다 번호·지번·작물·단위를 싣는다', () => {
        const v = R.registrationParcelView(sublotLog().parcels[0], { receptionNumber: '5' })
        expect(v.crops).toEqual([{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'pyeong' }])
        expect(v.subLots).toEqual([
            { number: '5-1', lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '20', unit: 'm2' }] },
            { number: '5-2', lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
        ])
    })

    it('문자열 하위필지(옛 자료)도 주소를 싣는다', () => {
        expect(R.registrationParcelView({ crops: [], subLots: ['내성리 9'] }, { receptionNumber: '7' }).subLots)
            .toEqual([{ number: '7-1', lotAddress: '내성리 9', crops: [] }])
    })
})

describe('결함 4 — 접수대장 왕복', () => {
    const imported = (rec) => {
        soil.sampleLogs = []
        soil.log = () => {}
        soil.selectedYear = 2026
        soil.commitLogChange = () => true   // 저장 계층은 보지 않는다 (가져오기 묶음이 이것으로 쓴다)
        soil.firebaseSaveRecords = () => {}
        soil.filterAndRenderLogs = () => {}
        return soil.addImportedRecord(rec)
    }

    it('(산)은 산 표시로 돌아오고 주소에 남지 않는다', () => {
        const p = imported({ receptionNumber: '5', name: '홍', lotAddress: '내성리 100 (산)', cropsDisplay: '고추', area: '150' }).parcels[0]
        expect(p.lotAddress).toBe('내성리 100')
        expect(p.isMountain).toBe(true)
    })

    it('작물은 하나씩 나뉘고 면적 합은 첫 작물에 둔다', () => {
        const rec = imported({ receptionNumber: '5', name: '홍', lotAddress: '내성리 100', cropsDisplay: '고추, 배추', area: '150' })
        expect(rec.parcels[0].crops.map(c => [c.name, c.area])).toEqual([['고추', '150'], ['배추', '']])
        expect(rec.cropsDisplay).toBe('고추, 배추')
        expect(rec.area).toBe('150')
    })

    it('작물명 없이 면적만 온 행은 면적을 잃지 않는다', () => {
        const rec = imported({ receptionNumber: '8', name: '홍', lotAddress: '내성리 8', cropsDisplay: '', area: '70' })
        expect(rec.area).toBe('70')
        expect(rec.parcels[0].crops).toEqual([])
    })

    it('산 표시 없는 주소는 그대로다', () => {
        expect(R.splitMountainSuffix('내성리 산 12')).toEqual({ lotAddress: '내성리 산 12', isMountain: false })
    })
})

describe('결함 5 — 평은 ㎡로 환산해 더한다(3.3058, 흙토람과 같음)', () => {
    const parcel = (crops) => ({ lotAddress: 'a', isMountain: false, subLots: [], category: '', purpose: '', note: '', crops })

    it('레코드 area: 100㎡ + 50평 = 265', () => {
        const r = R.buildSoilLogRecord(parcel([{ name: '고추', area: '100' }, { name: '배추', area: '50', unit: 'pyeong' }]),
            { receptionNumber: '5', commonData: {}, groupId: 'g', index: 0, totalParcels: 1 })
        expect(r.area).toBe(String(100 + Math.round(50 * 3.3058)))
    })

    it('분할 레코드의 평 작물도 ㎡로 적는다', () => {
        const r = R.buildSoilLogRecord(parcel([]), { receptionNumber: '5-1', commonData: {}, groupId: 'g', index: 0, totalParcels: 1,
            crop: { name: '깨', area: '10', unit: 'pyeong' }, cropIndex: 1, cropSplitCount: 2 })
        expect(r.area).toBe(String(Math.round(10 * 3.3058)))
    })

    it('흙토람과 같은 환산값이다', () => {
        expect(read('src/heuktoram/heuktoram-script.js')).toContain(`const PYEONG_TO_SQM = ${R.PYEONG_TO_SQM};`)
    })
})

describe('하위필지 작물 배정 (soil에만 있던 결함)', () => {
    const editor = (parcel) => {
        const m = Object.create(window.SoilSampleManager.prototype)
        m.parcels = [parcel]
        m.currentParcelIdForCrop = parcel.id
        m.currentSubLotParcelId = null
        m.currentSubLotIndex = null
        for (const f of ['updateCropsAreaDisplay', 'updateParcelSummary', 'updateParcelsData', 'updateSubLotsDisplay', '_syncFirstCropInputs']) m[f] = () => {}
        m.cropAreaModal = null
        return m
    }

    it('상위 작물 모달에서 하위필지로 배정한 작물이 실제로 그 하위필지로 옮겨진다', () => {
        const parcel = { id: 'p', lotAddress: '내성리 1', crops: [{ name: '고추', area: '10' }],
            subLots: [{ lotAddress: '내성리 1-1', crops: [] }] }
        const m = editor(parcel)
        m.tempCropAreas = [
            { name: '고추', area: '10', subLotTarget: 'all' },
            { name: '마늘', area: '5', subLotTarget: '내성리 1-1' },
        ]
        m.confirmCropArea()
        expect(parcel.crops.map(c => c.name)).toEqual(['고추'])
        expect(parcel.subLots[0].crops.map(c => c.name)).toEqual(['마늘'])
        expect(parcel.subLots[0].crops[0].subLotTarget, '위치가 곧 소속이다').toBeUndefined()
        // 내보내기·목록이 읽는 자리에 나온다
        const rows = soil.flattenLogsForTable([{ id: 'x', receptionNumber: '9', parcels: [parcel] }])
        expect(rows.map(r => [r._displayNumber, r._cropsDisplay])).toEqual([['9', '고추'], ['9-1', '마늘']])
    })

    it('모달을 다시 열면 하위필지 작물도 그 소속으로 보인다', () => {
        const parcel = { id: 'p', lotAddress: '내성리 1', crops: [{ name: '고추', area: '10' }],
            subLots: [{ lotAddress: '내성리 1-1', crops: [{ name: '마늘', area: '5' }] }] }
        const m = editor(parcel)
        m.renderCropAreaModal = () => {}
        m.openCropAreaModal('p')
        expect(m.tempCropAreas.map(c => [c.name, c.subLotTarget])).toEqual([['고추', 'all'], ['마늘', '내성리 1-1']])
    })

    it('하위필지 선택값은 주소 문자열이다([object Object] 아님)', () => {
        expect(S.buildOptions([{ lotAddress: '내성리 1-1', crops: [] }, '내성리 1-2']).map(o => o.value))
            .toEqual(['all', '내성리 1-1', '내성리 1-2'])
        expect(S.resolveForEdit('[object Object]', [{ lotAddress: '내성리 1-1' }])).toBe('all')
    })

    it('모달을 취소해도 하위필지 상태가 다음 상위 작물 모달로 새지 않는다', () => {
        const m = editor({ id: 'p', lotAddress: 'a', crops: [], subLots: [] })
        m.currentSubLotParcelId = 'p'
        m.currentSubLotIndex = 0
        m.closeCropAreaModalFn()
        expect([m.currentSubLotParcelId, m.currentSubLotIndex]).toEqual([null, null])
    })
})

describe('하위필지가 있으면 접수 1건 (electron 방식)', () => {
    const build = (parcel) => {
        const m = Object.create(window.SoilSampleManager.prototype)
        return m._buildLogsForParcels([parcel], { baseNumber: 503, isFillNumber: false, commonData: { name: '홍' }, groupId: 'g' })
    }
    const parcelOf = (crops, subs) => ({ lotAddress: '내성리 100', isMountain: false, category: '', purpose: '', note: '',
        crops: crops.map(n => ({ name: n, area: '10' })), subLots: subs.map(a => ({ lotAddress: a, crops: [] })) })

    it('작물 2개 + 하위필지 2개 → 레코드 1건, 번호 503 / 503-1 / 503-2', () => {
        const logs = build(parcelOf(['벼', '콩'], ['101', '102']))
        expect(logs.map(l => l.receptionNumber)).toEqual(['503'])
        expect(logs[0].parcels[0].crops.map(c => c.name)).toEqual(['벼', '콩'])
        expect(listNumbers(logs[0]).map(([n]) => n)).toEqual(['503', '503-1', '503-2'])
    })

    it('하위필지가 없으면 종전대로 작물마다 나눈다', () => {
        expect(build(parcelOf(['벼', '콩'], [])).map(l => l.receptionNumber)).toEqual(['503', '503-1'])
    })
})

describe('설정 「하위필지 접수」', () => {
    const mem = () => {
        const m = new Map()
        return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
    }

    it('기본은 끔이고 app_* 키에 PC별로 저장한다', () => {
        const st = mem()
        expect(Setting.KEY).toBe('app_soil_sublots')
        expect(Setting.isEnabled(st)).toBe(false)
        Setting.setEnabled(st, true)
        expect(Setting.isEnabled(st)).toBe(true)
        Setting.setEnabled(st, false)
        expect(st.m.size).toBe(0)
    })

    it('끄면 새 필지에는 입력칸이 없고, 하위필지가 이미 있으면 계속 보인다', () => {
        expect(Setting.showInputFor({ subLots: [] }, false)).toBe(false)
        expect(Setting.showInputFor({ subLots: [] }, true)).toBe(true)
        expect(Setting.showInputFor({ subLots: [{ lotAddress: 'x', crops: [] }] }, false)).toBe(true)
    })

    it('클라우드 동기화·백업 경로에 키가 없다', () => {
        for (const f of ['src/shared/firestore-db.js', 'src/shared/storage-manager.js', 'src/shared/sync-utils.js']) {
            expect(read(f), f).not.toContain('app_soil_sublots')
        }
    })
})

describe('배정으로 옮긴 작물이 화면 상태를 저장에 남기지 않는다', () => {
    it('그룹 수정의 origLogId는 하위 지번 작물에서도 빠진다', () => {
        const parcel = { lotAddress: 'a', isMountain: false, category: '', purpose: '', note: '',
            crops: [{ name: '고추', area: '1', origLogId: 'A' }],
            subLots: [{ lotAddress: 'a-1', crops: [{ name: '마늘', area: '2', origLogId: 'B' }] }, 'a-2'] }
        const r = R.buildSoilLogRecord(parcel, { receptionNumber: '5', commonData: {}, groupId: 'g', index: 0, totalParcels: 1 })
        expect(r.parcels[0].subLots).toEqual([{ lotAddress: 'a-1', crops: [{ name: '마늘', area: '2' }] }, 'a-2'])
        expect(parcel.subLots[0].crops[0].origLogId, '폼 자료는 그대로').toBe('B')
    })
})
