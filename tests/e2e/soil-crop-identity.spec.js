// @ts-check
// SLS-1-312 후속: 작물로 나뉜 지번(5 · 5-1 · 5-2)을 수정할 때 레코드가 **원래 작물**을 따라가는가.
// 검정결과 행 키가 `${log.id}_…`라 id가 옮겨 가면 결과와 우편발송일자가 다른 작물에 붙는다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

/** @param {import('@playwright/test').Page} page @param {Array<Object>} seed */
async function openSoil(page, seed) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
    }, { y: YEAR, logs: seed });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
}

const CROPS = [['a', '고추', '5', '2026-04-01'], ['b', '배추', '5-1', '2026-04-02'], ['c', '무', '5-2', '2026-04-03']];

/** 지번 1개가 작물 3개로 나뉜 그룹 (id a·b·c, 우편발송일자는 작물마다 다르다) */
function splitSeed(order = [0, 1, 2]) {
    return order.map((i) => {
        const [id, crop, rn, mailDate] = CROPS[i];
        return {
            id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '작물테스트', phoneNumber: '010-0000-3130',
            address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
            subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-313', sampleBundleId: '',
            parcelIndex: 1, totalParcels: 1, cropIndex: i + 1, cropSplitCount: 3, isComplete: false, mailDate,
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
            parcels: [{ id: `z-${id}`, lotAddress: '내성리 5', isMountain: false, subLots: [],
                crops: [{ name: crop, area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
            lotAddress: '내성리 5', area: '100', cropsDisplay: crop
        };
    });
}

/** 작물명 → { id, mailDate } */
const byCrop = (page) => page.evaluate(() => Object.fromEntries(/** @type {any} */ (window).soilManager.sampleLogs
    .map((l) => [l.cropsDisplay, { id: l.id, mailDate: l.mailDate || '' }])));

async function openGroupEdit(page, cards = 1, from = 'a') {
    page.on('dialog', (d) => d.accept());
    await page.click('.nav-btn[data-view="list"]');
    await page.locator(`#logTableBody tr[data-id="${from}"] .btn-edit`).click();
    await expect(page.locator('.parcel-card')).toHaveCount(cards);
}

async function openCropModal(page) {
    await page.locator('.btn-add-crop-compact').first().click();
    await expect(page.locator('#cropAreaModal')).toBeVisible();
}

/** 모달의 idx번째 행 작물명 바꾸기 */
async function renameRow(page, idx, name) {
    await page.locator(`#crop-search-${idx}`).fill(name);
}

async function saveAndWait(page, count) {
    await page.click('#navSubmitBtn');
    await expect.poll(async () => page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId), { timeout: 15000 })
        .toBeFalsy();
    await expect.poll(async () => Object.keys(await byCrop(page)).length).toBe(count);
}

const ORIG = { 고추: { id: 'a', mailDate: '2026-04-01' }, 배추: { id: 'b', mailDate: '2026-04-02' }, 무: { id: 'c', mailDate: '2026-04-03' } };

test.describe('그룹 수정 — 작물 레코드가 원래 작물을 따라간다 (SLS-1-312 후속)', () => {
    test('첫 작물을 지우면 남은 작물은 자기 id·우편발송일자를 지킨다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 배추: ORIG.배추, 무: ORIG.무 });
    });

    test('가운데 작물을 지우면 뒤 작물은 자기 id·우편발송일자를 지킨다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await page.locator('.remove-crop-area').first().click(); // 카드의 둘째 작물(배추) ×
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 고추: ORIG.고추, 무: ORIG.무 });
    });

    test('첫 작물을 지운 뒤 남은 작물을 개명해도 그 작물의 레코드를 잇는다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await renameRow(page, 1, '감자'); // 무 → 감자
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 배추: ORIG.배추, 감자: ORIG.무 });
    });

    test('순서를 바꿔도(지우고 다시 넣기) 같은 작물은 자기 레코드를 잇는다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#addCropAreaBtn');
        await renameRow(page, 2, '고추');
        await page.locator('#area-input-2').fill('100');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 3);
        expect(await byCrop(page)).toEqual(ORIG);
    });

    test('작물을 더하면 기존 작물은 그대로, 새 작물은 새 id·빈 우편발송일자', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.click('#addCropAreaBtn');
        await renameRow(page, 3, '감자');
        await page.locator('#area-input-3').fill('50');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 4);
        const got = await byCrop(page);
        expect({ 고추: got.고추, 배추: got.배추, 무: got.무 }).toEqual(ORIG);
        expect(['a', 'b', 'c']).not.toContain(got.감자.id);
        expect(got.감자.mailDate).toBe('');
    });

    test('저장 순서가 접수번호 순서와 달라도 고치지 않은 저장은 id를 바꾸지 않는다', async ({ page }) => {
        await openSoil(page, splitSeed([1, 0, 2]));
        await openGroupEdit(page);
        await saveAndWait(page, 3);
        expect(await byCrop(page)).toEqual(ORIG);
        const rn = await page.evaluate(() => Object.fromEntries(/** @type {any} */ (window).soilManager.sampleLogs
            .map((l) => [l.cropsDisplay, l.receptionNumber])));
        expect(rn).toEqual({ 고추: '5', 배추: '5-1', 무: '5-2' });
    });

    test('옛 작물을 모두 지우고 새 작물 하나만 남기면 새 id — 옛 결과를 물려받지 않는다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.click('#addCropAreaBtn');
        await renameRow(page, 3, '감자');
        await page.locator('#area-input-3').fill('50');
        for (let i = 0; i < 3; i++) await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 1);
        const got = await byCrop(page);
        expect(['a', 'b', 'c']).not.toContain(got.감자.id);
        expect(got.감자.mailDate).toBe('');
    });

    test('모달에서 첫 작물을 지운 뒤 카드 면적을 고쳐도 옛 이름이 되살아나지 않는다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await expect(page.locator('.crop-direct-input').first()).toHaveValue('배추');
        await page.locator('.area-direct-input').first().fill('120');
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 배추: ORIG.배추, 무: ORIG.무 });
    });

    test('작물이 없던 지번에 작물을 새로 써도 그 지번의 레코드를 잇는다', async ({ page }) => {
        const seed = splitSeed().slice(0, 2).map((l, i) => Object.assign(l, {
            receptionNumber: String(5 + i), parcelIndex: i + 1, totalParcels: 2, cropIndex: undefined, cropSplitCount: undefined }));
        seed[0].parcels[0].crops = [];
        seed[0].cropsDisplay = '-';
        seed[0].area = '';
        await openSoil(page, seed);
        await openGroupEdit(page, 2);
        await page.locator('.crop-direct-input').first().fill('감자'); // 면적 전 — 작물이 잠시 빈다
        await page.locator('.area-direct-input').first().fill('80');
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 감자: ORIG.고추, 배추: ORIG.배추 });
    });

    test('작물이 없던 지번은 빈 모달을 확인하고 저장해도 그 레코드를 잇는다', async ({ page }) => {
        const seed = splitSeed().slice(0, 2).map((l, i) => Object.assign(l, {
            receptionNumber: String(5 + i), parcelIndex: i + 1, totalParcels: 2, cropIndex: undefined, cropSplitCount: undefined }));
        Object.assign(seed[0], { cropsDisplay: '-', area: '', isComplete: true });
        seed[0].parcels[0].crops = [];
        await openSoil(page, seed);
        await openGroupEdit(page, 2, 'b'); // 완료 레코드에는 수정 단추가 없다
        await openCropModal(page);
        await page.click('#confirmCropAreaBtn'); // 빈 모달 확인 — 자리표시 작물이 사라진다
        await page.click('#navSubmitBtn');
        await expect.poll(async () => page.evaluate(() => /** @type {any} */ (window).soilManager.editingGroupId), { timeout: 15000 })
            .toBeFalsy();
        const got = await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
            .map((l) => ({ id: l.id, mailDate: l.mailDate, done: !!l.isComplete })).sort((a, b) => a.id.localeCompare(b.id)));
        expect(got).toEqual([{ id: 'a', mailDate: '2026-04-01', done: true }, { id: 'b', mailDate: '2026-04-02', done: false }]);
    });

    test('나뉘지 않았던 레코드는 작물을 통째로 바꿔도 그 지번의 레코드를 잇는다', async ({ page }) => {
        const seed = splitSeed().slice(0, 2).map((l, i) => Object.assign(l, {
            receptionNumber: String(5 + i), parcelIndex: i + 1, totalParcels: 2, cropIndex: undefined, cropSplitCount: undefined }));
        seed[0].parcels[0].crops[0].area = '';
        seed[0].area = '';
        await openSoil(page, seed);
        await openGroupEdit(page, 2);
        await page.locator('.crop-direct-input').first().fill(''); // 면적도 비어 있어 작물이 빈다
        await openCropModal(page);
        await renameRow(page, 0, '무');
        await page.locator('#area-input-0').fill('60');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        expect(await byCrop(page)).toEqual({ 무: ORIG.고추, 배추: ORIG.배추 });
    });

    test('나뉘었던 지번이 작물 하나로 줄어도 새로 넣은 작물은 옛 레코드를 잇지 않는다', async ({ page }) => {
        await openSoil(page, splitSeed());
        await openGroupEdit(page);
        await openCropModal(page);
        await page.locator('.btn-remove-row[data-index="2"]').click();
        await page.locator('.btn-remove-row[data-index="1"]').click();
        await renameRow(page, 0, '');                               // 남은 고추 줄을 지우고 새로 쓴다
        await page.click('#addCropAreaBtn');
        await renameRow(page, 1, '감자');
        await page.locator('#area-input-1').fill('40');
        await page.locator('.btn-remove-row[data-index="0"]').click();
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 1);
        const got = await byCrop(page);
        expect(['a', 'b', 'c']).not.toContain(got.감자.id);
    });

    /** 첫 지번 a는 본필지 작물 없이 하위 지번에만 작물, 둘째 지번 b는 배추 (서로 다른 시료, 분할 없음) */
    function noMainCropSeed() {
        const seed = splitSeed().slice(0, 2).map((l, i) => Object.assign(l, {
            receptionNumber: String(5 + i), parcelIndex: i + 1, totalParcels: 2, cropIndex: undefined, cropSplitCount: undefined }));
        Object.assign(seed[0], { cropsDisplay: '-', area: '', isComplete: true });
        seed[0].parcels[0].crops = [];
        seed[0].parcels[0].subLots = [{ lotAddress: '내성리 5-1', crops: [{ name: '상추', area: '30', unit: 'm2' }] }];
        return seed;
    }
    const keptA = (page) => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
        .map((l) => ({ id: l.id, crop: l.cropsDisplay, mailDate: l.mailDate, done: !!l.isComplete, subLots: (l.parcels[0].subLots || []).length }))
        .sort((x, y) => x.id.localeCompare(y.id)));
    const A_KEPT = [{ id: 'a', crop: '감자', mailDate: '2026-04-01', done: true, subLots: 1 },
        { id: 'b', crop: '배추', mailDate: '2026-04-02', done: false, subLots: 0 }];

    test('작물 없던 지번에 작물명을 쓰고 면적 전에 모달로 채워도 그 지번의 레코드를 잇는다', async ({ page }) => {
        await openSoil(page, noMainCropSeed());
        await openGroupEdit(page, 2, 'b');
        await page.locator('.crop-direct-input').first().fill('감자'); // 면적 전 — 자리표시 작물이 빠진다
        await page.locator('.crop-direct-input').first().press('Tab');  // 자동완성 목록을 닫는다
        await expect(page.locator('.crop-autocomplete-list.show')).toHaveCount(0);
        await openCropModal(page);
        await renameRow(page, 0, '감자');
        await page.locator('#area-input-0').fill('80');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        expect(await keptA(page)).toEqual(A_KEPT);
    });

    test('작물 없던 지번에서 빈 모달을 확인한 뒤 다시 열어 채워도 그 지번의 레코드를 잇는다', async ({ page }) => {
        await openSoil(page, noMainCropSeed());
        await openGroupEdit(page, 2, 'b');
        await openCropModal(page);
        await page.click('#confirmCropAreaBtn');
        await openCropModal(page);
        await renameRow(page, 0, '감자');
        await page.locator('#area-input-0').fill('80');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        expect(await keptA(page)).toEqual(A_KEPT);
    });

    test('한 카드에 합쳐진 나뉘지 않은 레코드 둘 — 둘째를 지우고 더한 작물은 지운 레코드를 잇지 않는다', async ({ page }) => {
        const seed = splitSeed().slice(0, 2).map((l, i) => Object.assign(l, {
            receptionNumber: i === 0 ? '5' : '5-1', cropIndex: undefined, cropSplitCount: undefined }));
        await openSoil(page, seed);
        await openGroupEdit(page);
        await page.locator('.remove-crop-area').first().click(); // 배추(b) ×
        await openCropModal(page);
        await page.click('#addCropAreaBtn');
        await renameRow(page, 1, '감자');
        await page.locator('#area-input-1').fill('40');
        await page.click('#confirmCropAreaBtn');
        await saveAndWait(page, 2);
        const got = await byCrop(page);
        expect(got.고추).toEqual(ORIG.고추);
        expect(['a', 'b']).not.toContain(got.감자.id);
        expect(got.감자.mailDate).toBe('');
    });

    const oddSplits = [
        ['작물 번호 0', (seed) => { seed[0].cropIndex = 0; }],
        ['작물 번호 null', (seed) => { seed[0].cropIndex = null; }],
        ["작물 번호 ''", (seed) => { seed[0].cropIndex = ''; }],
        ['분할 수 없는 옛 자료(SLS-1-265 이전)', (seed) => seed.forEach((l) => { delete l.cropSplitCount; })],
    ];
    for (const [label, tweak] of oddSplits) {
        test(`나뉜 자료(${label})면 새로 넣은 작물이 옛 레코드를 잇지 않는다`, async ({ page }) => {
            const seed = splitSeed();
            tweak(seed);
            await openSoil(page, seed);
            await openGroupEdit(page);
            await openCropModal(page);
            await page.click('#addCropAreaBtn');
            await renameRow(page, 3, '감자');
            await page.locator('#area-input-3').fill('40');
            for (let i = 0; i < 3; i++) await page.locator('.btn-remove-row[data-index="0"]').click();
            await page.click('#confirmCropAreaBtn');
            await saveAndWait(page, 1);
            expect(['a', 'b', 'c']).not.toContain((await byCrop(page)).감자.id);
        });
    }
});
