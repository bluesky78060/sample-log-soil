// @ts-check
// SLS-1-309: 퇴비 접수 폼 흙토람 선택 동의 + 검정결과 페이지 흙토람 내보내기 행 필터.
// 유닛은 모듈을 직접 import하므로 실제 페이지 마크업·배선이 끊겨도 통과한다 — 여기서 빌드 산출물로 고정한다.
// 전제: `npm run build` 후 docs/ 산출물 필요.
const { test, expect } = require('@playwright/test')

const YEAR = String(new Date().getFullYear())
const consentY = '#heuktoramConsentY'
const consentN = '#heuktoramConsentN'

test.describe('퇴비 흙토람 선택 동의 라디오 (SLS-1-309)', () => {
    test.beforeEach(async ({ page }) => {
        const res = await page.goto('/compost/')
        expect(res && res.status(), 'docs/compost/ 없음 — `npm run build && npm test` 순서로 실행할 것')
            .toBeLessThan(400)
        await page.waitForFunction(() => !!window.compostManager, { timeout: 10000 })
    })

    test('라디오가 폼 안에 있고 기본은 미동의다', async ({ page }) => {
        await expect(page.locator(`#sampleForm ${consentN}`)).toBeChecked()
        await expect(page.locator(`#sampleForm ${consentY}`)).not.toBeChecked()
    })

    test('저장 → 수정 복원 → 미동의 재저장 → 초기화 왕복', async ({ page }) => {
        const r = await page.evaluate(async ({ year }) => {
            const m = window.compostManager
            m.selectedYear = year
            m.sampleLogs = []
            m.saveLogs = () => {}
            m.showToast = () => {}
            m.switchView = () => {}
            m.showRegistrationResult = () => {}
            const $ = (id) => /** @type {HTMLInputElement} */ (document.getElementById(id))
            $('receptionNumber').value = '901'
            $('name').value = '동의테스트'
            $('phoneNumber').value = '010-1234-5678'
            $('heuktoramConsentY').checked = true
            m.submitForm()
            const id = m.sampleLogs[0].id
            const savedY = m.sampleLogs[0].heuktoramOptionalConsent
            const afterNewForm = $('heuktoramConsentN').checked

            m.editSample(id)
            const restoredY = $('heuktoramConsentY').checked
            $('heuktoramConsentN').checked = true
            m.submitForm()
            const savedN = m.sampleLogs[0].heuktoramOptionalConsent

            m.sampleLogs[0].heuktoramOptionalConsent = 'Y'
            m.editSample(id)
            m.resetForm()
            const afterReset = $('heuktoramConsentN').checked
            return { savedY, afterNewForm, restoredY, savedN, afterReset, count: m.sampleLogs.length }
        }, { year: YEAR })

        expect(r).toEqual({ savedY: 'Y', afterNewForm: true, restoredY: true, savedN: 'N', afterReset: true, count: 1 })
    })
})

test.describe('검정결과 페이지 흙토람 내보내기 행 필터 (SLS-1-309)', () => {
    const logs = Array.from({ length: 3 }, (_, i) => ({
        id: `c${i}`, receptionNumber: String(101 + i), farmName: '가나농장',
        sampleType: '가축분퇴비', animalType: '돼지', farmArea: '2000', farmAreaUnit: 'm2',
        date: `${YEAR}-07-01`, isComplete: false,
    }))

    async function openAndSpy(page) {
        await page.goto('/compost-analysis/')
        await page.evaluate(({ year, logs }) => {
            localStorage.setItem(`compostSampleLogs_${year}`, JSON.stringify(logs))
            localStorage.setItem('compostAnalysis_year', year)
            localStorage.setItem('compostAnalysis_selected_ids', '[]')
        }, { year: YEAR, logs })
        await page.reload()
        await page.waitForFunction(() => !!window.compostAnalysisPage, { timeout: 10000 })
        // 실제 내보내기 모듈 배선을 확인한 뒤 파일 쓰기만 가로챈다
        await page.evaluate(() => {
            const E = window.CompostHeuktoramExport
            if (typeof E?.exportFile !== 'function') throw new Error('CompostHeuktoramExport 배선 없음')
            window.__exported = null
            E.exportFile = async (rows) => { window.__exported = rows.map(r => r.log.receptionNumber) }
        })
    }

    test('체크가 없으면 전체, 체크하면 그 행만 내보낸다 (버튼 클릭 경로)', async ({ page }) => {
        await openAndSpy(page)
        await page.click('#exportHeuktoramBtn')
        await expect.poll(() => page.evaluate(() => window.__exported)).toEqual(['101', '102', '103'])

        await page.locator('.row-checkbox[data-id="c2"]').check()
        await page.locator('.row-checkbox[data-id="c0"]').check()
        await page.click('#exportHeuktoramBtn')
        await expect.poll(() => page.evaluate(() => window.__exported)).toEqual(['101', '103'])
    })

    // codex 리뷰 MAJOR: 결과 가져오기 저장이 render()로 체크박스를 새로 만들면 선택이 사라져
    // 「체크 없음 = 전체」로 제외한 행까지 내보내졌다. 실제 importer의 저장 커밋 경로로 재렌더한다.
    test('결과 가져오기 저장(재렌더) 뒤에도 선택이 유지되어 체크한 행만 내보낸다', async ({ page }) => {
        await openAndSpy(page)
        await page.locator('.row-checkbox[data-id="c0"]').check()
        await page.locator('.row-checkbox[data-id="c2"]').check()

        await page.evaluate(() => {
            const imp = window.compostAnalysisPage.resultImporter
            imp._state.preview = { matched: [], stats: { unmatchedRows: 0 } }
            imp._commit()
        })

        await expect(page.locator('.row-checkbox[data-id="c0"]')).toBeChecked()
        await expect(page.locator('.row-checkbox[data-id="c1"]')).not.toBeChecked()
        await expect(page.locator('.row-checkbox[data-id="c2"]')).toBeChecked()
        expect(await page.locator('#selectAll').evaluate(el => el.indeterminate)).toBe(true)

        await page.click('#exportHeuktoramBtn')
        await expect.poll(() => page.evaluate(() => window.__exported)).toEqual(['101', '103'])
    })

    test('전체 선택 체크박스로 고른 행도 내보내기에 반영된다', async ({ page }) => {
        await openAndSpy(page)
        await page.locator('#selectAll').check()
        await page.locator('.row-checkbox[data-id="c1"]').uncheck()
        await page.click('#exportHeuktoramBtn')
        await expect.poll(() => page.evaluate(() => window.__exported)).toEqual(['101', '103'])
    })
})
