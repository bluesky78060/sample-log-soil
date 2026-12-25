// @ts-check
// SLS-1-317: 같은 접수 그룹의 삭제 확인 — [취소] 가 확인 없이 한 건을 지웠다 (통합본 PR #65 재검토 MAJOR 1 대조)
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

function rec(id, rn, groupId) {
    const now = new Date().toISOString();
    return {
        id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `시험${rn}`, phoneNumber: '010-0000-3171',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: `z-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: `내성리 ${rn}`, area: '100', cropsDisplay: '고추'
    };
}

/** @param {Array<'accept'|'dismiss'>} answers 확인창마다 차례로 답한다 */
async function deleteWithAnswers(page, answers) {
    await page.goto('/soil/');
    await page.evaluate(({ y, logs }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(logs));
    }, { y: YEAR, logs: [rec('a', '9', 'G-9'), rec('b', '9-1', 'G-9'), rec('c', '12', 'G-12')] });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    const seen = [];
    page.on('dialog', (d) => { seen.push(d.message()); const a = answers.shift() || 'dismiss'; return a === 'accept' ? d.accept() : d.dismiss(); });
    await page.click('.nav-btn[data-view="list"]');
    await page.locator('#logTableBody tr[data-id="a"] .btn-delete').click();
    await page.waitForTimeout(300);
    const ids = await page.evaluate((y) => JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => l.id).sort(), YEAR);
    return { seen, ids };
}

test.describe('같은 접수 그룹 삭제 확인', () => {
    test('[확인] 은 그룹 전체를 지운다', async ({ page }) => {
        const { ids, seen } = await deleteWithAnswers(page, ['accept']);
        expect(seen).toHaveLength(1);
        expect(ids).toEqual(['c']);
    });

    test('첫 창 [취소] 뒤 둘째 창 [취소] 면 아무것도 지우지 않는다', async ({ page }) => {
        const { ids, seen } = await deleteWithAnswers(page, ['dismiss', 'dismiss']);
        expect(seen).toHaveLength(2);
        expect(seen[1]).toContain('9');
        expect(ids).toEqual(['a', 'b', 'c']);
    });

    test('첫 창 [취소] 뒤 둘째 창 [확인] 이면 그 항목만 지운다', async ({ page }) => {
        const { ids } = await deleteWithAnswers(page, ['dismiss', 'accept']);
        expect(ids).toEqual(['b', 'c']);
    });
});
