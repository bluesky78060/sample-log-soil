import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import * as XLSXStyle from 'xlsx-js-style'

// SLS-1-302 R1: 흙토람 64열 서식의 분할 경작자 주소(U~AB)를 접수 가져오기로 읽는다.
//
// 🚨 고치기 전에는 addressRoad가 U 한 칸만 잡아 **시도만 저장됐다.** 미리보기도 '신규'로 통과했다.
//    그래서 순수 함수만 보지 않고 실제 파일 → _handleFile → 자동 매핑 → _commit →
//    addImportedRecord → localStorage까지 돌린다.
// ⚠️ 머리글은 손으로 적지 않고 실물 서식 fixture의 1~4행을 쓴다.

const XLSX = XLSXStyle.default || XLSXStyle
const FIXTURE = 'tests/fixtures/heuktoram-soil-form.xlsx'
const YEAR = 2026
const STORE_KEY = `soilSampleLogs_${YEAR}`

// U~AB = 20~27, T = 19
const U = 20
const SYN = {
    person: 'SYNTH_PERSON', sido: 'SYNTH_SIDO', sigungu: 'SYNTH_SIGUNGU', eup: 'SYNTH_EUP',
    road: 'SYNTH_ROAD', bon: '302', bu: '9', detail: 'SYNTH_DETAIL', building: 'SYNTH_BUILDING',
}
const FULL_ROAD = 'SYNTH_SIDO SYNTH_SIGUNGU SYNTH_EUP SYNTH_ROAD 302-9 (SYNTH_BUILDING)'

let fns, importer, headerRows, saved

beforeAll(async () => {
    const wb = XLSX.read(readFileSync(resolve(process.cwd(), FIXTURE)), { type: 'buffer' })
    headerRows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }).slice(0, 4)
    // fixture가 바뀌면 이 시험이 엉뚱한 칸을 채운다 — 위치부터 못박는다
    expect(String(headerRows[2][U]).trim(), 'fixture 3행 U가 경작자 주소가 아니다').toBe('경작자 주소')
    expect(String(headerRows[3][U]).trim(), 'fixture 4행 U가 시도가 아니다').toBe('시도')

    await import('../../src/shared/BaseSampleManager.js')
    if (window.DOMPurify && typeof window.DOMPurify.addHook !== 'function') window.DOMPurify.addHook = () => {}
    await import('../../src/shared/sanitize.js')
    globalThis.sanitizeHTML = window.sanitizeHTML
    globalThis.escapeHTML = window.escapeHTML
    await import('../../src/soil/soil-log-record.js')
    await import('../../src/soil/reception-number.js')
    await import('../../src/soil/soil-script.js')
    await import('../../src/soil/soil-result-importer.js')
    importer = window.SoilResultImporter
    fns = importer._fns

    saved = { XLSX: window.XLSX, toast: window.showToast, mgr: window.soilManager }
    window.XLSX = XLSX
    window.showToast = () => {}
    importer._ensureBuilt()
    importer.close = () => {}
})
afterAll(() => {
    window.XLSX = saved.XLSX; window.showToast = saved.toast; window.soilManager = saved.mgr
})

let manager
beforeEach(() => {
    localStorage.clear()
    // 저장 경로(addImportedRecord → saveLogs)는 실제 구현을 쓴다. 화면 갱신만 막는다.
    manager = Object.create(window.SoilSampleManager.prototype)
    Object.assign(manager, {
        storageKey: 'soilSampleLogs', sampleLogs: [], selectedYear: YEAR, _firebaseCache: new Map(),
        filterAndRenderLogs() {}, log() {}, _warnIfStorageNearFull() {}, updateRecordCount() {},
    })
    window.soilManager = manager
    importer._state = importer._initialState()
})

/** 64열 데이터 한 행. 분석 필수칸은 가져오기와 무관해 비워 둔다 */
function dataRow(over = {}) {
    const r = new Array(64).fill('')
    Object.assign(r, { 0: '필지', 7: '302', 8: '대상시도', 9: '대상시군구', 10: '대상읍면동', 31: 'SYNTH_CROP' })
    Object.assign(r, {
        19: SYN.person, 20: SYN.sido, 21: SYN.sigungu, 22: SYN.eup, 23: SYN.road,
        24: SYN.bon, 25: SYN.bu, 26: SYN.detail, 27: SYN.building,
    })
    return Object.assign(r, over)
}

async function load(aoa) {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), '검정정보일괄입력')
    const bytes = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
    await importer._handleFile({
        name: 'synthetic.xlsx', size: bytes.length,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    })
    return importer._state
}

/** 데이터 행(마지막 미리보기 항목)을 저장하고 저장소에서 다시 읽는다 */
function commitLast(state) {
    const last = state.preview.items.at(-1)
    expect(last.status, `데이터 행이 저장 대상이 아니다: ${last.status}`).toBe('new')
    importer._commit()
    const disk = JSON.parse(localStorage.getItem(STORE_KEY) || '[]')
    expect(disk.length, '저장소에 레코드가 없다').toBeGreaterThan(0)
    return { mem: manager.sampleLogs.at(-1), disk: disk.at(-1) }
}

describe('실제 파일 → 저장: 분할 경작자 주소를 한 주소로 합친다', () => {
    it('1. 원본 서식 그대로(3행 머리글 + 4행 소분류) — 시도만 저장되지 않는다', async () => {
        const s = await load([...headerRows, dataRow()])
        expect(s.headerRowIdx, '머리글을 3행으로 못 잡았다').toBe(2)
        // 조각 열(U~AB)은 어디에도 자동 매핑되지 않는다
        const mappedCols = Object.values(s.fieldMapping)
        for (let c = U; c < U + 8; c++) expect(mappedCols, `조각 열 ${c}가 매핑됐다`).not.toContain(c)
        expect(s.fieldMapping.addressRoad, '조합 열이 아닌 곳을 주소로 잡았다').toBe(64)
        expect(s.fieldMapping.addressDetail).toBe(65)

        const { mem, disk } = commitLast(s)
        for (const rec of [mem, disk]) {
            expect(rec.addressRoad).toBe(FULL_ROAD)
            expect(rec.addressDetail).toBe(SYN.detail)
            expect(rec.name).toBe(SYN.person)
        }
    })

    it('2. 4행 소분류 줄은 주소 라벨("시도 시군구…")을 만들지 않는다', async () => {
        const s = await load([...headerRows, dataRow()])
        const subRowItem = s.preview.items[0]
        expect(subRowItem.rec.addressRoad).toBe('')
        expect(subRowItem.rec.addressDetail).toBe('')
    })

    it('3. 2단 병합된 머리글("경작자 주소 시도"…) 한 줄도 같은 결과', async () => {
        const merged = fns.mergeHeaderRows(headerRows[2], headerRows[3])
        expect(merged[U]).toBe('경작자 주소 시도')
        const s = await load([merged, dataRow()])
        expect(s.headerRowIdx).toBe(0)
        expect(s.fieldMapping.addressRoad).toBe(64)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
        expect(disk.addressDetail).toBe(SYN.detail)
    })

    it('4. 소분류 줄을 지운 단독 "경작자 주소" 머리글도 감지한다', async () => {
        const s = await load([...headerRows.slice(0, 3), dataRow()])
        expect(s.headerRowIdx).toBe(2)
        expect(s.fieldMapping.addressRoad).toBe(64)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
    })

    // ⚠️ 원본 서식은 뒤 칸 '개인 (농업e지 조회용)'으로도 잡히므로, 소분류 줄 판정은
    //    뒤 열을 잘라낸 파일에서만 따로 검사된다.
    it('4-1. 뒤 열을 지운 파일은 4행 소분류 줄로 감지한다', async () => {
        const cut = (r) => r.slice(0, U + 8)
        const s = await load([...headerRows.map(cut), cut(dataRow())])
        expect(s.fieldMapping.addressRoad).toBe(U + 8)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
    })

    it('5. U(시도)가 비어도 나머지 조각이 버려지지 않는다', async () => {
        const s = await load([...headerRows, dataRow({ [U]: '' })])
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe('SYNTH_SIGUNGU SYNTH_EUP SYNTH_ROAD 302-9 (SYNTH_BUILDING)')
    })

    it('6. 붙여넣기(머리글 포함)도 같은 감지를 거친다', async () => {
        const tsv = [headerRows[2], headerRows[3], dataRow()]
            .map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')
        importer._state.mode = 'paste'
        importer._state.rawText = tsv
        importer._autoMap(true)
        const s = importer._state
        expect(s.fieldMapping.addressRoad).toBe(64)
        expect(s.preview.items.at(-1).rec.addressRoad).toBe(FULL_ROAD)
    })
})

// 🚨 붙여넣기 칸을 고치면 _refresh()만 돈다. 가상 열은 맨 끝이라
//    열이 늘면 밀리는데, 매핑이 옛 번호(이제 실제 데이터 열)를 가리켜 엉뚱한 값이 저장됐다.
describe('붙여넣기 칸을 고친 뒤에도 가상 열 매핑이 따라간다', () => {
    const tsvOf = (rows) => rows
        .map((r) => r.map((c) => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n')
    const typeInto = (text) => {
        importer._els.textarea.value = text
        importer._els.textarea.dispatchEvent(new window.Event('input'))
    }
    const pasteAndMap = () => {
        importer._state.mode = 'paste'
        typeInto(tsvOf([headerRows[2], headerRows[3], dataRow()]))
        importer._autoMap(true)
        expect(importer._state.fieldMapping.addressRoad).toBe(64)
    }

    it('11. 데이터 행 끝에 칸을 더하면 매핑이 새 가상 열로 옮겨진다', () => {
        pasteAndMap()
        typeInto(tsvOf([headerRows[2], headerRows[3], [...dataRow(), 'EXTRA_NOTE']]))
        const s = importer._state
        expect(s.fieldMapping.addressRoad, '옛 번호에 남았다 — 실제 데이터 열을 가리킨다').toBe(65)
        expect(s.fieldMapping.addressDetail).toBe(66)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
        expect(disk.addressDetail).toBe(SYN.detail)
    })

    it('12. 손으로 고른 가상 열도 함께 옮겨진다', () => {
        pasteAndMap()
        const sel = document.querySelector('select[data-field-key="note"]')
        sel.value = '65'
        sel.dispatchEvent(new window.Event('change'))
        typeInto(tsvOf([headerRows[2], headerRows[3], [...dataRow(), 'EXTRA_NOTE']]))
        expect(importer._state.fieldMapping.note).toBe(66)
    })

    // 🚨 번호로 소유를 추정하면, 실제 열을 지웠다 되살릴 때
    //    그 열의 매핑이 가상 열 매핑으로 오인돼 옮겨지고 조합 주소가 비고로 저장됐다.
    it('12-1. 실제 열을 지웠다 되살려도 그 열의 매핑이 가상 열로 옮겨지지 않는다', () => {
        importer._state.mode = 'paste'
        const withNote = [[...headerRows[2], '비고'], [...headerRows[3], ''], [...dataRow(), 'ORIGINAL_NOTE']]
        typeInto(tsvOf(withNote))
        importer._autoMap(true)
        const s = importer._state
        expect(s.fieldMapping.note, '비고 열을 못 잡았다 — 시나리오가 성립하지 않는다').toBe(64)
        expect(s.fieldMapping.addressRoad).toBe(65)

        typeInto(tsvOf([headerRows[2], headerRows[3], dataRow()]))
        // 사라진 열의 매핑이 이제 가상 주소 열(64)을 읽으면 안 된다
        expect(s.preview.items.at(-1).rec.note).not.toBe(FULL_ROAD)

        typeInto(tsvOf(withNote))
        // 사라졌던 열의 매핑은 지워진다 — 다시 고르게 둔다(틀린 값을 저장하는 것보다 낫다)
        expect(s.fieldMapping.note, '비고 매핑이 가상 열로 옮겨졌다').toBeUndefined()
        expect(s.fieldMapping.addressRoad).toBe(65)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
        expect(JSON.stringify(disk.parcels), '조합 주소가 비고로 저장됐다').not.toContain(FULL_ROAD)
    })

    it('12-2. 감지가 나중에 생기면(소분류 줄을 뒤늦게 붙임) 시도 칸에 걸린 옛 매핑을 버린다', () => {
        importer._state.mode = 'paste'
        const cut = (r) => r.slice(0, U + 8)
        typeInto(tsvOf([cut(headerRows[2]), cut(dataRow())]))
        importer._autoMap(true)
        const s = importer._state
        expect(s.fieldMapping.addressRoad, '감지 전엔 U를 잡는다 — 시나리오 전제').toBe(U)

        typeInto(tsvOf([cut(headerRows[2]), cut(headerRows[3]), cut(dataRow())]))
        expect(s.fieldMapping.addressRoad).toBe(U + 8)
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe(FULL_ROAD)
    })

    it('13. 소분류 줄을 지워 가상 열이 사라지면 그 매핑을 지운다 (다른 열을 가리키게 두지 않는다)', () => {
        pasteAndMap()
        const cut = (r) => r.slice(0, U + 8)
        // 뒤 열까지 잘라 서식 판별(소분류 줄·꼬리)이 모두 사라지게 한다
        typeInto(tsvOf([cut(headerRows[2]), cut(dataRow()), cut(dataRow())]))
        const s = importer._state
        expect(s.fieldMapping.addressRoad).toBeUndefined()
        expect(s.fieldMapping.addressDetail).toBeUndefined()
    })
})

describe('회귀 금지 — 기존 단일 주소 열', () => {
    it('7. "농가주소" 한 칸의 전체 주소는 그대로 저장된다', async () => {
        const s = await load([
            ['성명', '농가주소', '연락처', '작물', '면적', '구분', '비고'],
            ['SYNTH_PERSON', 'SYNTH_SIDO SYNTH_SIGUNGU SYNTH_ROAD 302', '01000000302', 'SYNTH_CROP', '302', '논', ''],
        ])
        expect(s.fieldMapping.addressRoad).toBe(1)
        expect(s.fieldMapping.addressDetail, '없는 상세주소를 매핑했다').toBeUndefined()
        const { disk } = commitLast(s)
        expect(disk.addressRoad).toBe('SYNTH_SIDO SYNTH_SIGUNGU SYNTH_ROAD 302')
        expect(disk.addressDetail).toBe('')
    })

    it('8. 서식 고유 배치가 아니면 "경작자 주소"를 묶지 않는다 (지금처럼 그 열을 쓴다)', () => {
        const headers = ['경작자명', '경작자 주소', '', '', '', '', '', '', '', '비고']
        expect(fns.detectSplitFarmerAddress(headers, ['홍길동', '전체 주소'])).toBe(-1)
        const parsed = fns.withFarmerAddress(headers, [['A', 'B']], null)
        expect(parsed.farmerAddr).toBeNull()
        expect(fns.autoMapParsed(parsed).addressRoad).toBe(1)
    })
})

describe('조합 규칙', () => {
    it('9. 참고항목이 이미 괄호면 두 번 감싸지 않는다 · 부번 없으면 본번만', () => {
        expect(fns.composeFarmerAddress(['A', 'B', '', 'R', '12', '', 'D', '(X동, Y아파트)']))
            .toEqual({ road: 'A B R 12 (X동, Y아파트)', detail: 'D' })
    })
    it('10. 전부 비면 빈 주소', () => {
        expect(fns.composeFarmerAddress(new Array(8).fill(''))).toEqual({ road: '', detail: '' })
    })
})

describe('가져오기 묶음 — 대표와 작물 분할 형제는 함께 저장되거나 함께 빠진다 (SLS-1-325)', () => {
    const quota = () => { const e = new Error('quota'); e.name = 'QuotaExceededError'; return e }
    const prime = () => manager._readStoredLogs(STORE_KEY)   // 로드한 것과 같은 기준

    it('저장소가 거부하면 대표도 형제도 남지 않는다', () => {
        manager.sampleLogs = prime()
        manager.showToast = () => {}
        const batch = manager.beginImportBatch()
        manager.addImportedRecord({ name: 'SYNTH_A', receptionNumber: '7', lotAddress: 'X 1' }, batch)
        manager.addImportedRecord({ name: 'SYNTH_A', receptionNumber: '7-1', lotAddress: 'X 1' }, batch)
        const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw quota() })
        expect(() => manager.commitImportBatch(batch)).toThrow(expect.objectContaining({ saveRejected: true }))
        spy.mockRestore()
        expect(manager.sampleLogs).toEqual([])
        expect(localStorage.getItem(STORE_KEY)).toBeNull()
    })

    it('묶음은 한 번에 쓰고, 중간 오류로 버린 묶음은 메모리에서도 빠진다', () => {
        manager.sampleLogs = prime()
        const ok = manager.beginImportBatch()
        manager.addImportedRecord({ name: 'SYNTH_B', receptionNumber: '8', lotAddress: 'X 2' }, ok)
        manager.addImportedRecord({ name: 'SYNTH_B', receptionNumber: '8-1', lotAddress: 'X 2' }, ok)
        manager.commitImportBatch(ok)
        expect(JSON.parse(localStorage.getItem(STORE_KEY)).map(l => l.receptionNumber)).toEqual(['8', '8-1'])

        const bad = manager.beginImportBatch()
        manager.addImportedRecord({ name: 'SYNTH_C', receptionNumber: '9', lotAddress: 'X 3' }, bad)
        manager.abortImportBatch(bad)
        expect(manager.sampleLogs.map(l => l.receptionNumber)).toEqual(['8', '8-1'])
        manager.abortImportBatch(ok)   // 이미 쓴 묶음은 되돌리지 않는다
        expect(manager.sampleLogs.map(l => l.receptionNumber)).toEqual(['8', '8-1'])
    })
})
