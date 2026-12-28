// @ts-check
// SLS-1-325: 메인 화면 「전체 동기화」가 로컬을 클라우드 값으로 통째 덮지 않는다.
// 클라우드는 가짜(window.firestoreDb 교체)다 — 실제 Firebase 에 닿지 않는다.
const { test, expect } = require('@playwright/test');

const YEAR = new Date().getFullYear();
const KEY = `soilSampleLogs_${YEAR}`;

test('아직 안 올라간 로컬 접수와, 접수번호가 같은 ID 없는 옛 접수 둘을 모두 남긴다', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(([k]) => {
        localStorage.clear();
        localStorage.setItem(k, JSON.stringify([
            { id: 'L1', receptionNumber: '7', name: '로컬전용(가명)' },
            { receptionNumber: '1', name: '옛접수A(가명)' },
            { receptionNumber: '1', name: '옛접수B(가명)' },
        ]));
    }, [KEY]);
    await page.reload();
    await page.waitForFunction(() => !!(/** @type {any} */ (window).firestoreDb));
    await page.evaluate(([y]) => {
        /** @type {any} */ (window).firestoreDb = {
            isEnabled: () => true,
            getAllWithMeta: async (type, year) => ({
                documents: type === 'soil' && year === y ? [{ id: 'C1', receptionNumber: '9', name: '클라우드(가명)', syncedAt: '2026-01-01T00:00:00.000Z' }] : [],
                fromCache: false,
            }),
        };
        document.getElementById('syncBtn')?.click();
    }, [YEAR]);
    await expect(page.locator('#syncModal')).toBeVisible({ timeout: 15000 });
    await expect.poll(async () => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]').length, KEY), { timeout: 15000 }).toBe(4);
    const rows = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), KEY);
    expect(rows.map((r) => r.name).sort()).toEqual(['로컬전용(가명)', '옛접수A(가명)', '옛접수B(가명)', '클라우드(가명)'].sort());
    expect(new Set(rows.map((r) => r.id)).size).toBe(4);
});
