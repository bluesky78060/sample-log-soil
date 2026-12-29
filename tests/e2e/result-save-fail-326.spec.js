// @ts-check
// SLS-1-326: 분석결과 저장(흙토람 IDB·LS, 퇴비 검정결과 LS)이 실패하면 성공 안내·창 닫기를 하지 않는다 (electron PR #78 대응).
// 합성 데이터만 쓴다. 저장 실패는 페이지 안에서 setItem/applyPatch 를 바꿔 만든다. ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
const { test, expect } = require('@playwright/test')

const YEAR = new Date().getFullYear()
const CLOUD = /firebaseio\.com|firestore\.googleapis|identitytoolkit|securetoken|juso\.go\.kr|rda\.go\.kr|nongsaro|api\.ipify|vworld/

const soilRec = (id, rn) => ({
    id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `합성${rn}`, phoneNumber: '010-0000-0000',
    address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', receptionMethod: '직접', subCategory: '밭',
    purpose: '일반재배', note: '', groupId: `G-${id}`, sampleBundleId: '', parcelIndex: 1, totalParcels: 1, isComplete: false,
    parcels: [{ id: `p-${id}`, lotAddress: `내성리 ${rn}`, isMountain: false, subLots: [],
        crops: [{ name: '고추', area: '100', unit: 'm2' }], category: '밭', purpose: '일반재배', note: '' }],
    lotAddress: `내성리 ${rn}`, area: '100', cropsDisplay: '고추',
})
const compostRec = (id, rn) => ({
    id, receptionNumber: rn, date: `${YEAR}-03-01`, name: `합성${rn}`, phoneNumber: '010-0000-0000', farmName: '합성농장',
    address: '경북 봉화군 봉화읍 내성리', sampleType: '가축분퇴비', animalType: '소', receptionMethod: '직접',
    note: '', isComplete: false, moisture: '', maturity: '', testResult: '',
})

/** 페이지 안에서 key 가 pattern 에 맞는 setItem 을 용량 초과로 던지게 한다 @param {import('@playwright/test').Page} page @param {string} pattern */
const failSetItem = (page, pattern) => page.evaluate((p) => {
    const re = new RegExp(p)
    const real = Storage.prototype.setItem
    Storage.prototype.setItem = function (k, v) {
        if (re.test(k)) throw new DOMException('합성 용량 초과', 'QuotaExceededError')
        return real.call(this, k, v)
    }
}, pattern)

/** @param {import('@playwright/test').Page} page @param {string} path @param {Record<string, string>} seed */
async function openWith(page, path, seed) {
    await page.route(CLOUD, r => r.abort())
    page.on('dialog', d => d.accept().catch(() => {}))
    await page.goto(path)
    await page.evaluate((s) => { localStorage.clear(); for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v) }, seed)
    await page.reload()
    await page.waitForLoadState('networkidle')
}

/** @param {import('@playwright/test').Page} page */
const toastText = (page) => page.locator('.toast').allTextContents().then(t => t.join('\n'))

test.describe('흙토람: 검정결과 저장 실패 (SLS-1-326)', () => {
    /** @param {import('@playwright/test').Page} page */
    async function open(page) {
        await openWith(page, '/heuktoram/', {
            [`soilSampleLogs_${YEAR}`]: JSON.stringify([soilRec('a', '1'), soilRec('b', '2')]),
            heuktoram_year: String(YEAR),
        })
        await page.waitForFunction(() => !!(/** @type {any} */ (window).heuktoramManager?.flatRows?.length), { timeout: 15000 })
    }
    /** IDB·LS 어느 쪽으로 쓰든 실패하게 한다 @param {import('@playwright/test').Page} page */
    async function breakStore(page) {
        await page.evaluate(() => {
            const DB = /** @type {any} */ (window).AnalysisDB
            if (DB) DB.applyPatch = async () => { throw new Error('합성 IDB 실패') }
        })
        await failSetItem(page, '^soilTestResults_')
    }
    /** @param {import('@playwright/test').Page} page */
    const setBulkDate = (page) => page.evaluate((y) => {
        const el = /** @type {HTMLInputElement} */ (document.getElementById('bulkTestDate'))
        el.value = `${y}-04-01`
        el.dispatchEvent(new Event('change', { bubbles: true }))
    }, YEAR)

    test('검정일 일괄 적용 — 저장되면 알린다 (대조)', async ({ page }) => {
        await open(page)
        await setBulkDate(page)
        await expect(page.locator('.toast', { hasText: '검정일이 전체 2건에 적용되었습니다' })).toBeVisible()
    })

    test('검정일 일괄 적용 — 저장 실패면 적용했다고 알리지 않는다', async ({ page }) => {
        await open(page)
        await breakStore(page)
        await setBulkDate(page)
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible()
        await page.waitForTimeout(300)
        expect(await toastText(page)).not.toContain('검정일이 전체')
    })

    test('결과 가져오기 — 저장 실패면 「저장 완료」를 알리지 않고 창을 닫지 않는다', async ({ page }) => {
        await open(page)
        await breakStore(page)
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager
            const imp = m.resultImporter
            imp.open()
            imp._state.preview = {
                matched: [{ rowKey: m.flatRows[0].key, field: 'pH', newValue: '6.1', oldValue: '', willApply: true }],
                unmatched: [], warnings: [], stats: { unmatchedRows: 0 }, generation: m._generation,
            }
            imp._commit()
        })
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible()
        await page.waitForTimeout(300)
        expect(await toastText(page)).not.toContain('저장 완료')
        await expect(page.locator('#resultImporterModal')).toBeVisible()
    })

    test('셀 저장이 진행 중일 때 가져오기가 같은 값을 저장하면 그 저장의 실패를 따른다', async ({ page }) => {
        await open(page)
        expect(await page.evaluate(() => !!(/** @type {any} */ (window).AnalysisDB?.isReady?.()))).toBe(true)
        await page.evaluate(() => {
            const W = /** @type {any} */ (window)
            // 늦게 실패하는 기본 저장소 — 가져오기가 커밋할 때 셀 저장이 아직 진행 중이다
            W.AnalysisDB.applyPatch = () => new Promise((_, rej) => setTimeout(() => rej(new Error('합성 IDB 실패')), 400))
            const m = W.heuktoramManager
            const key = m.flatRows[0].key
            m.testResults[key] = { ...(m.testResults[key] || {}), pH: '6.1' }
            m.saveTestResults() // 셀 입력의 저장
            const imp = m.resultImporter
            imp.open()
            imp._state.preview = {
                matched: [{ rowKey: key, field: 'pH', newValue: '6.1', oldValue: '', willApply: true }],
                unmatched: [], warnings: [], stats: { unmatchedRows: 0 }, generation: m._generation,
            }
            imp._commit()
        })
        await expect(page.locator('.toast', { hasText: '저장하지 못했습니다' }).first()).toBeVisible()
        await page.waitForTimeout(300)
        expect(await toastText(page)).not.toContain('저장 완료')
        await expect(page.locator('#resultImporterModal')).toBeVisible()
    })

    test('결과 가져오기 — 저장되면 알리고 창을 닫는다 (대조)', async ({ page }) => {
        await open(page)
        await page.evaluate(() => {
            const m = /** @type {any} */ (window).heuktoramManager
            const imp = m.resultImporter
            imp.open()
            imp._state.preview = {
                matched: [{ rowKey: m.flatRows[0].key, field: 'pH', newValue: '6.1', oldValue: '', willApply: true }],
                unmatched: [], warnings: [], stats: { unmatchedRows: 0 }, generation: m._generation,
            }
            imp._commit()
        })
        await expect(page.locator('.toast', { hasText: '1셀 저장 완료' })).toBeVisible()
        await expect(page.locator('#resultImporterModal')).toBeHidden()
    })
})

test.describe('퇴비 접수 › 분석결과 입력 창: 저장 실패 (SLS-1-326)', () => {
    const LOGS = `compostSampleLogs_${YEAR}`
    const RESULTS = `compostTestResults_${YEAR}`
    /** @param {import('@playwright/test').Page} page */
    async function openModal(page) {
        await openWith(page, '/compost/', { [LOGS]: JSON.stringify([compostRec('c1', '1')]) })
        await page.evaluate(() => /** @type {any} */ (window).compostManager.openCompostAnalysisModal('c1'))
        await expect(page.locator('#compostAnalysisModal')).toBeVisible()
        await page.fill('#caTestDate', `${YEAR}-04-02`)
        await page.locator('#compostAnalysisModal input[type="text"], #compostAnalysisModal input[type="number"]').first().fill('41')
        await page.locator('label.judgment-option', { has: page.locator('input[value="pass"]') }).click()
    }
    /** @param {import('@playwright/test').Page} page @param {string} k */
    const read = (page, k) => page.evaluate((key) => JSON.parse(localStorage.getItem(key) || 'null'), k)

    test('결과 저장소를 못 쓰면 창과 입력을 남기고, 접수 판정도 바꾸지 않는다', async ({ page }) => {
        await openModal(page)
        await failSetItem(page, `^${RESULTS}$`)
        await page.click('#saveCompostAnalysisBtn')
        await expect(page.locator('.toast', { hasText: '분석결과를 저장하지 못했습니다' }).first()).toBeVisible()
        expect(await toastText(page)).not.toContain('분석결과가 저장되었습니다')
        await expect(page.locator('#compostAnalysisModal')).toBeVisible()
        expect(await page.inputValue('#caTestDate')).toBe(`${YEAR}-04-02`)
        expect((await read(page, LOGS))[0].testResult).toBe('')
        expect(await read(page, RESULTS)).toBeNull()
        // 다시 열어도 저장되지 않은 값을 저장된 것처럼 보여 주지 않는다
        expect(await page.evaluate(() => /** @type {any} */ (window).compostManager.loadCompostTestResult('c1'))).toBeNull()
    })

    test('접수를 못 쓰면 방금 쓴 결과를 되돌리고 창을 남긴다', async ({ page }) => {
        await openModal(page)
        await failSetItem(page, `^${LOGS}$`)
        await page.click('#saveCompostAnalysisBtn')
        await expect(page.locator('#compostAnalysisModal')).toBeVisible()
        expect(await toastText(page)).not.toContain('분석결과가 저장되었습니다')
        expect((await read(page, LOGS))[0].testResult).toBe('')
        expect(await read(page, RESULTS)).toEqual({})
    })

    test('되돌리기 전에 다른 창이 그 결과를 다시 썼으면 건드리지 않고 알린다', async ({ page }) => {
        await openModal(page)
        // 접수 쓰기 직전에 다른 창이 같은 결과를 쓴 것으로 만든다
        await page.evaluate(({ logs, results }) => {
            const real = Storage.prototype.setItem
            Storage.prototype.setItem = function (k, v) {
                if (k === logs) {
                    real.call(this, results, JSON.stringify({ c1: { id: 'c1', judgment: 'fail', by: '다른창' } }))
                    throw new DOMException('합성 용량 초과', 'QuotaExceededError')
                }
                return real.call(this, k, v)
            }
        }, { logs: LOGS, results: RESULTS })
        await page.click('#saveCompostAnalysisBtn')
        await expect(page.locator('.toast', { hasText: '접수 목록에는 반영하지 못했습니다' }).first()).toBeVisible()
        expect((await read(page, RESULTS)).c1.by).toBe('다른창')
        await expect(page.locator('#compostAnalysisModal')).toBeVisible()
    })

    test('저장되면 창을 닫고 알린다 (대조)', async ({ page }) => {
        await openModal(page)
        await page.click('#saveCompostAnalysisBtn')
        await expect(page.locator('.toast', { hasText: '분석결과가 저장되었습니다' })).toBeVisible()
        await expect(page.locator('#compostAnalysisModal')).toBeHidden()
        expect((await read(page, LOGS))[0].testResult).toBe('pass')
        expect((await read(page, RESULTS)).c1.testDate).toBe(`${YEAR}-04-02`)
    })
})

test.describe('퇴비 검정결과 화면: 저장 실패 (SLS-1-326)', () => {
    /** @param {import('@playwright/test').Page} page */
    async function open(page) {
        await openWith(page, '/compost-analysis/', {
            [`compostSampleLogs_${YEAR}`]: JSON.stringify([compostRec('c1', '1')]),
            compostAnalysis_year: String(YEAR),
        })
        await page.waitForFunction(() => !!(/** @type {any} */ (window).compostAnalysisPage?.rows?.length), { timeout: 15000 })
    }

    test('검사일자 일괄 적용 — 저장 실패면 적용했다고 알리지 않는다', async ({ page }) => {
        await open(page)
        await failSetItem(page, '^compostTestResults_')
        await page.evaluate((y) => {
            const p = /** @type {any} */ (window).compostAnalysisPage
            p.selectedKeys.add('c1')
            p.applyBulkTestDate(`${y}-04-03`)
        }, YEAR)
        await expect(page.locator('.toast', { hasText: '저장되지 않았습니다' }).first()).toBeVisible()
        expect(await toastText(page)).not.toContain('검사일자를 적용했습니다')
    })

    test('결과 가져오기 — 저장 실패면 「저장 완료」를 알리지 않고 창을 닫지 않는다', async ({ page }) => {
        await open(page)
        await failSetItem(page, '^compostTestResults_')
        await page.evaluate(() => {
            const p = /** @type {any} */ (window).compostAnalysisPage
            const imp = p.resultImporter
            imp.open()
            imp._state.preview = {
                matched: [{ rowKey: 'c1', field: 'moisture', newValue: '40', oldValue: '', willApply: true }],
                unmatched: [], warnings: [], stats: { unmatchedRows: 0 }, generation: undefined,
            }
            imp._commit()
        })
        await expect(page.locator('.toast', { hasText: '저장되지 않았습니다' }).first()).toBeVisible()
        expect(await toastText(page)).not.toContain('저장 완료')
        await expect(page.locator('#resultImporterModal')).toBeVisible()
    })

    test('셀 편집 — 결과를 못 쓰면 대장의 함수율도 바꾸지 않는다', async ({ page }) => {
        await open(page)
        await failSetItem(page, '^compostTestResults_')
        const ok = await page.evaluate(() => {
            const p = /** @type {any} */ (window).compostAnalysisPage
            p.handleCellEdit('c1', 'moisture', '40')
            return p.save()
        })
        expect(ok).toBe(false)
        await expect(page.locator('.toast', { hasText: '저장되지 않았습니다' }).first()).toBeVisible()
        const logs = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) || '[]'), `compostSampleLogs_${YEAR}`)
        expect(logs[0].moisture).toBe('')
    })
})
