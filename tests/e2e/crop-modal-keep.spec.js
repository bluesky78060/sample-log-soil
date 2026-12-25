// @ts-check
// SLS-1-315 리뷰 3R: 작물 창을 열고 그대로 확인만 해도 작물의 단위가 바뀌거나 작물이 사라지면 안 된다.
//   2) 상위 작물 없이 하위필지에 「마늘 10평」 → 상위 작물 창 확인 → 10㎡ 로 저장됐다(필터 뒤 인덱스로 단위를 읽음)
//   3) 하위필지 「마늘 30, 무(면적 없음)」 → 상위 작물 창 확인 → 무가 지워졌다(면적 없는 작물을 필터가 뺌)
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();

function rec(id, crops, subLots) {
    const now = new Date().toISOString();
    return {
        id, receptionNumber: '8', date: `${YEAR}-03-01`, name: '창확인', phoneNumber: '010-0000-3153',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접',
        subCategory: '밭', purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '',
        parcelIndex: 1, totalParcels: 1, isComplete: false, createdAt: now, updatedAt: now,
        parcels: [{ id: `z-${id}`, lotAddress: '내성리 5', isMountain: false, subLots, crops,
            category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 5', area: '0', cropsDisplay: crops.map(c => c.name).join(', ') || '-'
    };
}

async function openEdit(page, log) {
    await page.goto('/soil/');
    await page.evaluate(({ y, log }) => {
        localStorage.clear();
        localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify([log]));
        localStorage.setItem('app_soil_sublots', 'on');
    }, { y: YEAR, log });
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).soilManager), { timeout: 15000 });
    page.on('dialog', (d) => d.accept());
    await page.click('.nav-btn[data-view="list"]');
    await page.locator(`#logTableBody tr[data-id="${log.id}"] .btn-edit`).first().click();
}

async function save(page) {
    await page.click('#navSubmitBtn');
    await expect.poll(async () => page.evaluate(() => {
        const m = /** @type {any} */ (window).soilManager;
        return !m.editingGroupId && !m.editingLogId;
    }), { timeout: 15000 }).toBe(true);
}

const storedCrops = (page) => page.evaluate((y) => {
    const p = JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]')[0].parcels[0];
    const f = (c) => `${c.name}:${c.area ?? ''}:${c.unit || 'm2'}`;
    return { own: p.crops.map(f), sub: p.subLots.map((s) => s.crops.map(f)) };
}, YEAR);

test.describe('작물 창을 그대로 확인해도 작물이 바뀌지 않는다', () => {
    test('상위 작물 없이 하위필지에 평 단위 작물만 있으면 단위가 그대로다', async ({ page }) => {
        await openEdit(page, rec('p', [], [{ lotAddress: '내성리 6', crops: [{ name: '마늘', area: '10', unit: 'pyeong' }] }]));
        await page.locator('.btn-add-crop-compact').first().click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await storedCrops(page)).toEqual({ own: [], sub: [['마늘:10:pyeong']] });
    });

    test('면적이 빈 하위필지 작물이 상위 작물 창 확인으로 지워지지 않는다', async ({ page }) => {
        await openEdit(page, rec('q', [{ name: '고추', area: '100', unit: 'm2' }],
            [{ lotAddress: '내성리 6', crops: [{ name: '마늘', area: '30', unit: 'm2' }, { name: '무', area: '', unit: 'm2' }] }]));
        await page.locator('.btn-add-crop-compact').first().click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect(await storedCrops(page)).toEqual({ own: ['고추:100:m2'], sub: [['마늘:30:m2', '무::m2']] });
    });

    test('면적 0 인 상위 작물도 창 확인으로 지워지지 않는다', async ({ page }) => {
        await openEdit(page, rec('r', [{ name: '고추', area: 0, unit: 'm2' }, { name: '배추', area: '20', unit: 'pyeong' }], []));
        await page.locator('.btn-add-crop-compact').first().click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect((await storedCrops(page)).own).toEqual(['고추:0:m2', '배추:20:pyeong']);
    });

    test('하위필지 작물 창도 면적 빈 작물을 지우지 않고 뒤 작물의 단위를 그대로 둔다', async ({ page }) => {
        await openEdit(page, rec('s', [{ name: '고추', area: '100', unit: 'm2' }],
            [{ lotAddress: '내성리 6', crops: [{ name: '마늘', area: '', unit: 'm2' }, { name: '무', area: '10', unit: 'pyeong' }] }]));
        await page.locator('.btn-add-sublot-crop').first().click();
        await page.click('#confirmCropAreaBtn');
        await save(page);
        expect((await storedCrops(page)).sub).toEqual([['마늘::m2', '무:10:pyeong']]);
    });
});
