// @ts-check
// SLS-1-315 리뷰 A2: 상위 작물을 모두 하위필지로 보낸 필지의 흙토람 대표 행.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

function rec(id, rn, crops, subLots, over = {}) {
    const now = new Date().toISOString();
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '이관시험', phoneNumber: '010-0000-3150',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 5', isMountain: false, subLots, crops,
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 5',
        area: String(crops.reduce((s, c) => s + Number(c.area || 0), 0)),
        cropsDisplay: crops.map(c => c.name).join(', ') || '-'
    }, over);
}

/** 옛 꼬리표: 깨는 하위필지 내성리 5-1로 배정만 되고 상위에 남아 있다 */
const legacy = (subLot = { lotAddress: '내성리 5-1', crops: [] }) => rec('x', '7', [
    { name: '고추', area: '100', unit: 'm2' },
    { name: '깨', area: '30', unit: 'm2', subLotTarget: '내성리 5-1' }
], [subLot]);

async function openSoil(page, logs, results, opt = {}) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, results, sublots }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(results || {}));
        localStorage.setItem('heuktoram_year', String(y));
        if (sublots) localStorage.setItem('app_soil_sublots', 'on');
    }, { y: YEAR, logs, results, sublots: !!opt.sublots });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    /** @type {any} */ (page).dialogs = [];
    page.on('dialog', (d) => { /** @type {any} */ (page).dialogs.push(d.message()); return d.accept(); });
    await page.click('.nav-btn[data-view="list"]');
}

const stored = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')
    .map((l) => ({ id: l.id, own: l.parcels[0].crops.map((c) => c.name), tags: l.parcels[0].crops.map((c) => c.subLotTarget || ''),
        sub: (l.parcels[0].subLots || []).map((s) => (typeof s === 'string' ? `str:${s}` : s.crops.map((c) => c.name).join('+'))),
        cropsDisplay: l.cropsDisplay, area: l.area })), YEAR);

const listRows = (page) => page.evaluate(() => /** @type {any} */ (window).soilManager.currentFlatRows
    .map((r) => [r._displayNumber, r._lotAddress, r._cropsDisplay, r._areaDisplay]));

async function heuktoramPh(page) {
    await page.goto('/heuktoram/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), { timeout: 15000 });
    return page.evaluate(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return m.allRows.map((r) => [r.displayNumber, (r.subLot ? `${r.subLot.lotAddress}:` : '') + (r.crop?.name || ''),
            (m.testResults[r.key] || {}).pH || '']);
    });
}

async function save(page) {
    await page.click('#navSubmitBtn');
    await expect.poll(async () => page.evaluate(() => {
        const m = /** @type {any} */ (window).soilManager;
        return !m.editingGroupId && !m.editingLogId;
    }), { timeout: 15000 }).toBe(true);
}

/** 로드 이관이 끝날 때까지 — 결과 저장소를 비동기로 읽는다 */
const migrated = (page, id = 'x') => expect.poll(async () => (await stored(page)).find((l) => l.id === id)?.tags.join(''), { timeout: 10000 }).toBe('');

test.describe('A2 — 상위 작물을 모두 하위필지로 보내도 대표 필지 행이 남는다', () => {
    test('작물 창에서 하나뿐인 상위 작물을 배정하면 흙토람에 빈 대표 행 + 하위필지 행', async ({ page }) => {
        await openSoil(page, [rec('y', '8', [{ name: '고추', area: '100', unit: 'm2' }], [{ lotAddress: '내성리 5-1', crops: [] }])],
            { y_0_c0: { pH: '6.1' } }, { sublots: true });
        await page.locator('#logTableBody tr[data-id="y"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('#cropAreaList .sublot-select').first().selectOption('내성리 5-1');
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await heuktoramPh(page)).toEqual([['8', '', ''], ['8-1', '내성리 5-1:고추', '6.1']]);
    });
});
