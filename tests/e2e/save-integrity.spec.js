// @ts-check
// 접수 저장 결함 (SLS-1-325)
//   1) 저장이 실패해도 성공 안내를 띄우고 입력칸을 비우던 것
//   2) 같은 컴퓨터의 다른 창이 저장한 접수를, 이 창의 옛 목록으로 저장하면서 덮어써 지우던 것
// 합성 데이터만 쓴다 — 새 브라우저 컨텍스트라 저장소가 비어 있고 Firebase 설정이 없어 클라우드는 꺼져 있다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const YEAR = String(new Date().getFullYear());

/** 다른 창이 쓴 것을 이 창이 아직 모르는 상황 — storage·focus 갱신을 앱보다 먼저 가로챈다 (Electron 에서는 storage 이벤트가 안 올 수 있다) */
const stale = (page) => page.addInitScript(() => {
    for (const type of ['storage', 'focus']) window.addEventListener(type, (e) => e.stopImmediatePropagation());
});

/** 이 페이지의 접수 대장 쓰기를 용량 초과로 만든다. 클라우드는 켜진 것으로 꾸며 호출 여부를 센다 */
const breakStorage = (page, prefix) => page.evaluate((prefix) => {
    const w = /** @type {any} */ (window);
    w.__cloudCalls = 0;
    w.firestoreDb = {
        isEnabled: () => true,
        batchSave: async () => { w.__cloudCalls++; return true; },
        save: async () => { w.__cloudCalls++; return true; },
        delete: async () => { w.__cloudCalls++; return true; },
    };
    const orig = Storage.prototype.setItem;
    w.__restoreStorage = () => { Storage.prototype.setItem = orig; };
    Storage.prototype.setItem = function (k, v) {
        if (String(k).startsWith(prefix)) throw new DOMException('quota', 'QuotaExceededError');
        return orig.call(this, k, v);
    };
}, prefix);

// ---------------------------------------------------------------- 퇴비

const compostRow = (n, over = {}) => ({
    id: `c-${n}`, receptionNumber: String(n), date: `${YEAR}-03-01`, name: `시드${n}(가명)`,
    phoneNumber: '010-0000-0000', farmName: `농장${n}`, sampleType: '가축분퇴비', animalType: '소',
    isComplete: false, createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`, ...over,
});
const compostKey = `compostSampleLogs_${YEAR}`;
const compostStored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), compostKey);

async function openCompost(page, seed = []) {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.addInitScript(({ k, rows }) => {
        if (!sessionStorage.getItem('__seeded')) {
            sessionStorage.setItem('__seeded', '1');
            if (rows.length) localStorage.setItem(k, JSON.stringify(rows));
        }
    }, { k: compostKey, rows: seed });
    await page.goto('/compost/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).compostManager), null, { timeout: 10000 });
}

async function fillCompost(page, name = '김농부(가명)') {
    await page.fill('#name', name);
    await page.fill('#phoneNumber', '010-1234-5678');
    await page.fill('#farmName', '가나농장');
    await page.fill('#farmAddressFull', '경상북도 봉화군 봉화읍 문단리 699-2');
    await page.click('.reception-method-btn >> nth=0');
    await page.locator('label.checkbox-card', { has: page.locator('input[name="animalType"][value="돼지"]') }).click();
}

/** 다른 창(같은 브라우저 컨텍스트의 다른 페이지)이 저장소에 직접 쓴 것처럼 바꾼다 */
const otherWindowWrites = (page, mutate) => page.evaluate(({ k, src }) => {
    const logs = JSON.parse(localStorage.getItem(k) || '[]');
    const next = new Function('logs', src)(logs);
    localStorage.setItem(k, JSON.stringify(next));
}, { k: compostKey, src: mutate });

test.describe('퇴비 — 다른 창의 저장분을 덮어쓰지 않는다', () => {
    test('다른 창이 8번을 저장한 뒤 이 창에서 1건 접수해도 8번이 남는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(7)]);
        await otherWindowWrites(page, `return [...logs, { id: 'other-8', receptionNumber: '8', name: '다른창(가명)', sampleType: '가축분퇴비', animalType: '돼지', isComplete: false }]`);

        await fillCompost(page);
        await page.fill('#receptionNumber', '9');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();

        const nums = (await compostStored(page)).map((l) => l.receptionNumber).sort();
        expect(nums).toEqual(['7', '8', '9']);
        // 이 창의 목록도 다른 창의 8번을 이제 안다
        expect(await page.evaluate(() => /** @type {any} */ (window).compostManager.sampleLogs.length)).toBe(3);
    });

    test('다른 창이 이미 쓴 번호로 접수하면 저장하지 않고 다음 번호를 제안한다 (앞의 접수 보존)', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(7)]);
        await expect(page.locator('#receptionNumber')).toHaveValue('8');
        await otherWindowWrites(page, `return [...logs, { id: 'other-8', receptionNumber: '8', name: '다른창(가명)', sampleType: '가축분퇴비', isComplete: false }]`);

        await fillCompost(page);
        await page.click('#navSubmitBtn');

        await expect(page.locator('#registrationResultModal')).toBeHidden();
        await expect(page.locator('.toast', { hasText: '이미 접수된 번호' }).first()).toBeVisible();
        await expect(page.locator('#name')).toHaveValue('김농부(가명)');
        await expect(page.locator('#receptionNumber')).toHaveValue('9');
        const stored = await compostStored(page);
        expect(stored.map((l) => l.id).sort()).toEqual(['c-7', 'other-8']);
    });

    test('다른 창에서 지운 접수가 이 창의 저장(완료 토글)으로 되살아나지 않는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1), compostRow(2)]);
        await otherWindowWrites(page, `return logs.filter((l) => l.id !== 'c-1')`);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.toggleComplete('c-2'));
        const stored = await compostStored(page);
        expect(stored.map((l) => l.id)).toEqual(['c-2']);
        expect(stored[0].isComplete).toBe(true);
    });

    test('다른 창에서 고친 값이 이 창의 다른 접수 저장으로 옛 값으로 돌아가지 않는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1), compostRow(2)]);
        await otherWindowWrites(page, `return logs.map((l) => l.id === 'c-1' ? { ...l, farmName: '다른창이고침' } : l)`);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.toggleComplete('c-2'));
        const byId = Object.fromEntries((await compostStored(page)).map((l) => [l.id, l]));
        expect(byId['c-1'].farmName).toBe('다른창이고침');
        expect(byId['c-2'].isComplete).toBe(true);
    });

    test('같은 접수를 다른 창이 먼저 고쳤으면 이 창의 수정은 저장하지 않고 알린다 — 입력은 남는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1)]);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.editSample('c-1'));
        await page.fill('#farmName', '이창이고침');
        await otherWindowWrites(page, `return logs.map((l) => ({ ...l, farmName: '다른창이고침', updatedAt: new Date().toISOString() }))`);
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '다른 창에서' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '수정이 완료되었습니다' })).toHaveCount(0);
        await expect(page.locator('#farmName')).toHaveValue('이창이고침');
        expect((await compostStored(page))[0].farmName).toBe('다른창이고침');
    });

    test('다른 창이 접수한 뒤 이 창에서 선택 삭제해도 다른 창의 접수는 남는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1), compostRow(2)]);
        await otherWindowWrites(page, `return [...logs, { id: 'other-3', receptionNumber: '3', name: '다른창(가명)', sampleType: '가축분퇴비', isComplete: false }]`);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.deleteSample('c-1'));
        expect((await compostStored(page)).map((l) => l.id).sort()).toEqual(['c-2', 'other-3']);
    });
});

test.describe('퇴비 — 저장이 실패하면 성공 안내·입력 초기화를 하지 않는다', () => {
    test('1건 접수: 저장 공간이 부족하면 접수되지 않았다고 알리고 입력을 남긴다, 클라우드에도 보내지 않는다', async ({ page }) => {
        await openCompost(page);
        await fillCompost(page);
        await breakStorage(page, 'compostSampleLogs_');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible();
        await expect(page.locator('#registrationResultModal')).toBeHidden();
        await expect(page.locator('.toast').filter({ hasText: '등록되었습니다' })).toHaveCount(0);
        await expect(page.locator('#name')).toHaveValue('김농부(가명)');
        expect(await page.evaluate(() => /** @type {any} */ (window).compostManager.sampleLogs.length)).toBe(0);
        expect(await page.evaluate(() => /** @type {any} */ (window).__cloudCalls)).toBe(0);

        // 공간이 생기면 같은 입력으로 접수된다
        await page.evaluate(() => /** @type {any} */ (window).__restoreStorage());
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect(await compostStored(page)).toHaveLength(1);
    });

    test('수정: 저장 공간이 부족하면 수정하지 않았다고 알리고 메모리도 옛 값으로 둔다', async ({ page }) => {
        await openCompost(page, [compostRow(1)]);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.editSample('c-1'));
        await page.fill('#farmName', '이창이고침');
        await breakStorage(page, 'compostSampleLogs_');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '수정이 완료되었습니다' })).toHaveCount(0);
        await expect(page.locator('#farmName')).toHaveValue('이창이고침');
        expect(await page.evaluate(() => /** @type {any} */ (window).compostManager.sampleLogs[0].farmName)).toBe('농장1');
    });

    test('삭제: 저장 공간이 부족하면 삭제되었다고 하지 않고 목록에 남긴다', async ({ page }) => {
        await openCompost(page, [compostRow(1)]);
        await breakStorage(page, 'compostSampleLogs_');
        await page.evaluate(() => /** @type {any} */ (window).compostManager.deleteSample('c-1'));
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '삭제되었습니다' })).toHaveCount(0);
        expect(await page.evaluate(() => /** @type {any} */ (window).compostManager.sampleLogs.length)).toBe(1);
        expect(await page.evaluate(() => /** @type {any} */ (window).__cloudCalls)).toBe(0);
    });
});

// ---------------------------------------------------------------- 토양

const soilKey = `soilSampleLogs_${YEAR}`;
const soilStored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), soilKey);
function soilRow(id, rn, over = {}) {
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `토양${rn}(가명)`, phoneNumber: '010-0000-3250',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, gongikOrder: '1', gongikBaseYear: '',
        createdAt: `${YEAR}-03-01T00:00:00.000Z`, updatedAt: `${YEAR}-03-01T00:00:00.000Z`,
        parcels: [{ id: `p-${id}`, lotAddress: '내성리 5', isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 5', area: '100', cropsDisplay: '고추'
    }, over);
}

async function openSoil(page, seed = []) {
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.addInitScript(({ k, rows }) => {
        if (!sessionStorage.getItem('__seeded')) {
            sessionStorage.setItem('__seeded', '1');
            if (rows.length) localStorage.setItem(k, JSON.stringify(rows));
        }
    }, { k: soilKey, rows: seed });
    await page.goto('/soil/');
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), null, { timeout: 15000 });
}

async function fillSoil(page, name = '토양농부(가명)') {
    await page.fill('#name', name);
    await page.fill('#phoneNumber', '010-1234-5678');
    await page.locator('.lot-address-input').first().fill('내성리 123');
    await page.locator('.crop-direct-input').first().fill('고추');
    await page.locator('.area-direct-input').first().fill('500');
    await page.selectOption('#purpose', '일반재배');
}

test.describe('토양 — 다른 창의 저장분을 덮어쓰지 않는다', () => {
    test('다른 창이 접수한 뒤 이 창에서 접수해도 다른 창의 접수가 남는다', async ({ page, context }) => {
        await openSoil(page, [soilRow('s1', '1')]);
        const other = await context.newPage();
        await openSoil(other);
        await fillSoil(other, '다른창(가명)');
        await other.fill('#receptionNumber', '2');
        await other.click('#navSubmitBtn');
        await expect(other.locator('#registrationResultModal')).toBeVisible();

        await fillSoil(page);
        await page.fill('#receptionNumber', '3');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();

        const nums = (await soilStored(page)).map((l) => l.receptionNumber).sort();
        expect(nums).toEqual(['1', '2', '3']);
    });

    test('다른 창이 접수한 뒤 이 창에서 삭제해도 다른 창의 접수는 남고, 지운 것은 되살아나지 않는다', async ({ page, context }) => {
        await openSoil(page, [soilRow('s1', '1'), soilRow('s2', '2')]);
        const other = await context.newPage();
        await openSoil(other);
        await fillSoil(other, '다른창(가명)');
        await other.fill('#receptionNumber', '3');
        await other.click('#navSubmitBtn');
        await expect(other.locator('#registrationResultModal')).toBeVisible();

        await page.evaluate(() => /** @type {any} */ (window).soilManager.deleteSample('s1', '1'));
        const nums = (await soilStored(page)).map((l) => l.receptionNumber).sort();
        expect(nums).toEqual(['2', '3']);
    });

    test('다른 창이 지운 접수가 이 창의 완료 토글 저장으로 되살아나지 않는다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1'), soilRow('s2', '2')]);
        await page.evaluate((k) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]').filter((l) => l.id !== 's1');
            localStorage.setItem(k, JSON.stringify(logs));
        }, soilKey);
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).soilManager;
            const change = m.beginLogChange ? m.beginLogChange() : null;
            const log = m.sampleLogs.find((l) => l.id === 's2');
            log.isComplete = true;
            m.persistRecords([log], change);
        });
        expect((await soilStored(page)).map((l) => l.id)).toEqual(['s2']);
    });
});

test.describe('토양 — 저장이 실패하면 성공 안내·입력 초기화를 하지 않는다', () => {
    test('신규 접수: 저장 공간이 부족하면 접수되지 않았다고 알리고 입력을 남긴다', async ({ page }) => {
        await openSoil(page);
        await fillSoil(page);
        await breakStorage(page, 'soilSampleLogs_');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '접수되었습니다' })).toHaveCount(0);
        await expect(page.locator('#registrationResultModal')).toBeHidden();
        await expect(page.locator('#name')).toHaveValue('토양농부(가명)');
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.length)).toBe(0);
        expect(await page.evaluate(() => /** @type {any} */ (window).__cloudCalls)).toBe(0);
    });

    test('삭제: 저장 공간이 부족하면 삭제되었다고 하지 않고 목록에 남긴다, 클라우드에서도 지우지 않는다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1')]);
        await breakStorage(page, 'soilSampleLogs_');
        await page.evaluate(() => /** @type {any} */ (window).soilManager.deleteSample('s1', '1'));
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '삭제되었습니다' })).toHaveCount(0);
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.length)).toBe(1);
        expect(await page.evaluate(() => /** @type {any} */ (window).__cloudCalls)).toBe(0);
    });
});
