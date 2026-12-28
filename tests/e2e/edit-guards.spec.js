// @ts-check
// SLS-1-317: 수정 중 다른 동작이 고치던 폼을 건드리는 경로 (sample-log-electron SAMPL-1-205 참고).
//   B3 수정 중 다른 접수 삭제 → 「삭제된 접수번호」 채우기가 수정 중인 번호를 덮는다
//   B4 수정 중 JSON 병합 → 무관해도 취소 / 같은 그룹·자료형만 다른 id 는 덮는다
//   B5 「초기화」 뒤에 수정 모드·「수정 완료」 버튼이 남는다
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

function rec(id, rn, over = {}) {
    const now = new Date().toISOString();
    return Object.assign({
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `시험${rn}`, phoneNumber: '010-0000-3170',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: `z-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: `내성리 ${rn}`, area: '100', cropsDisplay: '고추'
    }, over);
}

/** @param {'accept'|'dismiss'} answer 확인창 답 — 가져오기 확인창은 accept=병합, dismiss=대체 */
async function openSoil(page, logs, answer = 'accept') {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
    }, { y: YEAR, logs });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    /** @type {any} */ (page).dialogs = [];
    page.on('dialog', (d) => { /** @type {any} */ (page).dialogs.push(d.message()); return answer === 'accept' ? d.accept() : d.dismiss(); });
    await page.click('.nav-btn[data-view="list"]');
}

const editState = (page) => page.evaluate(() => {
    const m = /** @type {any} */ (window).soilManager;
    return { log: m.editingLogId, group: m.editingGroupId, btn: m.navSubmitBtn.classList.contains('btn-edit-mode'),
        number: m.receptionNumberInput.value, phone: /** @type {any} */ (document.getElementById('phoneNumber')).value };
});
const stored = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')
    .map((l) => [String(l.id), typeof l.id, l.receptionNumber, l.phoneNumber]).sort(), YEAR);
const importJson = (page, logs) => page.setInputFiles('#loadJsonInput',
    { name: 'import.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(logs)) });

test.describe('B3 — 수정 중 다른 접수를 지워도 수정 중인 접수번호가 그대로다', () => {
    test('단건 삭제', async ({ page }) => {
        await openSoil(page, [rec('a', '5'), rec('b', '9')]);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-delete').click();
        await expect.poll(async () => (await stored(page)).length).toBe(1);
        expect(await editState(page)).toMatchObject({ log: 'a', btn: true, number: '5' });
    });

    test('그룹 삭제', async ({ page }) => {
        await openSoil(page, [rec('a', '5'), rec('b', '9', { groupId: 'G-9' }), rec('c', '9-1', { groupId: 'G-9' })]);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-delete').click(); // 그룹 전체 삭제(확인)
        await expect.poll(async () => (await stored(page)).length).toBe(1);
        expect(await editState(page)).toMatchObject({ log: 'a', btn: true, number: '5' });
    });

    test('고치던 접수를 지우면 예전처럼 수정이 끝나고 번호가 채워진다', async ({ page }) => {
        await openSoil(page, [rec('a', '5'), rec('b', '9')]);
        await page.locator('#logTableBody tr[data-id="b"] .btn-edit').first().click();
        await page.click('.nav-btn[data-view="list"]');
        await page.locator('#logTableBody tr[data-id="b"] .btn-delete').click();
        await expect.poll(async () => (await stored(page)).length).toBe(1);
        expect(await editState(page)).toMatchObject({ log: null, btn: false, number: '9' });
    });
});

test.describe('B4 — 수정 중 JSON 병합', () => {
    test('고치던 접수와 무관한 병합은 입력을 둔다', async ({ page }) => {
        await openSoil(page, [rec('a', '5')]);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.fill('#phoneNumber', '010-1111-2222');
        await importJson(page, [rec('n', '30')]);
        await expect.poll(async () => (await stored(page)).length).toBe(2);
        expect(await editState(page)).toMatchObject({ log: 'a', btn: true, phone: '010-1111-2222' });
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await stored(page)).find((r) => r[0] === 'a')?.[3]).toBe('010-1111-2222');
        expect((await stored(page)).map((r) => r[0])).toEqual(['a', 'n']);
    });

    test('같은 그룹으로 붙은 새 기록이 있으면 수정을 취소한다 — 그룹 저장이 그 기록을 삼키지 않게', async ({ page }) => {
        await openSoil(page, [rec('a', '5'), rec('b', '5-1', { groupId: 'G-a' })]);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await importJson(page, [rec('n', '5-2', { groupId: 'G-a' })]);
        await expect.poll(async () => (await stored(page)).length).toBe(3);
        expect(await editState(page)).toMatchObject({ log: null, group: null, btn: false });
    });

    test('자료형만 다른 같은 id(1 과 "1")로 내용이 다른 기록을 가져오면 새 id로 들어와 수정과 겹치지 않는다', async ({ page }) => {
        // SLS-1-325: 같은 id에 내용이 다르면 가져오기가 새 id를 준다(클라우드 문서는 String(id)라 1 과 "1"이 한 문서다)
        await openSoil(page, [rec('1', '5')]);
        await page.locator('#logTableBody tr[data-id="1"] .btn-edit').first().click();
        await page.fill('#phoneNumber', '010-1111-3333');
        await importJson(page, [rec(1, '40', { groupId: 'G-other', phoneNumber: '010-9999-0000' })]);
        await expect.poll(async () => (await stored(page)).length).toBe(2);
        const imported = (await stored(page)).find((r) => r[2] === '40');
        expect(imported[0]).not.toBe('1');
        expect(imported[3]).toBe('010-9999-0000');
        expect(await editState(page)).toMatchObject({ log: '1', btn: true });
        await page.click('#navSubmitBtn');
        await expect.poll(async () => (await stored(page)).find((r) => r[0] === '1')?.[3]).toBe('010-1111-3333');
        expect((await stored(page)).find((r) => r[2] === '40')?.[3]).toBe('010-9999-0000');
    });
});

test.describe('B5 — 「초기화」는 수정을 끝낸다', () => {
    test('수정 중 초기화하면 수정 모드·수정 완료 버튼이 남지 않고, 다음 등록이 고치던 접수를 덮지 않는다', async ({ page }) => {
        await openSoil(page, [rec('a', '5')]);
        await page.locator('#logTableBody tr[data-id="a"] .btn-edit').first().click();
        await page.click('#navResetBtn');
        await page.waitForTimeout(50);
        const st = await editState(page);
        expect(st).toMatchObject({ log: null, group: null, btn: false });
        expect(st.number).not.toBe('5');
        expect(await page.locator('#navSubmitBtn').getAttribute('title')).toBe('접수 등록');
    });
});

test.describe('퇴비 화면 — 같은 경로 (B8)', () => {
    function compostRec(id, rn, over = {}) {
        const now = new Date().toISOString();
        return Object.assign({ id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `퇴비${rn}`, phoneNumber: '010-0000-3171',
            farmName: '시험농장', sampleType: '퇴비', isComplete: false, createdAt: now, updatedAt: now }, over);
    }
    async function openCompost(page, logs, answer) {
        await page.goto('/compost/');
        await page.evaluate(({ y, logs }) => {
            localStorage.clear();
            localStorage.setItem(`compostSampleLogs_${y}`, JSON.stringify(logs));
        }, { y: YEAR, logs });
        await page.reload();
        await page.waitForFunction(() => !!(/** @type {any} */ (window).compostManager || /** @type {any} */ (window).sampleManager),
            { timeout: 15000 });
        page.on('dialog', (d) => (answer === 'accept' ? d.accept() : d.dismiss()));
    }
    const compostEdit = (page) => page.evaluate(() => {
        const m = /** @type {any} */ (window).compostManager || /** @type {any} */ (window).sampleManager;
        return m.editingId;
    });

    test('수정 중 대체 가져오기로 고치던 기록이 바뀌면 수정을 취소한다', async ({ page }) => {
        await openCompost(page, [compostRec('c1', '1')], 'dismiss');
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).compostManager || /** @type {any} */ (window).sampleManager;
            m.editSample('c1');
        });
        expect(await compostEdit(page)).toBe('c1');
        await importJson(page, [compostRec('c1', '1', { farmName: '가져온농장' })]);
        await expect.poll(() => compostEdit(page)).toBeNull();
    });

    test('수정 중 무관한 병합은 입력을 둔다', async ({ page }) => {
        await openCompost(page, [compostRec('c1', '1')], 'accept');
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).compostManager || /** @type {any} */ (window).sampleManager;
            m.editSample('c1');
        });
        await importJson(page, [compostRec('c9', '9')]);
        await expect.poll(() => page.evaluate((y) => JSON.parse(localStorage.getItem(`compostSampleLogs_${y}`) || '[]').length, YEAR)).toBe(2);
        expect(await compostEdit(page)).toBe('c1');
    });
});
