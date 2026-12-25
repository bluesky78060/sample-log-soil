// @ts-check
// SLS-1-317 B7: 대장의 하위번호 행(5-1, 5-2)을 가져오면 자동부여에선 별개 접수, 번호 그대로면 중복으로 버려졌다.
// 같은 지번 → 작물 분할 형제 레코드, 다른 지번 → 대표 레코드의 하위필지로 묶는다.
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저. 합성 자료만 쓴다.
const { test, expect } = require('@playwright/test');

const HEADER = '접수번호\t성명\t연락처\t지번주소\t작물\t면적';
const ROWS = [
    '5\t홍길동\t010-0000-3172\t내성리 5\t고추\t100',
    '5-1\t홍길동\t010-0000-3172\t내성리 5\t배추\t50',
    '5-2\t홍길동\t010-0000-3172\t내성리 6\t벼\t200',
    '7\t김철수\t010-0000-3173\t내성리 7\t무\t30',
];

async function openAndPaste(page, autoNumber, rows = ROWS) {
    await page.goto('/soil/');
    await page.waitForFunction(() => typeof window.soilManager !== 'undefined');
    await page.evaluate(() => { localStorage.clear(); });
    await page.reload();
    await page.waitForFunction(() => typeof window.soilManager !== 'undefined');
    await page.click('#soilImportBtn');
    const modal = page.locator('#soilImporterModal');
    await expect(modal).toBeVisible();
    await modal.locator('input[name="sriMode"][value="paste"]').check();
    await modal.locator('[data-el="textarea"]').fill([HEADER, ...rows].join('\n'));
    await modal.locator('[data-act="automap"]').click();
    const box = modal.locator('[data-el="autoNumber"]');
    if ((await box.isChecked()) !== autoNumber) await box.click();
    return modal;
}

const stored = (page) => page.evaluate(() => {
    const y = window.soilManager.selectedYear;
    return JSON.parse(localStorage.getItem(`soilSampleLogs_${y}`) || '[]').map((l) => ({
        no: l.receptionNumber, crops: l.parcels[0].crops.map((c) => `${c.name}:${c.area}`),
        sub: (l.parcels[0].subLots || []).map((s) => `${s.lotAddress}:${s.crops.map((c) => c.name).join('+')}`),
        split: l.cropSplitCount || 0, group: l.groupId,
    })).sort((a, b) => a.no.localeCompare(b.no));
});

const listNumbers = (page) => page.evaluate(() => window.soilManager.currentFlatRows.map((r) => r._displayNumber));

for (const [auto, lead, other] of [[true, '1', '2'], [false, '5', '7']]) {
    test(`자동부여 ${auto ? '켬' : '끔'} — 하위번호 행이 대표 접수에 묶인다`, async ({ page }) => {
        const modal = await openAndPaste(page, auto);
        expect(await modal.locator('.sri-pv-table tbody tr td:nth-child(2)').allTextContents())
            .toEqual([lead, `${lead}-1`, `${lead}-2`, other]);
        await expect(modal.locator('.sri-pv-table tbody tr').nth(2)).toContainText('하위필지');
        await modal.locator('[data-act="import"]').click();
        await expect(modal).toBeHidden();
        const logs = await stored(page);
        expect(logs.map(({ group, ...l }) => l)).toEqual([
            { no: lead, crops: ['고추:100'], sub: ['내성리 6:벼'], split: 2 },
            { no: `${lead}-1`, crops: ['배추:50'], sub: [], split: 2 },
            { no: other, crops: ['무:30'], sub: [], split: 0 },
        ].sort((a, b) => a.no.localeCompare(b.no)));
        expect(logs.find((l) => l.no === lead).group).toBe(logs.find((l) => l.no === `${lead}-1`).group);
        await page.click('.nav-btn[data-view="list"]');
        // 하위필지 번호는 작물 분할 수만큼 밀린다 — 대장에 쓰인 번호 그대로 돌아온다
        expect((await listNumbers(page)).sort()).toEqual([lead, `${lead}-1`, `${lead}-2`, other].sort());
    });
}

test('하위번호 행이 번호 순서와 다르게 와도 하위필지는 번호 순서로 저장된다', async ({ page }) => {
    const modal = await openAndPaste(page, false, [
        '5\t홍길동\t010-0000-3172\t내성리 5\t고추\t100',
        '5-2\t홍길동\t010-0000-3172\t내성리 B\t벼\t200',
        '5-1\t홍길동\t010-0000-3172\t내성리 A\t콩\t50',
    ]);
    expect(await modal.locator('.sri-pv-table tbody tr td:nth-child(2)').allTextContents()).toEqual(['5', '5-2', '5-1']);
    await modal.locator('[data-act="import"]').click();
    await expect(modal).toBeHidden();
    expect((await stored(page)).map(({ group, ...l }) => l)).toEqual([
        { no: '5', crops: ['고추:100'], sub: ['내성리 A:콩', '내성리 B:벼'], split: 0 },
    ]);
    await page.click('.nav-btn[data-view="list"]');
    const rows = await page.evaluate(() => window.soilManager.currentFlatRows.map((r) => `${r._displayNumber} ${r._lotAddress}`));
    expect(rows).toEqual(['5 내성리 5', '5-1 내성리 A', '5-2 내성리 B']);
});
