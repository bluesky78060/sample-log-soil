// @ts-check
// SLS-1-315: 설정 「하위필지 접수」 + 옛 하위필지 결함 화면 경로 (sample-log-electron SAMPL-1-203 이식)
//
// 진짜 화면 경로를 탄다: 설정 체크박스·작물 창·등록 버튼·목록 완료/삭제 버튼·등록결과 창·엑셀 내보내기.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const EXPECTED_VERSION = require('../../package.json').version;
const YEAR = new Date().getFullYear();

/** @param {import('@playwright/test').Page} page @param {{logs?: Array<Object>, sublots?: boolean}} [opt] */
async function openSoil(page, opt = {}) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs, sublots }) => {
        localStorage.clear();
        if (logs) localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
        if (sublots) localStorage.setItem('app_soil_sublots', 'on');
    }, { y: YEAR, logs: opt.logs || null, sublots: !!opt.sublots });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager) && !!(/** @type {any} */ (window).SubLotSetting),
        { timeout: 15000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).APP_VERSION),
        'docs/의 APP_VERSION이 package.json과 다르다 — `npm run build`를 잊었다').toBe(EXPECTED_VERSION);
}

/** 상위 작물 2개(㎡·평) + 하위1 작물 2개 + 하위2 평 작물 1개 */
function sublotRec() {
    const now = new Date().toISOString();
    return {
        id: 'SL-1', receptionNumber: '5', date: `${YEAR}-03-01`, name: '하위필지시험', phoneNumber: '010-0000-2030',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-315', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: 'z-sl', lotAddress: '내성리 100', isMountain: true,
            crops: [{ name: '고추', area: '100', unit: 'm2' }, { name: '배추', area: '50', unit: 'pyeong' }],
            subLots: [
                { lotAddress: '내성리 100-1', crops: [{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '20', unit: 'm2' }] },
                { lotAddress: '내성리 100-2', crops: [{ name: '깨', area: '10', unit: 'pyeong' }] },
            ],
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '265', cropsDisplay: '고추, 배추'
    };
}

/** 진짜 내보내기를 부르고 json_to_sheet 인자만 가로챈다 */
async function capture(page, method) {
    return page.evaluate((m) => {
        const W = /** @type {any} */ (window);
        let captured = null;
        const realJson = W.XLSX.utils.json_to_sheet;
        const realWrite = W.XLSX.writeFile;
        W.XLSX.utils.json_to_sheet = function (data) { if (!captured) captured = data; return realJson.apply(this, arguments); };
        W.XLSX.writeFile = function () { /* 파일로 쓰지 않는다 */ };
        try { W.soilManager[m](); } finally { W.XLSX.utils.json_to_sheet = realJson; W.XLSX.writeFile = realWrite; }
        return captured;
    }, method);
}

/** 접수 공통칸 + 필지 n개 (주소·작물) */
async function fillReception(page, lots, name) {
    await page.evaluate((nm) => {
        const set = (id, v) => {
            const el = /** @type {any} */ (document.getElementById(id));
            if (el) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
        };
        set('receptionMethod', '방문');
        set('name', nm);
        set('phoneNumber', '010-1234-5678');
        const purpose = /** @type {any} */ (document.getElementById('purpose'));
        if (purpose && purpose.options.length > 1) {
            purpose.selectedIndex = 1;
            purpose.dispatchEvent(new Event('change', { bubbles: true }));
        }
    }, name);
    for (let i = 0; i < lots.length; i++) {
        if (i > 0) await page.click('#addParcelBtn');
        await page.locator('.lot-address-input').nth(i).fill(lots[i]);
        await page.locator('.crop-direct-input').nth(i).fill('고추');
        await page.locator('.area-direct-input').nth(i).fill('100');
    }
}

async function addSubLot(page, parcelId, lot) {
    await page.locator(`.sub-lot-input[data-id="${parcelId}"]`).fill(lot);
    await page.locator(`.btn-add-sub-lot-icon[data-id="${parcelId}"]`).click();
}

const parcelIds = (page) => page.evaluate(() => /** @type {any} */ (window).soilManager.parcels.map((p) => p.id));
const logCount = (page) => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.length);

test.describe('설정 「하위필지 접수」 (SLS-1-315)', () => {
    test('설정 화면 체크박스가 PC 저장소에 켜고 끈다(기본 끔)', async ({ page }) => {
        await page.goto('/settings/');
        await page.evaluate(() => localStorage.removeItem('app_soil_sublots'));
        await page.reload();
        const box = page.locator('#subLotSettingToggle');
        await expect(box).not.toBeChecked();
        await box.check();
        expect(await page.evaluate(() => localStorage.getItem('app_soil_sublots'))).toBe('on');
        await page.reload();
        await expect(page.locator('#subLotSettingToggle')).toBeChecked();
        await page.locator('#subLotSettingToggle').uncheck();
        expect(await page.evaluate(() => localStorage.getItem('app_soil_sublots'))).toBeNull();
    });

    test('끄면 새 접수에 입력칸이 없고, 켜면 모든 필지 카드에 생긴다', async ({ page }) => {
        await openSoil(page);
        await expect(page.locator('.sub-lot-input')).toHaveCount(0);
        await openSoil(page, { sublots: true });
        await expect(page.locator('.sub-lot-input')).toHaveCount(1);
        await page.click('#addParcelBtn');
        await expect(page.locator('.sub-lot-input')).toHaveCount(2);
    });

    test('끈 상태에서도 기존 하위필지는 수정 화면에 보인다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).soilManager.editingLogId
            || /** @type {any} */ (window).soilManager.editingGroupId)).toBeTruthy();
        await expect(page.locator('.sub-lot-input')).toHaveCount(1);
        await expect(page.locator('.sub-lot-card')).toHaveCount(2);
    });

    test('하위필지와 「한 시료 묶음」을 같은 접수에 등록한다 — 등록결과에 하위필지 번호·작물·면적', async ({ page }) => {
        await openSoil(page, { sublots: true });
        await fillReception(page, ['내성리 10', '내성리 11'], '하위묶음');
        const ids = await parcelIds(page);
        await addSubLot(page, ids[0], '내성리 10-1');
        await expect(page.locator(`#subLots-${ids[0]} .sub-lot-card`)).toHaveCount(1);
        // 하위필지 카드의 「작물 추가」 창으로 평 작물을 넣는다
        await page.locator(`#subLots-${ids[0]} .btn-add-sublot-crop`).click();
        await page.locator('#cropAreaList .crop-search-input').first().fill('깨');
        await page.locator('#cropAreaList .area-input').first().fill('10');
        await page.locator('#cropAreaList .unit-btn[data-value="pyeong"]').first().click();
        await expect(page.locator('#cropAreaList .sublot-select'), '하위필지 자신의 창에는 하위필지 선택이 없다').toHaveCount(0);
        await page.click('#confirmCropAreaBtn');
        await page.check('input[name="sampleBundleMode"][value="bundle"]');
        for (const id of ids) await page.locator(`#parcel-bundle-${id}`).selectOption('1');
        await page.click('#navSubmitBtn');

        await expect.poll(() => logCount(page), { timeout: 15000 }).toBe(2);
        const logs = await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
            .map((l) => ({ rn: l.receptionNumber, b: l.sampleBundleId, subs: l.parcels[0].subLots.map((s) => s.lotAddress) }))
            .sort((a, b) => a.rn.localeCompare(b.rn, undefined, { numeric: true })));
        expect(logs[0].subs).toEqual(['내성리 10-1']);
        expect(logs[0].b).not.toBe('');
        expect(logs[0].b, '같은 묶음').toBe(logs[1].b);

        const modal = page.locator('#registrationResultModal');
        await expect(modal).toContainText(`필지 1 · 접수번호 ${logs[0].rn}`);
        await expect(modal).toContainText(`하위필지 ${logs[0].rn}-1 · 내성리 10-1`);
        await expect(modal.locator('.sublot-result .crop-tag')).toHaveText(['깨: 10 평']);

        const rows = /** @type {Array<any>} */ (await capture(page, 'exportRegistrationResult'));
        const sub = rows.find((r) => r['항목'] === `  하위필지 ${logs[0].rn}-1`);
        expect(sub, JSON.stringify(rows)).toBeTruthy();
        expect(sub['내용']).toBe('내성리 10-1 — 깨 (10 평)');
    });
});

test.describe('하위필지 작물 배정 (SLS-1-315)', () => {
    test('작물 창에서 하위필지를 고른 작물이 그 하위필지로 저장되고 목록 5-1 행에 나온다', async ({ page }) => {
        await openSoil(page, { sublots: true });
        await fillReception(page, ['내성리 20'], '배정시험');
        const [pid] = await parcelIds(page);
        await addSubLot(page, pid, '내성리 20-1');
        await page.locator(`.btn-add-crop-compact[data-id="${pid}"]`).click();
        await page.click('#addCropAreaBtn');
        await page.locator('#cropAreaList .crop-search-input').nth(1).fill('마늘');
        await page.locator('#cropAreaList .area-input').nth(1).fill('30');
        const select = page.locator('#cropAreaList .sublot-select').nth(1);
        await expect(select.locator('option')).toHaveText([/전체/, /하위 1: 내성리 20-1/]);
        await select.selectOption('내성리 20-1');
        await page.click('#confirmCropAreaBtn');
        await expect(page.locator(`#subLots-${pid} .sub-lot-card`)).toContainText('마늘');

        // 다시 열면 그 작물이 하위필지 소속으로 보인다
        await page.locator(`.btn-add-crop-compact[data-id="${pid}"]`).click();
        await expect(page.locator('#cropAreaList .sublot-select').nth(1)).toHaveValue('내성리 20-1');
        await page.click('#confirmCropAreaBtn');

        await page.click('#navSubmitBtn');
        await expect.poll(() => logCount(page), { timeout: 15000 }).toBe(1);
        const saved = await page.evaluate(() => {
            const p = /** @type {any} */ (window).soilManager.sampleLogs[0].parcels[0];
            return { own: p.crops.map((c) => c.name), sub: p.subLots[0].crops.map((c) => c.name), tag: p.subLots[0].crops[0].subLotTarget };
        });
        expect(saved).toEqual({ own: ['고추'], sub: ['마늘'], tag: undefined });
        await page.evaluate(() => /** @type {any} */ (window).soilManager.closeRegistrationResultModal());
        await page.click('.nav-btn[data-view="list"]');
        await expect(page.locator('#logTableBody tr.attached-row')).toContainText('마늘');
    });

    test('하위필지를 지우면 그 안의 작물은 상위 필지로 돌아온다', async ({ page }) => {
        await openSoil(page, { sublots: true });
        await fillReception(page, ['내성리 21'], '구제시험');
        const [pid] = await parcelIds(page);
        await addSubLot(page, pid, '내성리 21-1');
        await page.locator(`#subLots-${pid} .btn-add-sublot-crop`).click();
        await page.locator('#cropAreaList .crop-search-input').first().fill('무');
        await page.locator('#cropAreaList .area-input').first().fill('5');
        await page.click('#confirmCropAreaBtn');
        await page.locator(`#subLots-${pid} .remove-sub-lot`).click();
        const crops = await page.evaluate((id) => /** @type {any} */ (window).soilManager.parcels.find((p) => p.id === id).crops.map((c) => c.name), pid);
        expect(crops).toEqual(['고추', '무']);
    });

    test('같은 주소의 하위필지는 두 번 넣을 수 없다', async ({ page }) => {
        await openSoil(page, { sublots: true });
        const [pid] = await parcelIds(page);
        await addSubLot(page, pid, '내성리 22-1');
        await addSubLot(page, pid, '내성리 22-1');
        await expect(page.locator(`#subLots-${pid} .sub-lot-card`)).toHaveCount(1);
    });

    test('하위필지가 있으면 작물이 2개여도 접수 1건', async ({ page }) => {
        await openSoil(page, { sublots: true });
        await fillReception(page, ['내성리 23'], '한건시험');
        const [pid] = await parcelIds(page);
        await addSubLot(page, pid, '내성리 23-1');
        await page.locator(`.btn-add-crop-compact[data-id="${pid}"]`).click();
        await page.click('#addCropAreaBtn');
        await page.locator('#cropAreaList .crop-search-input').nth(1).fill('배추');
        await page.locator('#cropAreaList .area-input').nth(1).fill('20');
        await page.click('#confirmCropAreaBtn');
        await page.click('#navSubmitBtn');
        await expect.poll(() => logCount(page), { timeout: 15000 }).toBe(1);
        const log = await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs[0]);
        expect(log.parcels[0].crops.map((c) => c.name)).toEqual(['고추', '배추']);
        expect(log.cropSplitCount).toBeUndefined();
    });
});

test.describe('목록 하위 행 (SLS-1-315)', () => {
    test('하위 행에는 선택·완료·삭제가 없고, 무엇에 딸렸는지 적혀 있다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await expect(page.locator('#logTableBody tr[data-id="SL-1"]')).toHaveCount(3);
        await expect(page.locator('#logTableBody .row-checkbox')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-complete')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-delete')).toHaveCount(1);
        await expect(page.locator('#logTableBody .btn-edit')).toHaveCount(3);
        const marks = page.locator('#logTableBody .attached-mark');
        await expect(marks).toHaveCount(2);
        await expect(marks.first()).toHaveAttribute('title', /접수 5에 딸린 행/);
        await expect(page.locator('#logTableBody tr.attached-row td.col-num')).toHaveText(['5-1', '5-2']);

        await page.locator('#selectAll').check();
        expect(await page.evaluate(() => /** @type {any} */ (window).getSelectedIds())).toEqual(['SL-1']);
    });

    test('첫 행 완료가 하위 행 색도 바꾼다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-complete').click();
        await expect(page.locator('#logTableBody tr.row-completed')).toHaveCount(3);
    });

    test('첫 행 삭제 확인창이 함께 지워질 하위필지를 적고, 취소하면 남는다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.click('.nav-btn[data-view="list"]');
        let message = '';
        page.once('dialog', (d) => { message = d.message(); d.dismiss(); });
        await page.locator('#logTableBody .btn-delete').click();
        await expect.poll(() => message).toContain('하위필지 2개(5-1, 5-2)도 함께 삭제');
        expect(await logCount(page)).toBe(1);
    });

    test('대장 엑셀 면적은 평을 ㎡로 환산한 합이고, 하위 번호가 목록과 같다', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        const rows = /** @type {Array<any>} */ (await capture(page, 'exportToExcel'));
        const byNo = Object.fromEntries(rows.map((r) => [r['접수번호'], r]));
        expect(byNo['5']['면적(m²)']).toBe(100 + Math.round(50 * 3.3058));
        expect(byNo['5']['필지 주소']).toBe('내성리 100 (산)');
        expect(byNo['5-1']['면적(m²)']).toBe(50);
        expect(byNo['5-2']['면적(m²)']).toBe(Math.round(10 * 3.3058));
    });

    test('흙토람 화면 번호가 목록과 같다(하위필지 작물이 둘이어도)', async ({ page }) => {
        await openSoil(page, { logs: [sublotRec()] });
        await page.goto('/heuktoram/');
        await page.waitForFunction(() => (/** @type {any} */ (window).heuktoramManager?.flatRows || []).length > 0);
        const nums = await page.evaluate(() => /** @type {any} */ (window).heuktoramManager.flatRows.map((r) => r.displayNumber));
        expect(nums).toEqual(['5', '5', '5-1', '5-1', '5-2']);
    });
});

test.describe('여러 필지 삭제 경로의 하위필지 안내 (SLS-1-315)', () => {
    function collectDialogs(page) {
        const messages = /** @type {string[]} */ ([]);
        page.on('dialog', (d) => { messages.push(d.message()); d.dismiss().catch(() => {}); });
        return messages;
    }

    /** 필지 2개를 같은 등록(그룹)으로, 첫 필지에 하위필지 2개 */
    function pairRecs(over = {}) {
        const a = sublotRec();
        Object.assign(a, { id: 'GA', receptionNumber: '1', groupId: 'G-pair', parcelIndex: 1, totalParcels: 2 }, over);
        a.parcels[0].isMountain = false;
        const b = sublotRec();
        Object.assign(b, { id: 'GB', receptionNumber: '2', groupId: 'G-pair', parcelIndex: 2, totalParcels: 2, lotAddress: '내성리 200' }, over);
        b.parcels[0] = { ...b.parcels[0], id: 'z-b', lotAddress: '내성리 200', subLots: [] };
        return [a, b];
    }

    test('그룹 삭제 확인창이 두 갈래 모두 지워질 하위필지를 적는다', async ({ page }) => {
        await openSoil(page, { logs: pairRecs() });
        await page.click('.nav-btn[data-view="list"]');
        const messages = collectDialogs(page);
        await page.locator('#logTableBody .btn-delete[data-id="GA"]').click();
        await expect.poll(() => messages.length).toBeGreaterThan(0);
        expect(messages[0], messages[0]).toContain('같은 접수 그룹');
        expect(messages[0].split('[확인]')[1].split('[취소]')[0]).toContain('하위필지 2개(1-1, 1-2)');
        expect(messages[0].split('[취소]')[1]).toContain('하위필지 2개(1-1, 1-2)');
    });

    test('그룹의 하위필지 없는 행을 지울 때는 [취소] 줄에 하위필지를 적지 않는다', async ({ page }) => {
        await openSoil(page, { logs: pairRecs() });
        await page.click('.nav-btn[data-view="list"]');
        const messages = collectDialogs(page);
        await page.locator('#logTableBody .btn-delete[data-id="GB"]').click();
        await expect.poll(() => messages.length).toBeGreaterThan(0);
        expect(messages[0].split('[확인]')[1].split('[취소]')[0]).toContain('하위필지 2개(1-1, 1-2)');
        expect(messages[0].split('[취소]')[1]).not.toContain('하위필지');
    });

    test('한 시료 묶음: 두 확인창이 각각 지워질 하위필지를 적는다', async ({ page }) => {
        await openSoil(page, { logs: pairRecs({ sampleBundleId: 'B-pair' }) });
        await page.click('.nav-btn[data-view="list"]');
        const messages = collectDialogs(page);
        await page.locator('#logTableBody .btn-delete[data-id="GA"]').click();
        await expect.poll(() => messages.length).toBe(2);
        expect(messages[0]).toContain('묶음');
        expect(messages[0]).toContain('하위필지 2개(1-1, 1-2)');
        expect(messages[1]).toContain('1번만 삭제');
        expect(messages[1]).toContain('하위필지 2개(1-1, 1-2)');
        expect(await logCount(page), '두 번 취소하면 남는다').toBe(2);
    });

    test('선택 삭제 확인창이 선택한 접수의 하위필지를 적는다', async ({ page }) => {
        await openSoil(page, { logs: pairRecs() });
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .row-checkbox[data-id="GA"]').check();
        const messages = collectDialogs(page);
        await page.click('#btnBulkDelete');
        await expect.poll(() => messages.length).toBeGreaterThan(0);
        expect(messages[0]).toContain('선택한 1건');
        expect(messages[0]).toContain('하위필지 2개(1-1, 1-2)도 함께 삭제');
        expect(await logCount(page)).toBe(2);
    });
});

// SLS-1-319: 설정 화면의 `.form-group input { width: 100% }` 가 체크박스에도 걸려
// 체크박스가 전체 너비 입력칸처럼 늘어나고 라벨이 밀려났다.
test.describe('SLS-1-319 설정 체크박스 배치', () => {
    test('하위필지 접수 체크박스는 입력칸처럼 늘어나지 않고 라벨 옆에 붙는다', async ({ page }) => {
        await page.goto('/settings/');
        const box = page.locator('#subLotSettingToggle');
        await expect(box).toBeVisible();
        const b = await box.boundingBox();
        const label = await page.locator('label:has(#subLotSettingToggle)').boundingBox();
        expect(b && b.width, '체크박스 너비').toBeLessThan(40);
        // 체크박스 오른쪽 끝과 라벨 글자 사이가 멀지 않다 = 나란히 있다
        expect(label && b && label.width - b.width, '라벨 글자 영역이 있다').toBeGreaterThan(100);
        const textBox = await page.locator('label:has(#subLotSettingToggle)').evaluate((el) => {
            const r = document.createRange();
            r.selectNodeContents(el.lastChild);
            const rect = r.getBoundingClientRect();
            return { left: rect.left, height: rect.height };
        });
        expect(textBox.left - (b.x + b.width), '체크박스~글자 간격').toBeLessThan(30);
        expect(textBox.height, '라벨이 한 줄').toBeLessThan(30);
    });
});
