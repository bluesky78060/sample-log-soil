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

/** 접수 화면에서 시드 → 수정 → 저장. 확인창 문구는 page.dialogs에 모은다 */
async function openSoil(page, logs, results, answer = 'accept') {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, results }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(results));
        localStorage.setItem('heuktoram_year', String(y));
    }, { y: YEAR, logs, results });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    /** @type {any} */ (page).dialogs = [];
    page.on('dialog', (d) => { /** @type {any} */ (page).dialogs.push(d.message()); return answer === 'accept' ? d.accept() : d.dismiss(); });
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
async function heuktoramPh(page, goto = true) {
    if (goto) await page.goto('/heuktoram/');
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
        // 지운 하위 지번의 작물은 상위 필지로 되돌아가며 제 결과를 데려간다 (SLS-1-315)
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', 상추: '7.1', '내성리 5-9:시금치': '7.2' });
    });
    test('저장된 접수에는 수정 화면 표시(_resultKey·_wasString)가 남지 않는다', async ({ page }) => {
        const x = rec('x', '7', ['고추', '배추']);
        x.parcels[0].subLots = ['내성리 5-8'];
        await openSoil(page, [x], { x_0_c0: { pH: '6.1' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3141');
        await save(page);
        const raw = await page.evaluate((y) => localStorage.getItem(`soilSampleLogs_${y}`), YEAR);
        expect(raw).not.toMatch(/_resultKey|_wasString|origLogId/);
        expect(JSON.parse(raw)[0].parcels[0].subLots).toEqual(['내성리 5-8']);
        expect(page.dialogs).toEqual([]); // 자리가 그대로면 묻지 않는다
    });

    test('잃는 결과가 있으면 묻고, 취소하면 접수와 검정결과가 모두 그대로다', async ({ page }) => {
        const seed = [rec('x', '7', ['고추', '배추', '무'])];
        const results = { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' } };
        await openSoil(page, seed, results, 'dismiss');
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await page.click('#navSubmitBtn');
        await expect.poll(() => page.dialogs.length).toBe(1);
        expect(page.dialogs[0]).toContain('7 · 내성리 5 · 고추');
        // 취소 뒤에도 수정 화면에 남는다 — 저장되지 않았다
        await expect.poll(async () => page.evaluate(() => /** @type {any} */ (window).soilManager.editingLogId)).toBe('x');
        const logs = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]'), YEAR);
        expect(logs.map((l) => l.cropsDisplay)).toEqual(['고추, 배추, 무']);
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', 배추: '6.2', 무: '6.3' });
    });

    test('흙토람 창이 열려 있으면 접수 수정 뒤 새 행으로 다시 열리고, 거기서 입력해도 옮긴 결과가 유지된다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추', '무'])], { x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        expect(await heuktoramPh(hk, false)).toEqual({ 고추: '', 배추: '6.2', 무: '6.3' });

        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await save(page);

        await expect.poll(() => heuktoramPh(hk, false)).toEqual({ 배추: '6.2', 무: '6.3' });
        const cell = hk.locator('#tableBody tr').nth(1).locator('[data-field="ec"]'); // 무
        await cell.click();
        await cell.fill('0.5');
        await cell.press('Tab');
        await expect.poll(() => heuktoramPh(page)).toEqual({ 배추: '6.2', 무: '6.3' });
        const ec = await page.evaluate(() => /** @type {any} */ (window).heuktoramManager.testResults.x_0_c1?.ec);
        expect(ec).toBe('0.5');
    });

    test('다시 열기 전 옛 흙토람 화면에서 입력해도 옮긴 결과를 덮지 않는다 (비교 후 쓰기)', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추', '무'])], { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        // 다른 창 알림이 오기 전에 입력하는 경우를 만든다 — 다시 열기를 잠시 막는다
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => {};
        });

        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await save(page);

        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.reloadFromStorage = m._realReload;
        });
        expect(await hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.allRows[0].crop.name)).toBe('고추'); // 아직 옛 화면
        // 옛 화면의 첫 행(고추, 키 x_0_c0)에 입력 — 저장소의 x_0_c0은 이제 배추 결과다
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('5.0');
        await cell.press('Tab');
        await leaveTable(hk); // 저장이 막힌 입력은 셀을 떠난 뒤 다시 읽어 정리한다
        await expect(hk.locator('.toast', { hasText: '다른 창에서' }).first()).toBeVisible();
        await expect.poll(() => heuktoramPh(hk, false)).toEqual({ 배추: '6.2', 무: '6.3' });
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2', 무: '6.3' });
    });

    test('그룹 수정: 끝 작물을 지우고 새 작물을 넣어도 새 작물은 새 레코드 — 옛 결과를 받지 않는다', async ({ page }) => {
        const logs = [['a', '고추', '5'], ['b', '배추', '5-1']].map(([id, crop, rn], i) =>
            rec(id, rn, [crop], { groupId: 'G-314', cropIndex: i + 1, cropSplitCount: 2 }));
        await openSoil(page, logs, { a_0_c0: { pH: '6.1' }, b_0_c0: { pH: '6.2' } });
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="1"]').click();
        await page.click('#addCropAreaBtn');
        await page.locator('#crop-search-1').fill('감자');
        await page.locator('#area-input-1').fill('50');
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(page.dialogs.some((m) => m.includes('배추'))).toBe(true);
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', 감자: '' });
    });
    test('문자열 하위 지번: 앞의 것을 지워도 뒤 결과가 남고, 문자열로 저장되며, 작물 모달 목록에 주소가 보인다', async ({ page }) => {
        const x = rec('x', '7', ['고추']);
        x.parcels[0].subLots = ['내성리 5-8', '내성리 5-9'];
        await openSoil(page, [x], { x_0_c0: { pH: '6.1' }, x_0_s0_c0: { pH: '7.1' }, x_0_s1_c0: { pH: '7.2' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await expect(page.locator('#sublot-select-0 option').nth(1)).toHaveText(/하위 1: 내성리 5-8/);
        await page.click('#confirmCropAreaBtn');
        await page.locator('.remove-sub-lot').first().click();
        await save(page);
        const saved = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`))[0].parcels[0].subLots, YEAR);
        expect(saved).toEqual(['내성리 5-9']);
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.1', '내성리 5-9:': '7.2' });
    });
    /** 접수 창의 결과 읽기를 늦춰, 저장이 기다리는 사이 다른 일이 끼어드는 경우를 만든다 */
    async function delayReads(page, ms) {
        await page.evaluate((delay) => {
            const R = /** @type {any} */ (window).SoilResultRemap;
            const real = R.readResults;
            R.readResults = async (y) => { await new Promise((r) => setTimeout(r, delay)); return real(y); };
        }, ms);
    }
    async function leaveTable(hk) {
        await hk.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur());
    }
    async function deleteFirstCrop(page, id = 'x') {
        await page.locator(`#logTableBody tr[data-id="${id}"] .btn-edit`).first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
    }

    test('결과가 하나도 없어도, 옛 흙토람 화면의 입력은 자리를 물려받은 작물로 들어가지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => null;
        });
        await deleteFirstCrop(page);
        await save(page);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.reloadFromStorage = m._realReload;
        });
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="pH"]'); // 옛 화면의 고추 = 키 x_0_c0
        await cell.click();
        await cell.fill('5.0');
        await cell.press('Tab');
        await leaveTable(hk); // 저장이 막힌 입력은 셀을 떠난 뒤 다시 읽어 정리한다
        await expect(hk.locator('.toast', { hasText: '다른 창에서' }).first()).toBeVisible();
        expect(await heuktoramPh(page)).toEqual({ 배추: '' });
    });

    test('결과를 옮긴 뒤 접수 저장이 용량 초과로 실패하면 접수와 결과를 함께 되돌린다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        await deleteFirstCrop(page);
        await page.evaluate((y) => {
            const w = /** @type {any} */ (window);
            localStorage.setItem('soilAutoSaveEnabled', 'true');
            w.__fileWrites = [];
            w.soilManager.autoSaveFileHandle = {};
            w.soilManager.autoSaveToFile = async () => { w.__fileWrites.push(w.soilManager.sampleLogs.map((l) => l.cropsDisplay)); };
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (k === `soilSampleLogs_${y}`) throw new DOMException('full', 'QuotaExceededError');
                return real.call(this, k, v);
            };
        }, YEAR);
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '검정결과도 되돌렸습니다' }).first()).toBeVisible();
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs[0].cropsDisplay)).toBe('고추, 배추');
        // 되돌린 수정을 자동저장 파일에 쓰지 않는다 — 되돌림 쓰기와 경합해 수정본이 파일에 남을 수 있다
        expect(await page.evaluate(() => /** @type {any} */ (window).__fileWrites)).toEqual([]);
        await page.evaluate(() => { delete (/** @type {any} */ (Storage.prototype)).setItem; }).catch(() => {});
        await page.reload();
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('저장이 기다리는 사이 연도를 바꾸면 저장하지 않는다 (결과도 그대로)', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        await deleteFirstCrop(page);
        await delayReads(page, 800);
        await page.click('#navSubmitBtn');
        await page.evaluate((y) => /** @type {any} */ (window).soilManager.syncYearSelects(String(y - 1)), YEAR);
        await expect(page.locator('.toast', { hasText: '연도나 수정 대상이 바뀌어' }).first()).toBeVisible();
        const stored = await page.evaluate((y) => ({
            now: JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.cropsDisplay),
            prev: localStorage.getItem(`soilSampleLogs_${y - 1}`)
        }), YEAR);
        expect(stored).toEqual({ now: ['고추, 배추'], prev: null });
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('저장이 기다리는 사이 폼을 고쳐도 저장본은 저장을 누른 때의 것이다', async ({ page }) => {
        const x = rec('x', '7', ['고추']);
        x.parcels[0].subLots = [{ lotAddress: '내성리 5-8', crops: [{ name: '상추', area: '30', unit: 'm2' }, { name: '시금치', area: '30', unit: 'm2' }] }];
        await openSoil(page, [x], { x_0_s0_c1: { pH: '7.2' } });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('.remove-sublot-crop').first().click(); // 상추 삭제 → 시금치가 앞자리로
        await delayReads(page, 800);
        await page.click('#navSubmitBtn');
        await page.evaluate(() => { /** @type {any} */ (window).soilManager.parcels[0].subLots[0].crops.push({ name: '감자', area: '9' }); });
        await expect.poll(async () => page.evaluate(() => !(/** @type {any} */ (window).soilManager.editingLogId)), { timeout: 15000 }).toBe(true);
        const saved = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`))[0].parcels[0].subLots[0].crops.map((c) => c.name), YEAR);
        expect(saved).toEqual(['시금치']);
        expect(await heuktoramPh(page)).toEqual({ 고추: '', '내성리 5-8:시금치': '7.2' });
    });

    test('흙토람 셀에 입력하는 중 다른 창이 접수를 바꾸면, 셀을 떠난 뒤 저장하고 다시 연다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const cell = hk.locator('#tableBody tr').nth(1).locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('6.5'); // 아직 셀 안
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3149'); // 자리는 그대로
        await save(page);
        await hk.waitForTimeout(500);
        await expect(cell).toHaveText('6.5'); // 다시 그리지 않았다
        await cell.press('Tab');
        await expect.poll(async () => hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.sampleLogs[0].phoneNumber)).toBe('010-0000-3149');
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.5', 배추: '6.5' }); // 같은 레코드 행은 함께 복사된다 (기존 동작)
    });

    test('옛 접수와 새 행 배치 표지를 함께 읽은 화면에서 입력해도 자리를 물려받은 작물에 쓰지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate((y) => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m._oldRaw = localStorage.getItem(`soilSampleLogs_${y}`);
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => null;
        }, YEAR);
        await deleteFirstCrop(page);
        await save(page);
        // 토양 창이 결과(표지)는 옮기고 접수는 아직 안 쓴 때 읽은 것처럼 만든다
        await hk.evaluate(async (y) => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const real = Storage.prototype.getItem;
            Storage.prototype.getItem = function (k) { return k === `soilSampleLogs_${y}` ? m._oldRaw : real.call(this, k); };
            try { await m._realReload.call(m, { force: true }); } finally { Storage.prototype.getItem = real; }
            m.reloadFromStorage = m._realReload;
        }, YEAR);
        expect(await hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.allRows[0].crop.name)).toBe('고추');
        // 옛 고추 행(키 x_0_c0 = 이제 배추)에 입력 — 표지가 그대로라 표지로 옮겨 얹을 수도 없다
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.testResults.x_0_c0 = { ...m.testResults.x_0_c0, ec: '0.5' };
            m.saveTestResults();
        });
        await expect(hk.locator('.toast', { hasText: '다른 창에서' }).first()).toBeVisible();
        await hk.waitForTimeout(1000); // 다시 얹는 저장이 있었다면 끝났다
        const stored = await hk.evaluate(async (y) => (await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)).x_0_c0, YEAR);
        expect(stored).toEqual({ pH: '6.2' });
    });

    test('가져오기 미리보기를 만든 뒤 다른 창이 행을 다시 짜면, 그 미리보기로 저장하지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.resultImporter._state.preview = {
                generation: m._generation, unmatched: [], stats: { unmatchedRows: 0 },
                matched: [{ rowKey: 'x_0_c0', field: 'pH', newValue: '5.0', willApply: true }] // 고추 행
            };
        });
        await deleteFirstCrop(page);
        await save(page);
        await expect.poll(() => heuktoramPh(hk, false)).toEqual({ 배추: '6.2' });
        await hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.resultImporter._commit());
        await expect(hk.locator('.toast', { hasText: '미리보기를 새로 만들었습니다' }).first()).toBeVisible();
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2' });
    });

    test('흙토람이 결과를 읽기 시작한 뒤 셀에 들어가면, 읽기가 끝나도 다시 그리지 않고 셀을 떠난 뒤 연다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(() => {
            const db = /** @type {any} */ (window).AnalysisDB;
            const real = db.getMap;
            db.getMap = async (...a) => { await new Promise((r) => setTimeout(r, 1500)); return real.apply(db, a); };
        });
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3149');
        await save(page);
        await expect.poll(() => hk.evaluate(() => !!(/** @type {any} */ (window).heuktoramManager._reloading))).toBe(true);
        const cell = hk.locator('#tableBody tr').nth(1).locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('6.5');
        await hk.waitForTimeout(2000); // 읽기가 끝났다
        await expect(cell).toHaveText('6.5');
        expect(await hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.sampleLogs[0].phoneNumber)).toBe('010-0000-3140');
        await cell.press('Tab');
        await expect.poll(async () => hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.sampleLogs[0].phoneNumber), { timeout: 10000 }).toBe('010-0000-3149');
        expect(await heuktoramPh(page)).toEqual({ 고추: '6.5', 배추: '6.5' });
    });

    test('흙토람이 읽을 때 IndexedDB 가 잠깐 실패해도 다음 입력은 IndexedDB 에 저장된다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(async () => {
            const w = /** @type {any} */ (window);
            const db = w.AnalysisDB;
            const real = db.getMap;
            db.getMap = async () => { db.getMap = real; throw new Error('일시 실패'); };
            await w.heuktoramManager.reloadFromStorage({ force: true });
        });
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('6.0');
        await cell.press('Tab');
        await expect.poll(() => hk.evaluate(async (y) => {
            const map = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return map?.x_0_c0?.pH || '';
        }, YEAR)).toBe('6.0');
    });

    test('결과를 옮긴 뒤 접수를 쓰기 전에 흙토람이 다시 읽어도, 옛 행 입력이 자리를 물려받은 작물에 붙지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        // 결과 이동(IDB)과 접수 쓰기 사이를 3초로 벌린다
        await page.evaluate(() => {
            const R = /** @type {any} */ (window).SoilResultRemap;
            const real = R.commit;
            R.commit = async (...a) => { const r = await real(...a); R.commit = real; await new Promise((res) => setTimeout(res, 3000)); return r; };
        });
        await deleteFirstCrop(page);
        await page.click('#navSubmitBtn');
        // 결과 저장 알림으로 다시 읽기가 시작된다 — 접수가 아직 옛것인 틈
        await expect.poll(() => hk.evaluate(() => !!(/** @type {any} */ (window).heuktoramManager._reloading))).toBe(true);
        await hk.waitForTimeout(300);
        expect(await hk.evaluate(() => /** @type {any} */ (window).heuktoramManager.allRows[0].crop.name)).toBe('고추');
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="ec"]'); // 옛 고추 = 키 x_0_c0 = 이제 배추
        await cell.click();
        await cell.fill('0.5');
        await cell.press('Tab');
        await expect.poll(async () => page.evaluate(() => !(/** @type {any} */ (window).soilManager.editingLogId)), { timeout: 15000 }).toBe(true);
        await hk.waitForTimeout(500);
        const stored = await page.evaluate(async (y) => (await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)).x_0_c0, YEAR);
        expect(stored?.ec || '').toBe('');
        expect(stored?.pH).toBe('6.2');
    });

    test('IndexedDB 를 계속 못 읽고 LS 사본이 오래됐어도, 묶음 빈칸 자동 채우기가 저장·충돌을 되풀이하지 않는다', async ({ page, context }) => {
        const a = rec('a', '7', ['고추'], { sampleBundleId: 'B-1' });
        const b = rec('b', '8', ['배추'], { sampleBundleId: 'B-1' });
        await openSoil(page, [a, b], { a_0_c0: { pH: '6.1' }, b_0_c0: { pH: '6.1' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const commits = await hk.evaluate(async (y) => {
            const w = /** @type {any} */ (window);
            if (!(await w.AnalysisDB.getMap('soil', y)).b_0_c0) throw new Error('IDB 에 b 가 없다 — 전제가 틀렸다');
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ a_0_c0: { pH: '6.1' } })); // 오래된 사본
            w.AnalysisDB.getMap = async () => { throw new Error('계속 실패'); };
            let n = 0;
            const real = w.SoilResultRemap.commit;
            w.SoilResultRemap.commit = async (...x) => { n++; return real(...x); };
            await w.heuktoramManager.reloadFromStorage({ force: true });
            await new Promise((r) => setTimeout(r, 1500));
            return n;
        }, YEAR);
        expect(commits).toBe(0);
    });

    test('이동 표시를 걸 수 없으면(용량 초과) 결과를 옮기지 않고 저장하지 않는다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        await deleteFirstCrop(page);
        await page.evaluate((y) => {
            const real = Storage.prototype.setItem;
            Storage.prototype.setItem = function (k, v) {
                if (k === `soilResultMove_${y}`) throw new DOMException('full', 'QuotaExceededError');
                return real.call(this, k, v);
            };
        }, YEAR);
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '검정결과를 옮기지 못해' }).first()).toBeVisible();
        const stored = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.cropsDisplay), YEAR);
        expect(stored).toEqual(['고추, 배추']);
        await page.evaluate(() => { delete (/** @type {any} */ (Storage.prototype)).setItem; }).catch(() => {});
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('이동 표시가 끝내 안 풀린 채로 연 흙토람 화면은 입력을 저장하지 않는다', async ({ page, context }) => {
        test.setTimeout(60000);
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(async () => {
            const w = /** @type {any} */ (window);
            w.SoilResultRemap.moveInProgress = () => true; // 토양 창이 옮기는 중에 멈춘 것처럼
            await w.heuktoramManager.reloadFromStorage({ force: true });
        });
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('5.0');
        await cell.press('Tab');
        await expect(hk.locator('.toast', { hasText: '접수 저장이 끝나지 않아' }).first()).toBeVisible();
        const stored = await hk.evaluate(async (y) => (await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)).x_0_c0, YEAR);
        expect(stored?.pH || '').toBe('');
    });

    test('IndexedDB 를 못 읽고 LS 사본으로 연 화면은 묶음 빈칸을 채우지 않는다 — 다른 행 저장에 섞이지 않는다', async ({ page, context }) => {
        const a = rec('a', '7', ['고추'], { sampleBundleId: 'B-1' });
        const b = rec('b', '8', ['배추'], { sampleBundleId: 'B-1' });
        const c = rec('c', '9', ['무']);
        await openSoil(page, [a, b, c], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(async (y) => {
            const w = /** @type {any} */ (window);
            await w.AnalysisDB.applyPatch('soil', y, { a_0_c0: undefined }, { deletes: [], puts: { a_0_c0: { pH: '7.0' } } });
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ a_0_c0: { pH: '6.5' } })); // 오래된 사본
            w.__realGetMap = w.AnalysisDB.getMap;
            w.AnalysisDB.getMap = async () => { throw new Error('계속 실패'); };
            await w.heuktoramManager.reloadFromStorage({ force: true });
        }, YEAR);
        const cell = hk.locator('#tableBody tr').nth(2).locator('[data-field="ec"]'); // c
        await cell.click();
        await cell.fill('0.5');
        await cell.press('Tab');
        const read = (y) => /** @type {any} */ (window).__realGetMap('soil', y)
            .then((m) => Object.fromEntries(Object.entries(m).map(([k, f]) => [k, f.pH || f.ec || ''])));
        await expect.poll(() => hk.evaluate(read, YEAR)).toMatchObject({ c_0_c0: '0.5' });
        expect((await hk.evaluate(read, YEAR)).b_0_c0).toBeUndefined();
    });

    test('흙토람 셀에 입력하는 중 다른 창이 앞 작물을 지우면, 그 입력은 사라지지 않고 같은 작물의 새 행에 저장된다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추', '무'])], { x_0_c1: { pH: '6.2' }, x_0_c2: { pH: '6.3' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const cell = hk.locator('#tableBody tr').nth(2).locator('[data-field="ec"]'); // 무 = 옛 키 x_0_c2
        await cell.click();
        await cell.fill('0.5'); // 아직 셀 안
        await deleteFirstCrop(page);
        await save(page);
        await hk.waitForTimeout(500);
        await expect(cell).toHaveText('0.5');
        await cell.press('Tab');
        // 같은 필지 작물에 함께 복사된 값(기존 동작)도 각자 새 자리로 간다. 지운 고추 행의 복사본만 버린다
        await expect.poll(() => hk.evaluate(async (y) => {
            const m = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return [m.x_0_c0?.ec, m.x_0_c1?.ec, m.x_0_c2];
        }, YEAR)).toEqual(['0.5', '0.5', undefined]);
        const stored = await hk.evaluate(async (y) => /** @type {any} */ (window).AnalysisDB.getMap('soil', y), YEAR);
        expect([stored.x_0_c0.pH, stored.x_0_c1.pH]).toEqual(['6.2', '6.3']); // 배추·무 결과는 그대로
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2', 무: '6.3' });
    });

    test('다른 창이 지운 작물에 입력하던 값은 다른 작물에 붙지 않고, 저장하지 않았다고 알린다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => null;
        });
        await deleteFirstCrop(page);
        await save(page);
        // 옛 화면의 고추(키 x_0_c0)에만 입력 — 형제 복사 없이
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.reloadFromStorage = m._realReload;
            m.testResults.x_0_c0 = { ec: '0.5' };
            m.saveTestResults();
        });
        await expect(hk.locator('.toast', { hasText: '저장하지 않았습니다' }).first()).toBeVisible();
        const stored = await hk.evaluate(async (y) => /** @type {any} */ (window).AnalysisDB.getMap('soil', y), YEAR);
        expect(stored.x_0_c0?.ec).toBeUndefined(); // 배추
        expect(stored.x_0_c0?.pH).toBe('6.2');
    });

    test('다른 흙토람 창이 같은 칸을 먼저 고쳤으면, 다시 얹지 않고 알린다 (나중 입력이 덮지 않는다)', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추'])], { x_0_c0: { pH: '6.1' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(async (y) => {
            const w = /** @type {any} */ (window);
            const m = w.heuktoramManager;
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => null;
            await w.AnalysisDB.applyPatch('soil', y, { x_0_c0: { pH: '6.1' } }, { deletes: [], puts: { x_0_c0: { pH: '6.9' } } }); // 다른 창
            m.reloadFromStorage = m._realReload;
            m.testResults.x_0_c0 = { pH: '5.0' };
            m.saveTestResults();
        }, YEAR);
        await expect(hk.locator('.toast', { hasText: '저장하지 않았습니다' }).first()).toBeVisible();
        await hk.waitForTimeout(500);
        expect(await hk.evaluate(async (y) => (await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)).x_0_c0.pH, YEAR)).toBe('6.9');
    });

    test('저장이 막혀 다시 읽을 때도 다음 셀에 입력하던 값은 지우지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추']), rec('y', '8', ['무', '파'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const ph = hk.locator('#tableBody tr').first().locator('[data-field="pH"]'); // x
        await ph.click();
        await ph.fill('6.4');
        await deleteFirstCrop(page, 'y'); // 무관한 접수의 배치가 바뀐다
        await save(page);
        await hk.waitForTimeout(500);
        await ph.press('Tab'); // pH 저장 → 표지가 달라 막힘
        const next = hk.locator('#tableBody tr').first().locator('[data-field="ec"]');
        await next.click();
        await next.fill('0.7'); // 아직 셀 안
        await hk.waitForTimeout(1500);
        await expect(next).toHaveText('0.7');
        await leaveTable(hk);
        await expect.poll(() => hk.evaluate(async (y) => {
            const m = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return [m.x_0_c0?.pH, m.x_0_c0?.ec];
        }, YEAR)).toEqual(['6.4', '0.7']);
    });

    test('입력하는 사이 다른 창이 묶음을 풀면, 풀린 접수에는 복사하지 않는다', async ({ page, context }) => {
        const a = rec('a', '7', ['고추'], { sampleBundleId: 'B-1' });
        const b = rec('b', '8', ['배추'], { sampleBundleId: 'B-1' });
        await openSoil(page, [a, b], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const cell = hk.locator('#tableBody tr').first().locator('[data-field="pH"]'); // a
        await cell.click();
        await cell.fill('6.5');
        await page.evaluate((y) => { // 다른 창의 묶음 해제 — 행 자리·주소·작물은 그대로
            const logs = JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`));
            logs.forEach((l) => { l.sampleBundleId = ''; });
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        }, YEAR);
        await hk.waitForTimeout(300);
        await cell.press('Tab');
        await leaveTable(hk);
        await expect.poll(() => hk.evaluate(async (y) => {
            const m = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return [m.a_0_c0?.pH, m.b_0_c0?.pH];
        }, YEAR)).toEqual(['6.5', undefined]);
        await hk.waitForTimeout(500);
        expect(await hk.evaluate(async (y) => (await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)).b_0_c0, YEAR)).toBeUndefined();
    });

    test('한 번에 저장한 형제 두 행의 직접 입력은, 서로의 복사본과 섞여 있어도 다시 얹을 때 둘 다 남는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추']), rec('y', '8', ['무', '파'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m._realReload = m.reloadFromStorage;
            m.reloadFromStorage = () => null;
        });
        await deleteFirstCrop(page, 'y'); // 무관한 접수의 배치가 바뀌어 다음 저장이 막힌다
        await save(page);
        await hk.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.reloadFromStorage = m._realReload;
            // 붙여넣기처럼 한 저장에 두 행 — 고추 pH, 배추 EC (각각 서로에게 복사된다)
            m.testResults.x_0_c0 = { ...(m.testResults.x_0_c0 || {}), pH: '6.4' };
            m.writeToSiblings('x_0_c0', 'pH', '6.4');
            m.testResults.x_0_c1 = { ...(m.testResults.x_0_c1 || {}), ec: '0.7' };
            m.writeToSiblings('x_0_c1', 'ec', '0.7');
            m.saveTestResults();
        });
        await expect.poll(() => hk.evaluate(async (y) => {
            const m = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return [m.x_0_c0, m.x_0_c1];
        }, YEAR)).toEqual([{ pH: '6.4', ec: '0.7' }, { pH: '6.4', ec: '0.7' }]);
    });

    test('다시 읽기가 예외로 끝나도 셀을 떠나길 기다리던 다시 얹기는 풀린다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추'])], {});
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const released = await hk.evaluate(async () => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const real = m._readSnapshot;
            m._readSnapshot = async () => { m._readSnapshot = real; throw new Error('읽기 실패'); };
            const done = m._reloadWhenIdle().then(() => true);
            return Promise.race([done, new Promise((r) => setTimeout(() => r(false), 1000))]);
        });
        expect(released).toBe(true);
    });

    test('IndexedDB 없이 LS 로 저장하는 흙토람 창 둘이 같은 때 저장해도, 앞 창의 입력을 덮지 않는다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['고추']), rec('y', '8', ['배추'])], {});
        const noIdb = () => Object.defineProperty(window, 'indexedDB', { get: () => undefined, configurable: true });
        const [a, b] = [await context.newPage(), await context.newPage()];
        for (const hk of [a, b]) {
            await hk.addInitScript(noIdb);
            await hk.goto('/heuktoram/');
            await heuktoramPh(hk, false);
            expect(await hk.evaluate(() => !!(/** @type {any} */ (window).AnalysisDB?.isReady?.()))).toBe(false);
        }
        // B 는 결과를 읽은 뒤 쓰기 전까지 0.6초 멈춘다 — 다른 프로세스 창의 쓰기가 아직 안 닿은 사본을 읽은 때와 같다
        await b.evaluate((y) => {
            const w = /** @type {any} */ (window);
            const real = Storage.prototype.getItem;
            Storage.prototype.getItem = function (k) {
                const v = real.call(this, k);
                if (k === `soilTestResults_${y}` && w.__stall) {
                    w.__stall = false;
                    const until = Date.now() + 600;
                    while (Date.now() < until) { /* 멈춤 */ }
                }
                return v;
            };
            setTimeout(() => {
                const m = w.heuktoramManager;
                m.testResults.x_0_c0 = { ...(m.testResults.x_0_c0 || {}), ec: '0.7' };
                m.testResults.y_0_c0 = { ...(m.testResults.y_0_c0 || {}), ec: '0.8' };
                w.__stall = true;
                m.saveTestResults();
            }, 50);
        }, YEAR);
        await a.waitForTimeout(250);
        await a.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            m.testResults.x_0_c0 = { ...(m.testResults.x_0_c0 || {}), pH: '6.4' };
            m.saveTestResults();
        });
        await expect.poll(() => page.evaluate((y) => {
            const r = JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}');
            return [r.x_0_c0, r.y_0_c0];
        }, YEAR), { timeout: 8000 }).toEqual([{ ec: '0.7', pH: '6.4' }, { ec: '0.8' }]); // 같은 행 다른 칸 · 다른 행
    });

    test('저장이 기다리는 사이 수정을 취소하고 같은 접수를 다시 열면, 취소한 수정은 저장되지 않고 새 수정 화면도 닫히지 않는다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        await deleteFirstCrop(page);
        await delayReads(page, 800);
        await page.click('#navSubmitBtn');
        await page.evaluate(() => /** @type {any} */ (window).soilManager.cancelEditMode());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.waitForTimeout(1500);
        const state = await page.evaluate((y) => ({
            crops: JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.cropsDisplay),
            editing: /** @type {any} */ (window).soilManager.editingLogId || /** @type {any} */ (window).soilManager.editingGroupId || null
        }), YEAR);
        expect(state.crops).toEqual(['고추, 배추']);
        expect(state.editing).not.toBeNull();
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('그룹 수정도: 저장이 기다리는 사이 취소하고 다시 열면 취소한 수정은 저장되지 않는다', async ({ page }) => {
        const logs = [['a', '고추', '5'], ['b', '배추', '5-1']].map(([id, crop, rn], i) =>
            rec(id, rn, [crop], { groupId: 'G-314', cropIndex: i + 1, cropSplitCount: 2 }));
        await openSoil(page, logs, { b_0_c0: { pH: '6.2' } });
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await delayReads(page, 800);
        await page.click('#navSubmitBtn');
        await page.evaluate(() => /** @type {any} */ (window).soilManager.cancelEditMode());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.waitForTimeout(1500);
        const state = await page.evaluate((y) => ({
            ids: JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.id).sort(),
            group: /** @type {any} */ (window).soilManager.editingGroupId
        }), YEAR);
        expect(state).toEqual({ ids: ['a', 'b'], group: 'G-314' });
    });

    test('IndexedDB 와 LS 사본의 값이 어긋난 행은 옮기기 전에 묻고, 취소하면 둘 다 그대로다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } }, 'dismiss');
        // IDB 저장만 실패했던 예전 저장처럼 LS 에만 새 값이 있다
        await page.evaluate(async (y) => {
            const w = /** @type {any} */ (window);
            await w.AnalysisDB.init();
            if ((await w.AnalysisDB.getMap('soil', y)).x_0_c1?.pH !== '6.2') throw new Error('IDB 에 옮겨지지 않았다 — 전제가 틀렸다');
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ x_0_c1: { pH: '7.0' } }));
        }, YEAR);
        await deleteFirstCrop(page);
        await page.click('#navSubmitBtn');
        await expect.poll(() => /** @type {any} */ (page).dialogs.length).toBe(1);
        expect(/** @type {any} */ (page).dialogs[0]).toContain('어느 쪽이 최신인지');
        await page.waitForTimeout(500);
        const state = await page.evaluate(async (y) => ({
            crops: JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.cropsDisplay),
            ls: JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}'),
            idb: await /** @type {any} */ (window).AnalysisDB.getMap('soil', y)
        }), YEAR);
        expect(state).toEqual({ crops: ['고추, 배추'], ls: { x_0_c1: { pH: '7.0' } }, idb: { x_0_c1: { pH: '6.2' } } });
    });

    test('어긋난 행을 묻는 창에서 저장을 고르면 흙토람에 보이던 IndexedDB 값으로 옮기고 두 저장소가 같아진다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        await page.evaluate(async (y) => {
            await /** @type {any} */ (window).AnalysisDB.init();
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ x_0_c1: { pH: '7.0' } }));
        }, YEAR);
        await deleteFirstCrop(page);
        await save(page);
        expect(/** @type {any} */ (page).dialogs.length).toBe(1);
        const state = await page.evaluate(async (y) => {
            const strip = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== '__layout__'));
            return {
                ls: strip(JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}')),
                idb: strip(await /** @type {any} */ (window).AnalysisDB.getMap('soil', y))
            };
        }, YEAR);
        expect(state).toEqual({ ls: { x_0_c0: { pH: '6.2' } }, idb: { x_0_c0: { pH: '6.2' } } });
    });

    /** 결과 읽기를 하나씩 손으로 푼다 — 몇 번 읽었는지가 곧 저장이 몇 번 돌았는지다 */
    async function gateReads(page) {
        await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            const R = w.SoilResultRemap;
            const real = R.readResults;
            w.__gates = [];
            R.readResults = async (y) => { await new Promise((r) => w.__gates.push(r)); return real(y); };
            const m = w.soilManager;
            const toast = m.showToast.bind(m);
            w.__toasts = [];
            m.showToast = (msg, ...x) => { w.__toasts.push(msg); return toast(msg, ...x); };
        });
        return {
            count: () => page.evaluate(() => /** @type {any} */ (window).__gates.length),
            release: (n) => page.evaluate((n) => /** @type {any} */ (window).__gates[n](), n),
            toasts: () => page.evaluate(() => /** @type {any} */ (window).__toasts)
        };
    }
    const savedLogs = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')
        .map((l) => [l.cropsDisplay, l.phoneNumber]), YEAR);

    test('취소한 앞 저장이 끝나기 전에 다시 연 수정을 저장하면, 시작하지 않고 잠시 뒤 다시 저장하라고 알린다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const g = await gateReads(page);
        await deleteFirstCrop(page);
        await page.click('#navSubmitBtn');
        await expect.poll(g.count).toBe(1);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.cancelEditMode());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3142');
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(300);
        expect(await g.count()).toBe(1); // 새 저장은 시작하지 않았다
        expect((await g.toasts()).some((t) => t.includes('이전 저장이 아직 끝나지 않았습니다'))).toBe(true);
        await g.release(0); // 취소한 앞 저장 — 세대가 달라 중단된다
        await page.waitForTimeout(300);
        expect(await savedLogs(page)).toEqual([['고추, 배추', '010-0000-3140']]);
        await page.click('#navSubmitBtn'); // 이제 다시 저장한다
        await expect.poll(g.count).toBe(2);
        await g.release(1);
        await save(page);
        expect(await savedLogs(page)).toEqual([['고추, 배추', '010-0000-3142']]);
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('같은 수정 화면에서 저장 중 한 번 더 눌러도 저장은 한 번만 돈다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const g = await gateReads(page);
        await deleteFirstCrop(page);
        await page.click('#navSubmitBtn');
        await expect.poll(g.count).toBe(1);
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(300);
        expect(await g.count()).toBe(1);
        await g.release(0);
        await save(page);
        expect(await g.count()).toBe(1);
        expect((await g.toasts()).filter((t) => t.includes('이전 저장이'))).toEqual([]); // 같은 화면의 거듭 누름은 조용히 넘긴다
        expect(await heuktoramPh(page)).toEqual({ 배추: '6.2' });
    });

    test('저장 중 상단 「초기화」를 누르면 그 수정은 저장되지 않는다', async ({ page }) => {
        await openSoil(page, [rec('x', '7', ['고추', '배추'])], { x_0_c1: { pH: '6.2' } });
        const g = await gateReads(page);
        await deleteFirstCrop(page);
        await page.click('#navSubmitBtn');
        await expect.poll(g.count).toBe(1);
        await page.click('#navResetBtn');
        await g.release(0);
        await page.waitForTimeout(500);
        expect(await savedLogs(page)).toEqual([['고추, 배추', '010-0000-3140']]);
        expect(await heuktoramPh(page)).toEqual({ 고추: '', 배추: '6.2' });
    });

    test('작물 이름을 고친 자리(같은 결과 행)는 같은 작물로 본다 — 저장된 값처럼, 입력하던 빈 칸 값도 고친 작물 행으로 간다', async ({ page, context }) => {
        await openSoil(page, [rec('x', '7', ['무', '고추'])], { x_0_c0: { ec: '0.4' }, x_0_c1: { ec: '0.4' } });
        const hk = await context.newPage();
        await hk.goto('/heuktoram/');
        await heuktoramPh(hk, false);
        const cell = hk.locator('#tableBody tr').nth(1).locator('[data-field="pH"]'); // 고추 = 옛 키 x_0_c1, pH 는 빈 칸
        await cell.click();
        await cell.fill('6.6'); // 아직 셀 안
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.locator('.btn-add-crop-compact').first().click();
        await page.locator('.btn-remove-row[data-index="0"]').click(); // 무 삭제 → 고추가 앞자리로(행 배치 표지가 생긴다)
        await page.locator('#crop-search-0').fill('감자'); // 같은 자리에서 이름만 고친다 — 결과 행 키를 잇는다
        await page.click('#confirmCropAreaBtn');
        await save(page);
        await hk.waitForTimeout(500);
        await cell.press('Tab');
        await expect.poll(() => hk.evaluate(async (y) => {
            const m = await /** @type {any} */ (window).AnalysisDB.getMap('soil', y);
            return [m.x_0_c0, m.x_0_c1];
        }, YEAR)).toEqual([{ ec: '0.4', pH: '6.6' }, undefined]);
        const crops = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`))[0].cropsDisplay, YEAR);
        expect(crops).toBe('감자');
    });

    function groupOf(ids) {
        return ids.map(([id, crop, rn], i) => rec(id, rn, [crop], { groupId: 'G-314', cropIndex: i + 1, cropSplitCount: ids.length }));
    }
    const idsOf = (page, y) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.id).sort(), y);

    test('그룹 수정 중 연도를 바꾸면 수정을 취소한다 — 이전 연도의 그룹을 새 연도에 저장하지 않는다', async ({ page }) => {
        await openSoil(page, groupOf([['a', '고추', '5'], ['b', '배추', '5-1']]), {});
        await page.evaluate((y) => localStorage.setItem(`soilSampleLogs_${y - 1}`, JSON.stringify([])), YEAR);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId)).toBe('G-314');
        await page.evaluate(async (y) => {
            const sel = /** @type {HTMLSelectElement} */ (document.getElementById('yearSelect'));
            if (![...sel.options].some((o) => o.value === String(y - 1))) sel.add(new Option(String(y - 1), String(y - 1)));
            sel.value = String(y - 1);
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            await new Promise((r) => setTimeout(r, 500));
        }, YEAR);
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId)).toBeNull();
        await page.click('.nav-btn[data-view="form"]');
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(500);
        expect(await idsOf(page, YEAR - 1)).toEqual([]);
        expect(await idsOf(page, YEAR)).toEqual(['a', 'b']);
    });

    for (const [how, run] of /** @type {const} */ ([
        ['레코드 삭제', (m) => m.deleteSample('b')],
        ['그룹 삭제', (m) => m.deleteGroup('G-314')],
    ])) {
        test(`그룹 수정 중 ${how}로 구성원이 지워지면 수정을 취소한다 — 저장해도 되살아나지 않는다`, async ({ page }) => {
            await openSoil(page, groupOf([['a', '고추', '5'], ['b', '배추', '5-1']]), {});
            await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
            await page.click('.nav-btn[data-view="list"]');
            await page.evaluate(`(${run.toString()})(window.soilManager)`);
            await page.waitForTimeout(300);
            expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId)).toBeNull();
            const left = await idsOf(page, YEAR);
            await page.click('.nav-btn[data-view="form"]');
            await page.click('#navSubmitBtn');
            await page.waitForTimeout(500);
            expect(await idsOf(page, YEAR)).toEqual(left);
        });
    }

    test('그룹 수정 저장이 결과를 읽는 사이 구성원이 다른 경로(동기화 등)로 사라지면 저장하지 않는다', async ({ page }) => {
        await openSoil(page, groupOf([['a', '고추', '5'], ['b', '배추', '5-1']]), {});
        const g = await gateReads(page);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3143');
        await page.click('#navSubmitBtn');
        await expect.poll(g.count).toBe(1);
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).soilManager;
            m.sampleLogs = m.sampleLogs.filter((l) => l.id !== 'b');
        });
        await g.release(0);
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.map((l) => l.id).sort())).toEqual(['a']);
        expect(await savedLogs(page)).toEqual([['고추', '010-0000-3140'], ['배추', '010-0000-3140']]);
    });

    test('그룹 수정 중 JSON 가져오기로 대장이 바뀌면 수정을 취소한다 — 옛 폼 값이 가져온 기록을 덮지 않는다', async ({ page }) => {
        const group = groupOf([['a', '고추', '5'], ['b', '배추', '5-1']]);
        await openSoil(page, group, {}, 'dismiss'); // 가져오기 확인창에서 「대체」
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.locator('#phoneNumber').fill('010-0000-3144');
        const imported = group.map((l) => ({ ...l, phoneNumber: '010-0000-3145' }));
        await page.setInputFiles('#loadJsonInput', { name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(imported)) });
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.map((l) => l.phoneNumber))).toEqual(['010-0000-3145', '010-0000-3145']);
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId)).toBeNull();
        await page.click('.nav-btn[data-view="form"]');
        await page.click('#navSubmitBtn');
        await page.waitForTimeout(500);
        expect((await savedLogs(page)).map(([, p]) => p)).toEqual(['010-0000-3145', '010-0000-3145']);
    });
});
