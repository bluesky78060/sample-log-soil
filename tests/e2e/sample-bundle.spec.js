// @ts-check
// SLS-1-312: 지번별 번호 + 「한 시료 묶음」 (sample-log-electron SAMPL-1-200 이식)
//
// 데이터 손실 위험(다른 시료에 결과가 들어감)이 있는 변경이라 진짜 화면 경로를 탄다:
// 등록 버튼·수정 버튼·삭제 확인창·완료 버튼·엑셀 내보내기·접수대장 가져오기.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test');

const EXPECTED_VERSION = require('../../package.json').version;
const YEAR = new Date().getFullYear();

/** @param {import('@playwright/test').Page} page @param {Array<Object>} [seed] */
async function openSoil(page, seed) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs }) => {
        localStorage.clear();
        if (logs) localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
    }, { y: YEAR, logs: seed || null });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager) && !!(/** @type {any} */ (window).SampleBundle),
        { timeout: 15000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).APP_VERSION),
        'docs/의 APP_VERSION이 package.json과 다르다 — `npm run build`를 잊었다').toBe(EXPECTED_VERSION);
}

/** 접수 레코드 시드 (필지 1개·작물 1개) */
function seedRec(id, rn, over = {}) {
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: '묶음테스트', phoneNumber: '010-0000-2000',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: 'G-200', sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        parcels: [{ id: `z-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: `내성리 ${rn}`, area: '100', cropsDisplay: '고추'
    }, over);
}

/** 접수 공통칸 + 필지 n개 (주소·작물) */
async function fillReception(page, lots) {
    await page.evaluate(() => {
        const set = (id, v) => {
            const el = /** @type {any} */ (document.getElementById(id));
            if (el) { el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
        };
        set('receptionMethod', '방문');
        set('name', '묶음접수');
        set('phoneNumber', '010-1234-5678');
        set('date', `${new Date().getFullYear()}-08-20`);
        const purpose = /** @type {any} */ (document.getElementById('purpose'));
        if (purpose && purpose.options.length > 1) {
            purpose.selectedIndex = 1;
            purpose.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });
    for (let i = 0; i < lots.length; i++) {
        if (i > 0) await page.click('#addParcelBtn');
        await page.locator('.lot-address-input').nth(i).fill(lots[i]);
        await page.locator('.crop-direct-input').nth(i).fill('고추');
        await page.locator('.area-direct-input').nth(i).fill('100');
    }
}

const savedLogs = (page) => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
    .map((l) => ({ id: l.id, rn: l.receptionNumber, b: l.sampleBundleId, has: 'sampleBundleId' in l, g: l.groupId, done: !!l.isComplete }))
    .sort((a, b) => a.rn.localeCompare(b.rn, undefined, { numeric: true })));

test.describe('접수 화면 — 묶음 선택 (SLS-1-312)', () => {
    test('새 접수에는 하위필지 칸이 없고, 묶음 선택은 필지가 2개 이상일 때만 보인다', async ({ page }) => {
        await openSoil(page);
        await expect(page.locator('.sub-lot-input')).toHaveCount(0);
        await expect(page.locator('#sampleBundleBox')).toBeHidden();
        await page.click('#addParcelBtn');
        await expect(page.locator('#sampleBundleBox')).toBeVisible();
        await expect(page.locator('input[name="sampleBundleMode"][value="separate"]')).toBeChecked();
        await expect(page.locator('.parcel-bundle-select').first()).toBeHidden();
        await page.check('input[name="sampleBundleMode"][value="bundle"]');
        await expect(page.locator('.parcel-bundle-select').first()).toBeVisible();
        // 필지를 1개로 줄이면 선택이 사라지고 묶음도 풀린다
        await page.locator('.btn-remove-parcel').nth(1).click();
        await expect(page.locator('#sampleBundleBox')).toBeHidden();
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.bundleMode)).toBe('separate');
    });

    test('기본값(지번마다 다른 시료)으로 등록하면 sampleBundleId는 빈 값으로 명시 저장된다', async ({ page }) => {
        await openSoil(page);
        await fillReception(page, ['내성리 1', '내성리 2']);
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).length, { timeout: 15000 }).toBe(2);
        const logs = await savedLogs(page);
        expect(logs.every((l) => l.has && l.b === ''), JSON.stringify(logs)).toBe(true);
    });

    test('한 접수에 묶음 2개 — 묶음마다 다른 id, 묶음 없는 지번은 빈 값', async ({ page }) => {
        await openSoil(page);
        await fillReception(page, ['내성리 1', '내성리 2', '내성리 3', '내성리 4', '내성리 5']);
        await page.check('input[name="sampleBundleMode"][value="bundle"]');
        const ids = await page.evaluate(() => /** @type {any} */ (window).soilManager.parcels.map((p) => p.id));
        const choose = [1, 1, 2, 2, 0];
        for (let i = 0; i < ids.length; i++) {
            await page.locator(`#parcel-bundle-${ids[i]}`).selectOption(String(choose[i]));
        }
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).length, { timeout: 15000 }).toBe(5);
        const logs = await savedLogs(page);
        const dump = JSON.stringify(logs);
        expect(logs[0].b, dump).not.toBe('');
        expect(logs[0].b, dump).toBe(logs[1].b);
        expect(logs[2].b, dump).toBe(logs[3].b);
        expect(logs[2].b, `🚨 묶음 1과 묶음 2가 같은 id: ${dump}`).not.toBe(logs[0].b);
        expect(logs[4].b, dump).toBe('');
        expect(new Set(logs.map((l) => l.g)).size, '한 접수는 groupId 하나').toBe(1);

        // 등록 결과 창에도 묶음이 보인다 (지번 4개에 표시)
        await expect(page.locator('#registrationResultModal .bundle-badge')).toHaveCount(4);
        await page.evaluate(() => /** @type {any} */ (window).soilManager.closeRegistrationResultModal());

        // 목록 표시
        await page.click('.nav-btn[data-view="list"]');
        const firstRn = logs[0].rn;
        const label = `묶음 ${firstRn}~${Number(firstRn) + 1}`;
        await expect(page.locator('#logTableBody .bundle-badge', { hasText: label })).toHaveCount(2);
        await expect(page.locator('#logTableBody .bundle-badge')).toHaveCount(4);
    });

    test('지번이 1개뿐인 묶음은 저장을 막는다', async ({ page }) => {
        await openSoil(page);
        await fillReception(page, ['내성리 1', '내성리 2', '내성리 3']);
        await page.check('input[name="sampleBundleMode"][value="bundle"]');
        const ids = await page.evaluate(() => /** @type {any} */ (window).soilManager.parcels.map((p) => p.id));
        await page.locator(`#parcel-bundle-${ids[2]}`).selectOption('2');
        await page.click('#navSubmitBtn');
        await expect(page.locator('.toast', { hasText: '묶음 2에 지번이 1개뿐' }).first()).toBeVisible();
        expect((await savedLogs(page)).length).toBe(0);
    });
});

test.describe('그룹 수정 — 묶음 복원·변경 (SLS-1-312)', () => {
    const seed = () => [
        seedRec('a', '5', { sampleBundleId: 'B1', parcelIndex: 1, totalParcels: 4 }),
        seedRec('b', '6', { sampleBundleId: 'B1', parcelIndex: 2, totalParcels: 4 }),
        seedRec('c', '7', { sampleBundleId: 'B2', parcelIndex: 3, totalParcels: 4 }),
        seedRec('d', '8', { sampleBundleId: 'B2', parcelIndex: 4, totalParcels: 4 }),
    ];

    test('수정을 열면 저장된 묶음이 보이고, 그대로 저장하면 id가 유지된다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await expect(page.locator('input[name="sampleBundleMode"][value="bundle"]')).toBeChecked();
        const values = await page.locator('.parcel-bundle-select').evaluateAll((els) => els.map((e) => /** @type {any} */ (e).value));
        expect(values).toEqual(['1', '1', '2', '2']);
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => l.b).join(','), { timeout: 15000 })
            .toBe('B1,B1,B2,B2');
    });

    test('🚨 결함 c: 지번을 하나만 남기고 저장하면 묶음이 풀린다 (화면과 저장값 일치)', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { sampleBundleId: 'B', parcelIndex: 1, totalParcels: 2 }),
            seedRec('b', '6', { sampleBundleId: 'B', parcelIndex: 2, totalParcels: 2 }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.locator('.btn-remove-parcel').nth(1).click();
        await expect(page.locator('#sampleBundleBox')).toBeHidden();
        expect(await page.evaluate(() => /** @type {any} */ (window).soilManager.bundleMode)).toBe('separate');
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => `${l.id}:${l.has}:${l.b}`).join(','), { timeout: 15000 })
            .toBe('a:true:');
    });

    // electron과 다르다: 지운 지번 때문에 접수 밖 x 하나만 남은 묶음 B도 푼다 — 삭제 경로들과 같은 규칙
    test('🚨 결함 c: 지운 묶음만 접수 밖으로 이어져도 남은 지번의 묶음은 풀리고, 홀로 남은 바깥 번호도 풀린다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { sampleBundleId: 'A', parcelIndex: 1, totalParcels: 4 }),
            seedRec('b', '6', { sampleBundleId: 'A', parcelIndex: 2, totalParcels: 4 }),
            seedRec('c', '7', { sampleBundleId: 'B', parcelIndex: 3, totalParcels: 4 }),
            seedRec('d', '8', { sampleBundleId: 'B', parcelIndex: 4, totalParcels: 4 }),
            seedRec('x', '20', { groupId: 'G-OTHER', sampleBundleId: 'B' }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        for (let i = 0; i < 3; i++) await page.locator('.btn-remove-parcel').nth(1).click();
        await expect(page.locator('.parcel-card')).toHaveCount(1);
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => `${l.id}:${l.b}`).join(','), { timeout: 15000 })
            .toBe('a:,x:');
    });

    test('남은 지번의 묶음이 접수 밖으로 이어지면 그 id는 잇는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { sampleBundleId: 'A', parcelIndex: 1, totalParcels: 2 }),
            seedRec('b', '6', { sampleBundleId: 'A', parcelIndex: 2, totalParcels: 2 }),
            seedRec('y', '20', { groupId: 'G-OTHER', sampleBundleId: 'A' }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.locator('.btn-remove-parcel').nth(1).click();
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => `${l.id}:${l.b}`).join(','), { timeout: 15000 })
            .toBe('a:A,y:A');
    });

    test('🚨 앞 지번을 지워도 뒤 지번은 자기 id(=검정결과 키)를 잇는다 — 지운 지번의 결과가 묶음으로 퍼지지 않는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { parcelIndex: 1, totalParcels: 3 }),
            seedRec('b', '6', { sampleBundleId: 'X', parcelIndex: 2, totalParcels: 3 }),
            seedRec('c', '7', { sampleBundleId: 'X', parcelIndex: 3, totalParcels: 3 }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-edit').click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await expect(page.locator('.parcel-card')).toHaveCount(3);
        await page.locator('.btn-remove-parcel').nth(0).click();
        await expect(page.locator('.parcel-card')).toHaveCount(2);
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => `${l.id}:${l.rn}:${l.b}`).join(','), { timeout: 15000 })
            .toBe('b:6:X,c:7:X'); // 남은 필지는 자기 번호를 유지한다 (SLS-1-332)
    });

    test('🚨 기존 지번을 모두 지우고 새 지번만 남겨도 옛 id(=검정결과 키)를 넘겨받지 않는다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { parcelIndex: 1, totalParcels: 2 }),
            seedRec('b', '6', { parcelIndex: 2, totalParcels: 2 }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        for (const i of [2, 3]) {
            await page.click('#addParcelBtn');
            await page.locator('.lot-address-input').nth(i).fill(`오록리 ${i}`);
            await page.locator('.crop-direct-input').nth(i).fill('콩');
            await page.locator('.area-direct-input').nth(i).fill('100');
        }
        await page.locator('.btn-remove-parcel').nth(0).click();
        await page.locator('.btn-remove-parcel').nth(0).click();
        await expect(page.locator('.parcel-card')).toHaveCount(2);
        await page.click('#navSubmitBtn');
        // 새 필지는 지운 번호를 다시 쓰지 않는다(SLS-1-332) — 수정 저장(비동기, SLS-1-314)이 끝난 뒤에 읽는다
        await expect.poll(async () => page.evaluate(() => !(/** @type {any} */ (window).soilManager.editingGroupId)), { timeout: 15000 }).toBe(true);
        await expect.poll(async () => (await savedLogs(page)).map((l) => l.rn).join(','), { timeout: 15000 }).toBe('7,8');
        const ids = (await savedLogs(page)).map((l) => l.id);
        expect(ids).not.toContain('a');
        expect(ids).not.toContain('b');
    });

    test('🚨 그룹 수정을 저장하지 않고 단건 수정을 열어 저장해도 그 그룹은 그대로다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, [
            seedRec('a', '5', { parcelIndex: 1, totalParcels: 2 }),
            seedRec('b', '6', { parcelIndex: 2, totalParcels: 2 }),
            seedRec('x', '9', { groupId: 'G-X', name: '단건' }),
        ]);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').click();
        await expect(page.locator('.parcel-card')).toHaveCount(2);
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="x"] .btn-edit').click();
        await expect(page.locator('.parcel-card')).toHaveCount(1);
        await page.fill('#name', '단건수정');
        await page.click('#navSubmitBtn');
        await expect.poll(async () => page.evaluate(() => /** @type {any} */ (window).soilManager.sampleLogs
            .map((l) => `${l.id}:${l.receptionNumber}:${l.name}`).sort().join(',')), { timeout: 15000 })
            .toBe('a:5:묶음테스트,b:6:묶음테스트,x:9:단건수정');
    });

    test('🚨 묶음 필드가 없는 옛 레코드도 클라우드에는 빈 값으로 올려 옛 묶음 id를 지운다 (merge 저장)', async ({ page }) => {
        const legacy = seedRec('a', '5');
        delete legacy.sampleBundleId;
        await openSoil(page, [legacy, seedRec('b', '6', { sampleBundleId: 'K' })]);
        const out = await page.evaluate(async () => {
            const w = /** @type {any} */ (window);
            const sent = { save: [], batch: [] };
            w.firestoreDb = {
                isEnabled: () => true,
                save: async (_t, _y, _id, log) => { sent.save.push(log); return true; },
                batchSave: async (_t, _y, arr) => { sent.batch.push(...arr); return true; }
            };
            const m = w.soilManager;
            m.firebaseSaveRecords(m.sampleLogs);
            await m.firebaseBatchSync();
            const pick = (arr) => arr.map((l) => `${l.id}:${'sampleBundleId' in l}:${l.sampleBundleId}`).sort().join(',');
            return { save: pick(sent.save), batch: pick(sent.batch),
                local: 'sampleBundleId' in m.sampleLogs.find((l) => l.id === 'a') };
        });
        expect(out.save).toBe('a:true:,b:true:K');
        expect(out.batch).toBe('a:true:,b:true:K');
        expect(out.local).toBe(false); // 화면의 레코드는 그대로 두고 올리는 사본만 채운다
    });

    test('「지번마다 다른 시료」로 바꿔 저장하면 묶음이 모두 풀린다(빈 값)', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody .btn-edit').first().click();
        await page.waitForSelector('.parcel-card', { state: 'visible' });
        await page.check('input[name="sampleBundleMode"][value="separate"]');
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await savedLogs(page)).map((l) => `${l.has}:${l.b}`).join(','), { timeout: 15000 })
            .toBe('true:,true:,true:,true:');
    });
});

test.describe('목록 — 완료·삭제 (SLS-1-312)', () => {
    const seed = () => [
        seedRec('a', '5', { sampleBundleId: 'B1', parcelIndex: 1, totalParcels: 5 }),
        seedRec('b', '6', { sampleBundleId: 'B1', parcelIndex: 2, totalParcels: 5 }),
        seedRec('c', '7', { sampleBundleId: 'B1', parcelIndex: 3, totalParcels: 5 }),
        seedRec('d', '8', { sampleBundleId: 'B2', parcelIndex: 4, totalParcels: 5 }),
        seedRec('e', '9', { sampleBundleId: 'B2', parcelIndex: 5, totalParcels: 5 }),
    ];

    test('완료는 묶음 단위 — 같은 접수의 다른 묶음은 그대로', async ({ page }) => {
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-complete').click();
        const logs = await savedLogs(page);
        expect(logs.map((l) => `${l.rn}:${l.done}`)).toEqual(['5:true', '6:true', '7:true', '8:false', '9:false']);
    });

    test('대표 삭제: 경고 후 이 번호만 지우면 다음 번호가 대표가 된다', async ({ page }) => {
        const messages = [];
        let n = 0;
        page.on('dialog', (d) => { messages.push(d.message()); n++ === 0 ? d.dismiss() : d.accept(); });
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="a"] .btn-delete').click();
        await expect.poll(async () => (await savedLogs(page)).length).toBe(4);
        expect(messages[0]).toContain('묶음 5~7 전체 삭제');
        expect(messages.join('\n'), '번호 뒤에 을/를을 붙이지 않는다').not.toMatch(/\d번?[을를]/);
        expect(messages[1]).toContain('5번은 이 묶음의 대표번호입니다. 지우면 6번이 대표가 됩니다');
        const logs = await savedLogs(page);
        expect(logs.map((l) => `${l.rn}:${l.b}`)).toEqual(['6:B1', '7:B1', '8:B2', '9:B2']);
    });

    test('묶음 전체 삭제는 그 묶음만 지운다 (같은 접수의 다른 묶음은 남는다)', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="d"] .btn-delete').click();
        await expect.poll(async () => (await savedLogs(page)).map((l) => l.rn).join(',')).toBe('5,6,7');
    });

    test('하나만 남으면 묶음이 풀린다', async ({ page }) => {
        const messages = [];
        let n = 0;
        page.on('dialog', (d) => { messages.push(d.message()); n++ === 0 ? d.dismiss() : d.accept(); });
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="e"] .btn-delete').click();
        await expect.poll(async () => (await savedLogs(page)).length).toBe(4);
        expect(messages[1]).toContain('묶음이 풀립니다');
        const d = (await savedLogs(page)).find((l) => l.id === 'd');
        expect(d && d.b).toBe('');
    });

    test('선택 삭제로 하나만 남아도 묶음이 풀린다', async ({ page }) => {
        page.on('dialog', (d) => d.accept());
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="e"] .row-checkbox').check();
        await page.click('#btnBulkDelete');
        await expect.poll(async () => (await savedLogs(page)).length).toBe(4);
        const logs = await savedLogs(page);
        expect(logs.map((l) => `${l.rn}:${l.b}`)).toEqual(['5:B1', '6:B1', '7:B1', '8:']);
    });

    test('취소 두 번이면 아무것도 지우지 않는다', async ({ page }) => {
        page.on('dialog', (d) => d.dismiss());
        await openSoil(page, seed());
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-delete').click();
        await page.waitForTimeout(300);
        expect((await savedLogs(page)).length).toBe(5);
    });
});

test.describe('접수대장 엑셀 — 「묶음」 열 왕복 (SLS-1-312)', () => {
    test('내보낸 대장을 다시 가져오면 묶음 2개가 각각 되살아나고 섞이지 않는다', async ({ page }) => {
        await openSoil(page, [
            seedRec('a', '5', { sampleBundleId: 'B1', parcelIndex: 1, totalParcels: 5 }),
            seedRec('b', '6', { sampleBundleId: 'B1', parcelIndex: 2, totalParcels: 5 }),
            seedRec('c', '7', { sampleBundleId: 'B2', parcelIndex: 3, totalParcels: 5 }),
            seedRec('d', '8', { sampleBundleId: 'B2', parcelIndex: 4, totalParcels: 5 }),
            seedRec('e', '9', { parcelIndex: 5, totalParcels: 5 }),
        ]);
        const exported = await page.evaluate(() => {
            const W = /** @type {any} */ (window);
            /** @type {any} */ let captured = null;
            const realJson = W.XLSX.utils.json_to_sheet;
            W.XLSX.utils.json_to_sheet = function (data) { captured = data; return realJson.apply(this, arguments); };
            W.XLSX.writeFile = function () {};
            W.soilManager.exportToExcel();
            return /** @type {Array<Record<string, any>>} */ (captured || []);
        });
        expect(exported.map((r) => `${r['접수번호']}:${r['묶음']}`)).toEqual(['5:5~6', '6:5~6', '7:7~8', '8:7~8', '9:']);

        // 같은 해에 다시 가져온다 — 기존을 지우고 대장만으로 복원
        const restored = await page.evaluate((rows) => {
            const W = /** @type {any} */ (window);
            W.soilManager.sampleLogs = [];
            W.soilManager.saveLogs();
            const headers = Object.keys(rows[0]);
            const aoa = rows.map((r) => headers.map((h) => String(r[h] ?? '')));
            const imp = W.SoilResultImporter;
            imp._ensureBuilt();
            const mapping = imp._fns.computeAutoMapping(headers);
            imp._state.preview = imp._fns.computePreview({ rows: aoa, mapping, logs: [] });
            imp._state.cloudChecked = true;
            imp._commit();
            return W.soilManager.sampleLogs.map((l) => ({ rn: l.receptionNumber, b: l.sampleBundleId, g: l.groupId, pi: l.parcelIndex }))
                .sort((a, b) => Number(a.rn) - Number(b.rn));
        }, exported);
        const dump = JSON.stringify(restored);
        expect(restored.length, dump).toBe(5);
        const [r5, r6, r7, r8, r9] = restored;
        expect(r5.b, dump).not.toBe('');
        expect(r5.b, dump).toBe(r6.b);
        expect(r7.b, dump).toBe(r8.b);
        expect(r7.b, `🚨 두 묶음이 섞였다: ${dump}`).not.toBe(r5.b);
        expect(r9.b, dump).toBe('');
        expect(r5.g, '묶음은 한 접수(groupId) 안').toBe(r6.g);
        expect([r5.pi, r6.pi], '그룹 수정이 두 번호를 한 카드로 합치지 않게').toEqual([1, 2]);
    });
});

test.describe('흙토람 결과 입력 — 실제 화면에서 묶음 복사 (SLS-1-312)', () => {
    test('묶음 1에 입력한 값이 묶음 2·groupId만 같은 번호로 넘어가지 않는다', async ({ page }) => {
        await openSoil(page, [
            seedRec('a', '5', { sampleBundleId: 'B1' }), seedRec('b', '6', { sampleBundleId: 'B1' }),
            seedRec('c', '7', { sampleBundleId: 'B2' }), seedRec('d', '8', { sampleBundleId: 'B2' }),
            seedRec('e', '9'),
        ]);
        await page.goto('/heuktoram/');
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), { timeout: 15000 });
        const cell = page.locator('#tableBody tr').nth(1).locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('6.2');
        await cell.press('Tab');
        const ph = await page.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager;
            return m.allRows.map((r) => `${r.log.receptionNumber}:${(m.testResults[r.key] || {}).pH || ''}`);
        });
        expect(ph).toEqual(['5:6.2', '6:6.2', '7:', '8:', '9:']);
    });
});

test.describe('흙토람 — electron 리뷰 결함 a·b 재현 (SLS-1-312)', () => {
    /** @param {import('@playwright/test').Page} page @param {Array<Object>} logs @param {Object} results @param {Array<string>|null} selected */
    async function openHeuktoram(page, logs, results, selected) {
        await openSoil(page, logs);
        await page.evaluate(({ y, r, sel }) => {
            localStorage.setItem(`soilTestResults_${y}`, JSON.stringify(r));
            localStorage.setItem('heuktoram_year', String(y));
            if (sel) localStorage.setItem('heuktoram_selected_ids', JSON.stringify(sel));
        }, { y: YEAR, r: results, sel: selected });
        await page.goto('/heuktoram/');
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), { timeout: 15000 });
    }
    const stored = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilTestResults_${y}`) || '{}'), YEAR);

    test('a만 골라 연 화면에서 입력해도 고르지 않은 동명이번호(다른 묶음)는 그대로다', async ({ page }) => {
        await openHeuktoram(page, [
            seedRec('a', '5', { groupId: 'G1', sampleBundleId: 'B1' }), seedRec('b', '6', { groupId: 'G1', sampleBundleId: 'B1' }),
            seedRec('x', '5', { groupId: 'G2', sampleBundleId: 'B2' }), seedRec('y', '9', { groupId: 'G2', sampleBundleId: 'B2' }),
        ], { x_0_c0: { pH: '7.5' }, y_0_c0: { pH: '7.5' } }, ['a']);
        await expect(page.locator('#tableBody tr')).toHaveCount(1);
        const cell = page.locator('#tableBody tr').first().locator('[data-field="pH"]');
        await cell.click();
        await cell.fill('5.5');
        await cell.press('Tab');
        await expect.poll(async () => (await stored(page)).b_0_c0?.pH).toBe('5.5');
        const r = await stored(page);
        expect([r.a_0_c0?.pH, r.b_0_c0?.pH, r.x_0_c0?.pH, r.y_0_c0?.pH], JSON.stringify(r)).toEqual(['5.5', '5.5', '7.5', '7.5']);
    });

    test('경지구분이 섞인 같은 묶음 id는 열기만 해서 채우지 않고 알린다', async ({ page }) => {
        await openHeuktoram(page, [
            seedRec('a', '5', { sampleBundleId: 'B' }),
            seedRec('b', '6', { sampleBundleId: 'B', landClass1: '공익직불제' }),
        ], { a_0_c0: { pH: '6.2' } }, null);
        await expect(page.locator('.toast', { hasText: '경지구분' }).first()).toBeVisible();
        const r = await stored(page);
        expect(r.b_0_c0?.pH, JSON.stringify(r)).toBeUndefined();
        expect(await page.evaluate(() => /** @type {any} */ (window).heuktoramManager.testResults.b_0_c0?.pH)).toBeUndefined();
    });
});
