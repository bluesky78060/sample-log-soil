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

// ---------------------------------------------------------------- 2차 리뷰 (SLS-1-325 R2)

/** JSON 파일을 불러오며 「기존 데이터에 추가?」 확인창에서 취소(= 대체)를 고른다 */
async function loadJsonReplacing(page, rows) {
    await page.setInputFiles('#loadJsonInput', {
        name: 'synthetic.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ data: rows })),
    });
}

test.describe('JSON 「기존 데이터 대체」 — 다른 창의 새 접수를 조용히 남기지 않는다', () => {
    test('퇴비: 다른 창이 그새 접수했으면 대체하지 않고 알린다, 다시 고르면 대체된다', async ({ page }) => {
        page.on('dialog', (d) => d.dismiss().catch(() => {}));   // 확인창 취소 = 대체 (openCompost의 accept보다 먼저 걸린다)
        await stale(page);
        await openCompost(page, [compostRow(1)]);
        await otherWindowWrites(page, `return [...logs, { id: 'other-2', receptionNumber: '2', name: '다른창(가명)', sampleType: '가축분퇴비', isComplete: false }]`);

        await loadJsonReplacing(page, [compostRow(9)]);
        await expect(page.locator('.toast', { hasText: '대체하지 않았습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '데이터를 불러왔습니다' })).toHaveCount(0);
        expect((await compostStored(page)).map((l) => l.id).sort()).toEqual(['c-1', 'other-2']);

        await loadJsonReplacing(page, [compostRow(9)]);   // 최신 목록을 본 뒤 다시 대체
        await expect(page.locator('.toast', { hasText: '데이터를 불러왔습니다' }).first()).toBeVisible();
        expect((await compostStored(page)).map((l) => l.id)).toEqual(['c-9']);
    });

    test('토양: 다른 창이 그새 접수했으면 대체하지 않고 알린다', async ({ page }) => {
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await openSoil(page, [soilRow('s1', '1')]);
        await page.evaluate((k) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]');
            localStorage.setItem(k, JSON.stringify([...logs, { ...logs[0], id: 'other-2', receptionNumber: '2', groupId: 'G-o2' }]));
        }, soilKey);

        await loadJsonReplacing(page, [soilRow('s9', '9')]);
        await expect(page.locator('.toast', { hasText: '대체하지 않았습니다' }).first()).toBeVisible();
        expect((await soilStored(page)).map((l) => l.id).sort()).toEqual(['other-2', 's1']);
    });
});

test.describe('수정 폼 — 폼을 연 뒤 다른 창이 고친 값을 옛 값으로 덮지 않는다', () => {
    test('퇴비: 폼을 연 뒤 다른 창이 농장명을 고치고 이 창이 그걸 받아도, 이 창의 수정은 덮지 않고 알린다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1)]);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.editSample('c-1'));
        await otherWindowWrites(page, `return logs.map((l) => ({ ...l, farmName: '다른창이고침', updatedAt: new Date().toISOString() }))`);
        await page.evaluate(() => /** @type {any} */ (window).compostManager.refreshFromStorage());   // focus 갱신
        await page.fill('#name', '이창이고침(가명)');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '수정 폼을 연 뒤' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '수정이 완료되었습니다' })).toHaveCount(0);
        await expect(page.locator('#name')).toHaveValue('이창이고침(가명)');
        const [row] = await compostStored(page);
        expect(row.farmName).toBe('다른창이고침');
        expect(row.name).toBe('시드1(가명)');
    });

    test('퇴비: 이 창의 다른 작업(완료 토글)만 있었으면 수정은 저장된다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1)]);
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).compostManager;
            m.editSample('c-1');
            m.toggleComplete('c-1');
        });
        await page.fill('#name', '이창이고침(가명)');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '수정이 완료되었습니다' }).first()).toBeVisible();
        const [row] = await compostStored(page);
        expect(row.name).toBe('이창이고침(가명)');
        expect(row.isComplete).toBe(true);
    });

    test('토양 단건: 폼을 연 뒤 다른 창이 성명을 고치고 이 창이 다른 저장으로 그걸 받아도 덮지 않는다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1'), soilRow('s2', '2')]);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('s1'));
        await page.evaluate((k) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]').map((l) => l.id === 's1' ? { ...l, name: '다른창이름(가명)' } : l);
            localStorage.setItem(k, JSON.stringify(logs));
        }, soilKey);
        await page.evaluate(() => {   // 이 창의 다른 저장이 다른 창의 변경을 들인다
            const m = /** @type {any} */ (window).soilManager;
            const change = m.beginLogChange();
            m.sampleLogs.find((l) => l.id === 's2').isComplete = true;
            m.persistRecords([m.sampleLogs.find((l) => l.id === 's2')], change);
        });
        expect((await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.find((l) => l.id === 's1').name))).toBe('다른창이름(가명)');
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '수정 폼을 연 뒤' }).first()).toBeVisible();
        const s1 = (await soilStored(page)).find((l) => l.id === 's1');
        expect(s1.name).toBe('다른창이름(가명)');
        expect(s1.note).toBe('');
    });

    test('토양 그룹: 폼을 연 뒤 다른 창이 그룹의 한 건을 완료로 바꿨으면 그 값을 되돌리지 않는다', async ({ page }) => {
        const g = { groupId: 'G-1', totalParcels: 2 };
        await openSoil(page, [soilRow('g1', '1', { ...g, parcelIndex: 1 }), soilRow('g2', '2', { ...g, parcelIndex: 2,
            parcels: [{ id: 'p-g2', lotAddress: '내성리 6', isMountain: false, subLots: [], crops: [{ name: '배추', area: '50', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
            lotAddress: '내성리 6', area: '50', cropsDisplay: '배추' })]);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('g1'));
        await page.evaluate((k) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]').map((l) => l.id === 'g2' ? { ...l, isComplete: true } : l);
            localStorage.setItem(k, JSON.stringify(logs));
        }, soilKey);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.absorbStoredLogs());
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '수정 폼을 연 뒤' }).first()).toBeVisible();
        const g2 = (await soilStored(page)).find((l) => l.id === 'g2');
        expect(g2.isComplete).toBe(true);
    });
});

test.describe('수정 폼 — 결과를 옮기는 사이 다른 창이 지운 접수를 되살리지 않는다', () => {
    /** 결과 이동이 시작된 뒤(앞의 확인을 지난 뒤) 다른 창이 id를 지운다 */
    const deleteDuringMove = (page, id) => page.evaluate(([k, target]) => {
        const m = /** @type {any} */ (window).soilManager;
        const orig = m._moveResultsFor.bind(m);
        m._moveResultsFor = async (...args) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]').filter((l) => l.id !== target);
            localStorage.setItem(k, JSON.stringify(logs));
            return orig(...args);
        };
    }, [soilKey, id]);

    test('토양 단건: 저장하지 않고 알린다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1'), soilRow('s2', '2')]);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('s1'));
        await deleteDuringMove(page, 's1');
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '수정 폼을 연 뒤' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '수정이 완료되었습니다' })).toHaveCount(0);
        expect((await soilStored(page)).map((l) => l.id)).toEqual(['s2']);
    });

    test('토양 그룹: 지운 한 건을 되살리지 않는다', async ({ page }) => {
        const g = { groupId: 'G-1', totalParcels: 2 };
        await openSoil(page, [soilRow('g1', '1', { ...g, parcelIndex: 1 }), soilRow('g2', '2', { ...g, parcelIndex: 2,
            parcels: [{ id: 'p-g2', lotAddress: '내성리 6', isMountain: false, subLots: [], crops: [{ name: '배추', area: '50', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
            lotAddress: '내성리 6', area: '50', cropsDisplay: '배추' })]);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('g1'));
        await deleteDuringMove(page, 'g2');
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '수정 폼을 연 뒤' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '수정되었습니다' })).toHaveCount(0);
        const rows = await soilStored(page);
        expect(rows.map((l) => l.id)).toEqual(['g1']);
        expect(rows[0].note).toBe('');
    });
});

test.describe('JSON 「추가」 — 이미 있는 ID는 불러오지 않는다 (사본을 만들지 않는다)', () => {
    test('토양: 같은 ID·다른 내용은 불러오지 않고 건수와 접수번호를 알린다, 같은 내용은 건너뛴다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1'), soilRow('s2', '2')]);
        const [s1, s2] = await soilStored(page);
        await loadJsonReplacing(page, [{ ...s1, name: '다른대장(가명)' }, s2, soilRow('s3', '3')]);
        const toast = page.locator('.toast', { hasText: '불러오지 않았습니다' }).first();
        await expect(toast).toContainText('1건의 데이터를 불러왔습니다.');
        await expect(toast).toContainText('1건은 같은 접수가 이미 있고 내용이 달라 불러오지 않았습니다(접수번호 1)');
        const rows = await soilStored(page);
        expect(rows.map((l) => l.id).sort()).toEqual(['s1', 's2', 's3']);
        expect(rows.find((l) => l.id === 's1').name).toBe(s1.name);
    });

    test('퇴비: 같은 ID·다른 내용은 불러오지 않는다 — 같은 ID 두 건도, 새 ID 사본도 생기지 않는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1)]);
        const [c1] = await compostStored(page);
        await loadJsonReplacing(page, [{ ...c1, farmName: '다른대장농장' }]);
        await expect(page.locator('.toast', { hasText: '불러오지 않았습니다(접수번호 1)' }).first()).toBeVisible();
        const rows = await compostStored(page);
        expect(rows.map((l) => [l.id, l.farmName])).toEqual([['c-1', c1.farmName]]);
    });

    test('3차 리뷰 MAJOR 2 — 같은 백업을 두 번 추가해도 늘지 않고, 그룹·묶음 값도 바뀌지 않는다', async ({ page }) => {
        const rel = { groupId: 'G-x', sampleBundleId: 'B-x' };
        await openSoil(page, [soilRow('a', '1', rel)]);
        const [a] = await soilStored(page);
        const backup = [{ ...a, name: '다른대장(가명)' }, soilRow('n', '2', rel)];
        await loadJsonReplacing(page, backup);
        await expect(page.locator('.toast', { hasText: '1건의 데이터를 불러왔습니다.' }).first()).toBeVisible();
        const once = await soilStored(page);
        expect(once.map((l) => l.id).sort()).toEqual(['a', 'n']);

        await loadJsonReplacing(page, backup);
        await expect(page.locator('.toast', { hasText: '0건의 데이터를 불러왔습니다.' }).first()).toBeVisible();
        const twice = await soilStored(page);
        expect(twice.map((l) => l.id).sort()).toEqual(['a', 'n']);
        expect(twice.map((l) => [l.groupId, l.sampleBundleId])).toEqual([['G-x', 'B-x'], ['G-x', 'B-x']]);
        expect(twice.find((l) => l.id === 'a').name).toBe(a.name);
    });

    test('퇴비: 같은 백업을 두 번 추가해도 늘지 않는다 (액비 함께 접수 짝 포함)', async ({ page }) => {
        await stale(page);
        await openCompost(page, [compostRow(1, { pairId: 'P-1' }), compostRow(2, { pairId: 'P-1' })]);
        const backup = [...(await compostStored(page)), compostRow(3)];
        for (const expected of ['1건의 데이터를 불러왔습니다.', '0건의 데이터를 불러왔습니다.']) {
            await loadJsonReplacing(page, backup);
            await expect(page.locator('.toast', { hasText: expected }).first()).toBeVisible();
            const rows = await compostStored(page);
            expect(rows.map((l) => l.id).sort()).toEqual(['c-1', 'c-2', 'c-3']);
            expect(rows.filter((l) => l.pairId === 'P-1').map((l) => l.id).sort()).toEqual(['c-1', 'c-2']);
        }
    });

    test('토양: 내용 다른 같은 ID를 추가한 뒤 원본을 고쳐 저장하면 원본만 바뀐다 (그룹 수정으로 열리지 않는다)', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1', { sampleBundleId: 'B-1' }), soilRow('s2', '2', { sampleBundleId: 'B-1' })]);
        const [s1] = await soilStored(page);
        await loadJsonReplacing(page, [{ ...s1, name: '다른대장(가명)' }]);
        await expect(page.locator('.toast', { hasText: '불러오지 않았습니다' }).first()).toBeVisible();

        await page.evaluate(() => /** @type {any} */ (window).soilManager.editSample('s1'));
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '수정' }).first()).toBeVisible();
        const rows = await soilStored(page);
        expect(rows.map((l) => l.id).sort()).toEqual(['s1', 's2']);
        expect(rows.find((l) => l.id === 's1')).toMatchObject({ name: s1.name, receptionNumber: '1', note: '이창비고', groupId: s1.groupId, sampleBundleId: 'B-1' });
        expect(rows.find((l) => l.id === 's2')).toMatchObject({ sampleBundleId: 'B-1', note: '' });
    });

    test('3차 리뷰 MAJOR 3 — 내용 다른 같은 ID를 추가한 뒤 흙토람 결과 입력은 원본 행만 바꾼다', async ({ page }) => {
        await openSoil(page, [soilRow('s1', '1')]);
        const [s1] = await soilStored(page);
        await loadJsonReplacing(page, [{ ...s1, name: '다른대장(가명)' }, soilRow('s9', '9')]);
        await expect(page.locator('.toast', { hasText: '불러오지 않았습니다(접수번호 1)' }).first()).toBeVisible();
        await page.evaluate((y) => {
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify({ s1_0_c0: { pH: '6.5' } }));
            localStorage.setItem('heuktoram_year', y);
        }, YEAR);

        await page.goto('/heuktoram/');
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), null, { timeout: 15000 });
        const result = await page.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            const rows = m.allRows.map((r) => ({ key: r.key, id: r.log.id, number: r.log.receptionNumber }));
            // 원본이 아닌 모든 행에 pH 를 입력한다 — 「같은 본번 결과 연동」이 원본으로 번지는지 본다
            for (const r of rows.filter((x) => x.id !== 's1')) m.handleCellEdit(r.key, 'pH', '4.2');
            return { rows, results: m.testResults };
        });
        expect(result.rows.filter((r) => r.number === '1').map((r) => r.id)).toEqual(['s1']);
        expect(result.rows.map((r) => r.id).sort()).toEqual(['s1', 's9']);
        expect(result.results.s1_0_c0).toEqual({ pH: '6.5' });
        expect(result.results.s9_0_c0.pH).toBe('4.2');
    });
});

test.describe('ID 없는 옛 대장 — 두 창이 읽고 차례로 저장해도 중복·유실이 없다', () => {
    const noId = (row) => { const { id: _id, ...rest } = row; return rest; };
    const memoryIdOf = (page, mgr, number) => page.evaluate(([mgr, number]) =>
        /** @type {any} */ (window)[mgr].sampleLogs.find((l) => l.receptionNumber === number).id, [mgr, number]);

    test('퇴비: 읽기만으로는 저장소가 바뀌지 않고, 나중 창의 저장은 거부된 뒤 다시 하면 들어간다', async ({ page, context }) => {
        const seed = [noId(compostRow(1)), noId(compostRow(2))];
        await stale(page);
        await openCompost(page, seed);
        const other = await context.newPage();
        await stale(other);
        await openCompost(other);
        // 두 창 모두 읽었지만 아무도 쓰지 않았다
        expect(await compostStored(page)).toEqual(seed);
        expect(await memoryIdOf(page, 'compostManager', '1')).not.toBe(await memoryIdOf(other, 'compostManager', '1'));

        // 먼저 저장한 창: 그대로 저장되고 id가 들어간다
        await page.evaluate((id) => /** @type {any} */ (window).compostManager.toggleComplete(id), await memoryIdOf(page, 'compostManager', '1'));
        const afterFirst = await compostStored(page);
        expect(afterFirst.map((l) => [l.receptionNumber, l.isComplete])).toEqual([['1', true], ['2', false]]);
        expect(afterFirst.every((l) => typeof l.id === 'string' && l.id !== '')).toBe(true);

        // 나중 창: 거부되고(저장소 그대로) 먼저 저장한 창의 id로 다시 읽는다
        await other.evaluate((id) => /** @type {any} */ (window).compostManager.toggleComplete(id), await memoryIdOf(other, 'compostManager', '2'));
        await expect(other.locator('.toast', { hasText: '저장하지 않았습니다' }).first()).toBeVisible();
        expect(await compostStored(page)).toEqual(afterFirst);
        expect(await memoryIdOf(other, 'compostManager', '2')).toBe(afterFirst[1].id);

        // 다시 하면 들어간다 — 두 창의 변경이 모두 남고 두 건 그대로
        await other.evaluate((id) => /** @type {any} */ (window).compostManager.toggleComplete(id), afterFirst[1].id);
        const final = await compostStored(page);
        expect(final.map((l) => [l.id, l.receptionNumber, l.isComplete])).toEqual([
            [afterFirst[0].id, '1', true], [afterFirst[1].id, '2', true]]);
    });

    test('토양: 두 창이 차례로 새 접수를 넣어도 옛 접수는 한 건씩, 새 접수는 모두 남는다', async ({ page, context }) => {
        const seed = [noId(soilRow('x1', '1')), noId(soilRow('x2', '2'))];
        await openSoil(page, seed);
        const other = await context.newPage();
        await openSoil(other);
        expect(await soilStored(page)).toEqual(seed);

        await fillSoil(page, '첫창(가명)');
        await page.fill('#receptionNumber', '3');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();

        await fillSoil(other, '둘째창(가명)');
        await other.fill('#receptionNumber', '4');
        await other.click('#navSubmitBtn');
        await expect(other.locator('#registrationResultModal')).toBeVisible();

        const rows = await soilStored(page);
        expect(rows.map((l) => l.receptionNumber).sort()).toEqual(['1', '2', '3', '4']);
        expect(new Set(rows.map((l) => l.id)).size).toBe(4);
        expect(rows.every((l) => typeof l.id === 'string' && l.id !== '')).toBe(true);
        // 두 창의 메모리도 같은 id를 본다 — 다음 저장이 두 건을 만들지 않는다
        const idsIn = (p) => p.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.map((l) => l.id).sort());
        await page.evaluate(() => /** @type {any} */ (window).soilManager.absorbStoredLogs({ requireBase: true }));
        expect(await idsIn(page)).toEqual(rows.map((l) => l.id).sort());
        expect(await idsIn(other)).toEqual(rows.map((l) => l.id).sort());
    });

    test('토양: 나중 창의 삭제는 거부되고, 다시 읽은 뒤 지우면 한 건만 지워진다', async ({ page, context }) => {
        const seed = [noId(soilRow('x1', '1')), noId(soilRow('x2', '2'))];
        await openSoil(page, seed);
        const other = await context.newPage();
        await openSoil(other);

        await fillSoil(page, '첫창(가명)');
        await page.fill('#receptionNumber', '3');
        await page.click('#navSubmitBtn');
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const afterFirst = await soilStored(page);

        await other.evaluate((id) => /** @type {any} */ (window).soilManager.deleteSample(id, '2'), await memoryIdOf(other, 'soilManager', '2'));
        await expect(other.locator('.toast', { hasText: '저장하지 않았습니다' }).first()).toBeVisible();
        await expect(other.locator('.toast').filter({ hasText: '삭제되었습니다' })).toHaveCount(0);
        expect(await soilStored(page)).toEqual(afterFirst);

        await other.evaluate((id) => /** @type {any} */ (window).soilManager.deleteSample(id, '2'), await memoryIdOf(other, 'soilManager', '2'));
        expect((await soilStored(page)).map((l) => l.receptionNumber).sort()).toEqual(['1', '3']);
    });

    // 다시 읽으면 이 창이 붙였던 id가 사라진다 — 고치던 접수를 「삭제됐다」고 안내하면 사용자가 다시 접수해 두 건을 만든다
    test('퇴비: 수정 폼을 연 채 다른 창이 먼저 저장하면 수정은 저장되지 않고, 삭제됐다고 단정하지 않는다', async ({ page }) => {
        await stale(page);
        await openCompost(page, [noId(compostRow(1)), noId(compostRow(2))]);
        await page.evaluate((id) => /** @type {any} */ (window).compostManager.editSample(id), await memoryIdOf(page, 'compostManager', '1'));
        await otherWindowWrites(page, `return logs.map((l, i) => ({ ...l, id: 'other-' + i, isComplete: i === 1 }))`);
        const afterOther = await compostStored(page);
        await page.fill('#name', '이창이고침(가명)');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '대장에서 찾을 수 없습니다' }).first()).toBeVisible();
        await expect(page.locator('.toast').filter({ hasText: '삭제된 항목' })).toHaveCount(0);
        await expect(page.locator('.toast').filter({ hasText: '수정이 완료되었습니다' })).toHaveCount(0);
        expect(await compostStored(page)).toEqual(afterOther);

        // 다시 읽은 목록에서 열어 고치면 그 한 건만 바뀐다
        await page.evaluate(() => /** @type {any} */ (window).compostManager.editSample('other-0'));
        await page.fill('#name', '이창이고침(가명)');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '수정이 완료되었습니다' }).first()).toBeVisible();
        expect((await compostStored(page)).map((l) => [l.id, l.name, l.isComplete])).toEqual([
            ['other-0', '이창이고침(가명)', false], ['other-1', '시드2(가명)', true]]);
    });

    test('토양: 수정 폼을 연 채 다른 창이 먼저 저장하면 수정은 저장되지 않고 대장은 그대로다', async ({ page }) => {
        await openSoil(page, [noId(soilRow('x1', '1')), noId(soilRow('x2', '2'))]);
        await page.evaluate((id) => /** @type {any} */ (window).soilManager.editSample(id), await memoryIdOf(page, 'soilManager', '1'));
        await page.evaluate((k) => {
            const logs = JSON.parse(localStorage.getItem(k) || '[]').map((l, i) => ({ ...l, id: `other-${i}`, isComplete: i === 1 }));
            localStorage.setItem(k, JSON.stringify(logs));
        }, soilKey);
        const afterOther = await soilStored(page);
        await page.fill('#note', '이창비고');
        await page.click('#navSubmitBtn');

        await expect(page.locator('.toast', { hasText: '대장에서 찾을 수 없습니다' }).first()).toBeVisible();
        await expect(page.locator('#registrationResultModal')).toBeHidden();
        expect(await soilStored(page)).toEqual(afterOther);
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs.map((l) => l.id))).toEqual(['other-0', 'other-1']);
    });

    // 옛 접수가 있다고 병합 캐시를 건너뛰면, 서버 삭제를 확인한 접수가 저장 전 오프라인 재읽기에서 되살아나 다시 올라간다.
    // 클라우드는 가짜 객체다 — 서버 응답만 꾸미고 올리기는 세기만 한다.
    test('퇴비: 클라우드 병합 결과를 저장소에 남긴다(옛 접수는 ID 없는 그대로) — 지워진 접수는 오프라인으로 다시 읽어도 되살아나지 않는다', async ({ page }) => {
        const synced = { syncedAt: `${YEAR}-03-02T00:00:00.000Z` };
        const L = noId(compostRow(1));
        const D = compostRow(7, synced);   // 올린 적 있는데 서버에서 지워진 접수
        const C = compostRow(5, synced);   // 서버에 있는 접수
        await stale(page);
        await openCompost(page, [L, D]);
        const load = (fromCache) => page.evaluate(async ({ C, fromCache, YEAR }) => {
            const w = /** @type {any} */ (window);
            const m = w.compostManager;
            w.__uploaded = w.__uploaded || [];
            w.firebaseConfig = { isEnabled: () => true };
            w.firestoreDb = {
                isEnabled: () => true,
                batchSave: async (_type, _year, docs) => { w.__uploaded.push(...docs.map((d) => String(d.id))); return true; },
                save: async (_type, _year, id) => { w.__uploaded.push(String(id)); return true; },
                delete: async () => true,
            };
            m._firebaseCache.clear();   // 메모리 캐시 만료
            m.loadFromFirebase = async () => ({ data: [C], fromCache });
            await m.loadYearData(YEAR);
            return { memory: m.sampleLogs.map((l) => l.receptionNumber), uploaded: w.__uploaded };
        }, { C, fromCache, YEAR });

        expect((await load(false)).memory).toEqual(['1', '5']);
        expect(await compostStored(page)).toEqual([L, C]);

        const offline = await load(true);   // 저장하지 않은 채 오프라인(삭제 보류 읽기)
        expect(offline.memory).toEqual(['1', '5']);
        expect(offline.uploaded).toEqual([]);
        expect(await compostStored(page)).toEqual([L, C]);

        // 첫 저장: 옛 접수는 한 건으로 id를 받고, 그때 올라간다
        await page.evaluate((id) => /** @type {any} */ (window).compostManager.toggleComplete(id), await memoryIdOf(page, 'compostManager', '1'));
        const final = await compostStored(page);
        expect(final.map((l) => [l.receptionNumber, l.isComplete])).toEqual([['1', true], ['5', false]]);
        expect(final.every((l) => typeof l.id === 'string' && l.id !== '')).toBe(true);
    });
});
