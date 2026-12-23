// @ts-check
// SLS-1-314: 검정결과 행 키는 `${log.id}_${필지 자리}_c${작물 자리}`(하위 지번은 `_s${자리}`)다.
// 접수 화면에서 앞 작물·필지·하위 지번을 지우면 흙토람 화면의 결과가 어느 행에 붙는가.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

function rec(id, rn, crops, over = {}) {
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '순서테스트', phoneNumber: '010-0000-3140',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 5', isMountain: false, subLots: [],
            crops: crops.map((name) => ({ name, area: '100', unit: 'm2' })), category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 5', area: String(100 * crops.length), cropsDisplay: crops.join(', ')
    }, over);
}

/** 접수 화면에서 시드 → 수정 → 저장 */
async function openSoil(page, logs, results) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, results }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(results));
        localStorage.setItem('heuktoram_year', String(y));
    }, { y: YEAR, logs, results });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    page.on('dialog', (d) => d.accept());
    await page.click('.nav-btn[data-view="list"]');
}

async function save(page) {
    await page.click('#navSubmitBtn');
    await expect.poll(async () => page.evaluate(() => {
        const m = /** @type {any} */ (window).soilManager;
        return !m.editingGroupId && !m.editingLogId;
    }), { timeout: 15000 }).toBe(true);
}

/** 흙토람 화면: 행 작물(하위 지번이면 '지번:작물') → pH */
async function heuktoramPh(page) {
    await page.goto('/heuktoram/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), { timeout: 15000 });
    return page.evaluate(() => {
        const m = /** @type {any} */ (window).heuktoramManager;
        return Object.fromEntries(m.allRows.map((r) => [
            (r.subLot ? `${r.subLot.lotAddress}:` : '') + (r.crop?.name || ''),
            (m.testResults[r.key] || {}).pH || ''
        ]));
    });
}

test.describe('작물·필지·하위 지번을 지워도 검정결과는 제 행에 남는다 (SLS-1-314)', () => {
    test('그룹 수정: 나뉜 지번의 첫 작물을 지워도 하위 지번 결과가 남는다', async ({ page }) => {
        const logs = [['a', '고추', '5'], ['b', '배추', '5-1'], ['c', '무', '5-2']].map(([id, crop, rn], i) =>
            rec(id, rn, [crop], { groupId: 'G-314', cropIndex: i + 1, cropSplitCount: 3 }));
        logs[0].parcels[0].subLots = [{ lotAddress: '내성리 5-9', crops: [{ name: '상추', area: '30', unit: 'm2' }] }];
        await openSoil(page, logs, {
            a_0_c0: { pH: '6.1' }, b_0_c0: { pH: '6.2' }, c_0_c0: { pH: '6.3' }, a_0_s0_c0: { pH: '7.7' }
        });
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2', 무: '6.3', '내성리 5-9:상추': '7.7' });
    });

    test('단건 수정: 한 레코드의 첫 작물을 지워도 남은 작물 결과가 밀리지 않는다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추', '무'])], {
            x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' }
        });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2', 무: '6.3' });
    });

    test('단건 수정: 마지막 작물을 지운 뒤 새 작물을 더해도 지운 작물의 결과를 받지 않는다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="1"]').click();
        await page.click('#addCropAreaBtn');
        await page.locator('#crop-search-1').fill('감자');
        await page.locator('#area-input-1').fill('50');
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', 감자: '' });
    });

    test('단건 수정: 한 레코드의 첫 필지를 지워도 둘째 필지 결과가 밀리지 않는다', async ({ page }) => {
        const x = rec('x', '7', ['고추']);
        x.parcels.push({ ...x.parcels[0], id: 'z-x2', lotAddress: '내성리 6', crops: [{ name: '배추', area: '100', unit: 'm2' }] });
        await openSoil(page, [x], { x_0_c0: { pH: '6.1' }, x_1_c0: { pH: '6.2' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await expect(page.locator('.parcel-card')).toHaveCount(2);
        await page.locator('.btn-remove-parcel').first().click();
        await expect(page.locator('.parcel-card')).toHaveCount(1);
        await save(page);
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2' });
    });

    test('하위 지번 앞자리를 지워도 뒤 하위 지번 결과가 밀리지 않는다', async ({ page }) => {
        const x = rec('x', '7', ['고추']);
        x.parcels[0].subLots = [
            { lotAddress: '내성리 5-8', crops: [{ name: '상추', area: '30', unit: 'm2' }] },
            { lotAddress: '내성리 5-9', crops: [{ name: '시금치', area: '30', unit: 'm2' }] }];
        await openSoil(page, [x], { x_0_c0: { pH: '6.1' }, x_0_s0_c0: { pH: '7.1' }, x_0_s1_c0: { pH: '7.2' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', '내성리 5-9:시금치': '7.2' });
    });
});
