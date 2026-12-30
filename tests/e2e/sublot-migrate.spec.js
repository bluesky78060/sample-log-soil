// @ts-check
// SLS-1-315 리뷰 A1: 옛 꼬리표 배정(상위에 남은 subLotTarget 작물)을 로드 때 하위필지로 옮긴다.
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

test.describe('A1 — 옛 꼬리표 배정은 로드 때 하위필지로 옮긴다', () => {
    test('설정이 꺼져 있어도 열기만 하면 목록·저장본·흙토람이 하위필지에 둔다', async ({ page }) => {
        await openSoil(page, [legacy()], { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '7.1' } });
        await migrated(page);
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], sub: ['깨'], cropsDisplay: '고추', area: '100' });
        expect(await listRows(page)).toEqual([['7', '내성리 5', '고추', '100㎡'], ['7-1', '내성리 5-1', '깨', '30㎡']]);
        expect(await heuktoramPh(page)).toEqual([['7', '고추', '6.1'], ['7-1', '내성리 5-1:깨', '7.1']]);
    });

    test('대장 엑셀에도 하위필지 행으로 나간다', async ({ page }) => {
        await openSoil(page, [legacy()], {});
        await migrated(page);
        const rows = await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            let captured = null;
            const realJson = W.XLSX.utils.json_to_sheet, realWrite = W.XLSX.writeFile;
            W.XLSX.utils.json_to_sheet = function (data) { if (!captured) captured = data; return realJson.apply(this, arguments); };
            W.XLSX.writeFile = function () {};
            try { W.soilManager.exportToExcel(); } finally { W.XLSX.utils.json_to_sheet = realJson; W.XLSX.writeFile = realWrite; }
            return captured.map((r) => Object.values(r).join('|'));
        });
        expect(rows.find((r) => r.includes('내성리 5-1'))).toContain('깨');
        expect(rows.find((r) => r.includes('|내성리 5|'))).not.toContain('깨');
    });

    test('문자열 하위필지(옛 자료)도 옮긴다', async ({ page }) => {
        await openSoil(page, [legacy('내성리 5-1')], {});
        await migrated(page);
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], sub: ['깨'] });
    });

    test('가리킬 하위필지가 없는 분할 레코드의 꼬리표는 그대로 둔다', async ({ page }) => {
        const sib = rec('s2', '7-1', [{ name: '깨', area: '30', unit: 'm2', subLotTarget: '내성리 5-1' }], [],
            { cropIndex: 2, cropSplitCount: 2 });
        await openSoil(page, [sib], {});
        await page.waitForTimeout(500);
        expect((await stored(page))[0]).toMatchObject({ own: ['깨'], tags: ['내성리 5-1'], sub: [] });
    });

    test('꼬리표 작물이 첫 작물이라 남은 작물의 행 키가 밀려도 결과가 제 작물을 따라간다', async ({ page }) => {
        // 깨(c0)가 하위필지로 가면 마늘·고추가 c1·c2 → c0·c1 로 당겨진다
        const first = rec('y', '8', [
            { name: '깨', area: '30', unit: 'm2', subLotTarget: '내성리 5-1' },
            { name: '마늘', area: '50', unit: 'm2' },
            { name: '고추', area: '100', unit: 'm2' }
        ], [{ lotAddress: '내성리 5-1', crops: [] }]);
        await openSoil(page, [first], { y_0_c0: { pH: '7.1' }, y_0_c1: { pH: '5.0' }, y_0_c2: { pH: '6.1' } });
        await migrated(page, 'y');
        expect((await stored(page))[0]).toMatchObject({ own: ['마늘', '고추'], sub: ['깨'] });
        expect(await heuktoramPh(page)).toEqual([['8', '마늘', '5.0'], ['8', '고추', '6.1'], ['8-1', '내성리 5-1:깨', '7.1']]);
    });

    test('옮기면 잃는 결과가 있으면 로드 때 옮기지 않고, 전화번호만 고쳐 저장할 때 확인을 받고 옮긴다', async ({ page }) => {
        // 빈 하위필지 행에도 결과가 있다 — 깨가 들어가면 그 행이 없어진다
        await openSoil(page, [legacy()], { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '7.1' }, x_0_s0_c0: { pH: '5.5' } });
        await page.waitForTimeout(800);
        expect((await stored(page))[0].tags).toEqual(['', '내성리 5-1']);
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.fill('#phoneNumber', '010-0000-3151');
        await save(page);
        const msg = /** @type {any} */ (page).dialogs.join('\n');
        expect(msg).toContain('저장하면 아래 검정결과 1건이 지워집니다.');
        expect(msg).toContain('옛 하위필지 배정을 정리하면서 작물 자리가 바뀝니다');
        expect(msg).not.toContain('지우거나 바꾼');
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], tags: [''], sub: ['깨'] });
        expect(await heuktoramPh(page)).toEqual([['7', '고추', '6.1'], ['7-1', '내성리 5-1:깨', '7.1']]);
    });

    test('상위 꼬리표와 하위필지에 같은 작물이 겹치면 전화번호만 고쳐도 상위 결과가 지워짐을 알리고, 하위 결과는 지킨다', async ({ page }) => {
        const dup = rec('x', '7', [
            { name: '고추', area: '100', unit: 'm2' },
            { name: '깨', area: '30', unit: 'm2', subLotTarget: '내성리 5-1' }
        ], [{ lotAddress: '내성리 5-1', crops: [{ name: '깨', area: '30', unit: 'm2' }] }]);
        await openSoil(page, [dup], { x_0_c0: { pH: '6.1' }, x_0_c1: { pH: '7.1' }, x_0_s0_c0: { pH: '5.5' } });
        await page.waitForTimeout(800);
        expect((await stored(page))[0].tags).toEqual(['', '내성리 5-1']); // 잃는 결과가 있어 로드는 옮기지 않는다
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').first().click();
        await page.fill('#phoneNumber', '010-0000-3151');
        await save(page);
        const msg = /** @type {any} */ (page).dialogs.join('\n');
        expect(msg).toContain('저장하면 아래 검정결과 1건이 지워집니다.');
        expect(msg).toContain('이어받을 작물·필지·하위 지번 행이 없습니다');
        expect(msg).toContain('옛 하위필지 배정을 정리하면서');
        expect(msg).toContain('7 · 내성리 5 · 깨');
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], tags: [''], sub: ['깨'] });
        expect(await heuktoramPh(page)).toEqual([['7', '고추', '6.1'], ['7-1', '내성리 5-1:깨', '5.5']]);
    });

    test('옛 꼬리표가 없는 접수에서 작물을 지운 확인창에는 하위필지 정리 안내가 붙지 않는다', async ({ page }) => {
        const plain = rec('p', '4', [{ name: '고추', area: '100', unit: 'm2' }, { name: '콩', area: '20', unit: 'm2' }], []);
        await openSoil(page, [plain], { p_0_c0: { pH: '6.1' }, p_0_c1: { pH: '6.8' } });
        page.removeAllListeners('dialog');
        const msgs = [];
        page.on('dialog', (d) => { msgs.push(d.message()); return d.dismiss(); });
        const res = await page.evaluate(async (log) => {
            const m = /** @type {any} */ (window).soilManager;
            const after = JSON.parse(JSON.stringify(log));
            after.parcels[0].crops = [{ ...log.parcels[0].crops[0], _resultKey: 'p_0_c0' }];
            return m._moveResultsFor([log], [after], () => true);
        }, plain);
        expect(res).toBe(false);
        expect(msgs).toHaveLength(1);
        expect(msgs[0]).toContain('저장하면 아래 검정결과 1건이 지워집니다.');
        expect(msgs[0]).toContain('4 · 내성리 5 · 콩');
        expect(msgs[0]).not.toContain('옛 하위필지');
    });
});

test.describe('A1·A2 — 옛 꼬리표가 상위 작물 전부였던 필지', () => {
    test('옛 꼬리표가 상위 작물 전부였어도 로드 이관 뒤 대표 행이 남는다', async ({ page }) => {
        const all = rec('z', '9', [{ name: '깨', area: '30', unit: 'm2', subLotTarget: '내성리 5-1' }], [{ lotAddress: '내성리 5-1', crops: [] }]);
        await openSoil(page, [all], { z_0_c0: { pH: '7.1' } });
        await migrated(page, 'z');
        expect(await heuktoramPh(page)).toEqual([['9', '', ''], ['9-1', '내성리 5-1:깨', '7.1']]);
    });
});

test.describe('A1 — 복원 경로도 로드와 같이 옮긴다 (electron PR #65 재리뷰 MAJOR 2)', () => {
    test('JSON 가져오기(대체)로 들어온 옛 꼬리표를 옮기고, 같은 세션 대장 엑셀도 하위필지 행으로 낸다', async ({ page }) => {
        await openSoil(page, [rec('o', '3', [{ name: '콩', area: '10', unit: 'm2' }], [])], {});
        page.removeAllListeners('dialog');
        page.on('dialog', (d) => d.dismiss()); // 가져오기 확인창: 대체
        await page.setInputFiles('#loadJsonInput', { name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify([legacy()])) });
        await migrated(page);
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], sub: ['깨'], cropsDisplay: '고추' });
        expect(await listRows(page)).toEqual([['7', '내성리 5', '고추', '100㎡'], ['7-1', '내성리 5-1', '깨', '30㎡']]);
    });

    test('자동저장 파일 복원으로 들어온 옛 꼬리표도 옮긴다', async ({ page }) => {
        await openSoil(page, [], {});
        await page.evaluate(async (log) => {
            const W = /** @type {any} */ (window);
            const m = W.soilManager;
            W.isElectron = true;
            m.FileAPI = {
                autoSavePath: `/tmp/auto-save-soil-${m.selectedYear}.json`,
                updateAutoSavePath: async () => {}, loadAutoSave: async () => [log], autoSave: async () => true
            };
            localStorage.removeItem(`soilSampleLogs_${m.selectedYear}`);
            await m.loadYearData(m.selectedYear);
        }, legacy());
        await migrated(page);
        expect((await stored(page))[0]).toMatchObject({ own: ['고추'], sub: ['깨'] });
    });
});
