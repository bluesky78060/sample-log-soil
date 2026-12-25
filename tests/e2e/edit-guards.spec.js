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
