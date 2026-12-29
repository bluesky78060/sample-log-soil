// @ts-check
// SLS-1-326: ID 없는 옛 접수 2건 중 하나만 골라 조작하면 그 접수에만 적용된다 (electron PR #79 대응 확인).
// 합성 데이터만 쓴다. 클라우드로 나가는 길은 전부 abort 한다. ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const soilRecord = () => ({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', note: '',
    isComplete: false, parcels: [], cropsDisplay: '고추', area: '1000', subCategory: '밭', purpose: '무농약',
    lotAddress: '내성리 100',
})
const compostRecord = () => ({
    date: `${YEAR}-03-01`, name: '합성농가', phoneNumber: '010-0000-0000', farmName: '합성농장',
    address: '경북 봉화군 봉화읍 내성리', sampleType: '가축분퇴비', animalType: '소', receptionMethod: '직접',
    note: '', isComplete: false,
})

const TYPES = [
    { key: 'soil', path: '/soil/', mgr: 'soilManager', storage: `soilSampleLogs_${YEAR}`, bulkDelete: '#btnBulkDelete', base: soilRecord },
    { key: 'compost', path: '/compost/', mgr: 'compostManager', storage: `compostSampleLogs_${YEAR}`, bulkDelete: '#deleteSelectedBtn', base: compostRecord },
]

/** @param {import('@playwright/test').Page} page @param {string} key */
const stored = (page, key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), key)

/** ID 없는 옛 접수 2건(갑·을)을 심고 목록을 연다 @param {import('@playwright/test').Page} page @param {any} t */
async function seedTwo(page, t) {
    await page.route(CLOUD, r => r.abort())
    page.on('dialog', d => d.accept().catch(() => {}))
    await page.goto(t.path)
    const two = [{ ...t.base(), receptionNumber: '11', name: '갑농가' }, { ...t.base(), receptionNumber: '12', name: '을농가' }]
    await page.evaluate(({ k, v }) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(v)) }, { k: t.storage, v: two })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(300)
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    expect((await stored(page, t.storage)).every(r => r.id === undefined)).toBe(true)
}

/** @param {import('@playwright/test').Page} page @param {string} name */
const row = (page, name) => page.locator('#logTableBody tr', { hasText: name }).first()

for (const t of TYPES) {
    test.describe(`${t.key}: ID 없는 옛 접수 하나만 고른 조작 (SLS-1-326)`, () => {
        test('행마다 다른 값을 가리킨다', async ({ page }) => {
            await seedTwo(page, t)
            const refs = await page.locator('#logTableBody .row-checkbox').evaluateAll(els => els.map(e => /** @type {HTMLElement} */ (e).dataset.id))
            expect(refs).toHaveLength(2)
            expect(refs).not.toContain('undefined')
            expect(new Set(refs).size).toBe(2)
        })

        test('일괄 삭제는 고른 접수만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '갑농가').locator('.row-checkbox').check()
            await page.click(t.bulkDelete)
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['을농가'])
        })

        test('행의 삭제 버튼은 그 접수만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-delete').click()
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['갑농가'])
        })

        test('완료 표시는 그 접수에만 붙는다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-complete').click()
            await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, !!r.isComplete])))
                .toEqual({ 갑농가: false, 을농가: true })
        })

        test('수정은 그 접수를 열고, 고쳐도 새 접수를 만들지 않는다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.btn-edit').click()
            await page.waitForTimeout(400)
            expect(await page.inputValue('#name')).toBe('을농가')
            await page.fill('#name', '고친을농가')
            await page.evaluate((m) => /** @type {any} */ (window)[m].form.requestSubmit(), t.mgr)
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name).sort()).toEqual(['갑농가', '고친을농가'])
            expect((await stored(page, t.storage)).find(r => r.name === '고친을농가')?.receptionNumber).toBe('12')
        })

        test('우편 발송일은 고른 접수에만 들어간다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '을농가').locator('.row-checkbox').check()
            await page.click('#btnBulkMailDate')
            await page.fill('#mailDateInput', `${YEAR}-05-05`)
            await page.click('#confirmMailDateBtn')
            await expect.poll(async () => Object.fromEntries((await stored(page, t.storage)).map(r => [r.name, r.mailDate || ''])))
                .toEqual({ 갑농가: '', 을농가: `${YEAR}-05-05` })
        })

        test('한 행을 저장한 뒤 다른 ID 없는 행을 지우면 그 행만 지운다', async ({ page }) => {
            await seedTwo(page, t)
            await row(page, '갑농가').locator('.btn-complete').click()
            await expect.poll(async () => (await stored(page, t.storage)).every(r => r.id)).toBe(true)
            await row(page, '을농가').locator('.btn-delete').click()
            await expect.poll(async () => (await stored(page, t.storage)).map(r => r.name)).toEqual(['갑농가'])
            expect((await stored(page, t.storage))[0].isComplete).toBe(true)
        })
    })
}

// 흙토람·퇴비 검정결과 창은 저장소를 직접 읽는다 — 메모리에만 있는 ID 를 넘기면 그 창은 접수를 찾지 못하고,
// ID 없는 접수끼리는 결과 키("undefined")가 같아 한 건에 넣은 결과가 다른 건에도 붙는다.
const HANDOFF = [
    { key: 'soil→흙토람', t: TYPES[0], btn: '#heuktoramBtn', body: '#tableBody' },
    { key: 'compost→검정결과', t: TYPES[1], btn: '#compostAnalysisViewBtn', body: '#caTableBody' },
]
for (const h of HANDOFF) {
    test.describe(`${h.key}: ID 없는 옛 접수 넘기기 (SLS-1-326)`, () => {
        /** @param {import('@playwright/test').Page} page */
        const openPopup = async (page) => {
            const [popup] = await Promise.all([page.waitForEvent('popup'), page.click(h.btn)])
            await popup.route(CLOUD, r => r.abort())
            await popup.waitForLoadState('networkidle')
            await popup.waitForTimeout(500)
            return popup
        }
        /** @param {import('@playwright/test').Page} popup */
        const shownIds = (popup) => popup.locator(`${h.body} tr[data-log-id]`).evaluateAll(els => els.map(e => e.getAttribute('data-log-id')))

        test('고른 접수 하나만 넘어가 그 창에 보인다', async ({ page }) => {
            await seedTwo(page, h.t)
            await row(page, '을농가').locator('.row-checkbox').check()
            const popup = await openPopup(page)
            await expect(popup.locator(`${h.body} tr[data-log-id]`)).toHaveCount(1)
            const eul = (await stored(page, h.t.storage)).find(r => r.name === '을농가')
            expect(await shownIds(popup)).toEqual([String(eul?.id)])
        })

        test('고르지 않고 열면 두 접수가 서로 다른 키로 보인다', async ({ page }) => {
            await seedTwo(page, h.t)
            const popup = await openPopup(page)
            const ids = await shownIds(popup)
            expect(ids).toHaveLength(2)
            expect(ids).not.toContain('undefined')
            expect(new Set(ids).size).toBe(2)
            // 넘긴 ID 는 접수 창이 쓴 대장의 ID 다
            expect((await stored(page, h.t.storage)).map(r => String(r.id)).sort()).toEqual([...ids].sort())
        })

        test('넘기기 전 저장이 거부되면(그 사이 다른 창이 대장을 바꿈) 창을 열지 않고 다시 읽는다', async ({ page }) => {
            await seedTwo(page, h.t)
            await page.evaluate((k) => {
                const v = JSON.parse(localStorage.getItem(k) || '[]')
                v.push({ ...v[0], id: 'other-1', receptionNumber: '13', name: '병농가' })
                localStorage.setItem(k, JSON.stringify(v))
            }, h.t.storage)
            let popups = 0
            page.on('popup', () => { popups++ })
            await page.click(h.btn)
            await expect(page.getByText(/같은 접수가 두 건이 되지 않도록 저장하지 않았습니다/).first()).toBeVisible()
            await page.waitForTimeout(300)
            expect(popups).toBe(0)
            const after = await stored(page, h.t.storage)
            expect(after.map(r => r.name).sort()).toEqual(['갑농가', '병농가', '을농가'])
            expect(after.filter(r => r.id === undefined)).toHaveLength(2) // 이 창은 쓰지 않았다
            await expect.poll(() => page.evaluate((m) => /** @type {any} */ (window)[m].sampleLogs.length, h.t.mgr)).toBe(3)
        })
    })
}
