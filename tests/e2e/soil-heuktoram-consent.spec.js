// @ts-check
const { test, expect } = require('@playwright/test')

/**
 * SLS-1-304: 토양 접수 폼의 흙토람 선택 동의 라디오(동의/미동의).
 * 저장 → 수정 복원 → 재저장 왕복, 새 접수의 미동의 초기화, 그룹 전파를 본다.
 */

const YEAR = new Date().getFullYear()
const KEY = `soilSampleLogs_${YEAR}`
const readLogs = (page) => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), KEY)
const consentY = '#heuktoramConsentY'
const consentN = '#heuktoramConsentN'

async function fillRequired(page, name) {
    await page.fill('#name', name)
    await page.fill('#phoneNumber', '010-1234-5678')
    const lot = page.locator('.lot-address-input').first()
    await lot.fill('내성리 123')
    await lot.dispatchEvent('input')
    const crop = page.locator('.crop-direct-input').first()
    await crop.fill('고추')
    await crop.dispatchEvent('input')
    const area = page.locator('.area-direct-input').first()
    await area.fill('500')
    await area.dispatchEvent('input')
    await page.selectOption('#purpose', '일반재배')
    await page.click('.reception-method-btn[data-method="우편"]')
}

async function submit(page) {
    await page.click('#navSubmitBtn')
    await page.waitForTimeout(400)
    const modal = page.locator('#registrationResultModal')
    if (await modal.isVisible({ timeout: 1500 }).catch(() => false)) {
        await page.click('#closeResultBtn')
        await page.waitForTimeout(200)
    }
}

function record(over = {}) {
    return {
        date: `${YEAR}-03-01`, name: '동의테스트', phoneNumber: '010-1234-5678',
        address: '경북 봉화군 봉화읍 내성리', landClass1: '농가의뢰', subCategory: '밭', purpose: '일반재배',
        receptionMethod: '우편', note: '', isComplete: false, parcelIndex: 1, totalParcels: 1,
        parcels: [{ id: 'p', lotAddress: '내성리 100', isMountain: false, subLots: [],
            crops: [{ name: '고추', area: '500' }], category: '밭', purpose: '일반재배', note: '' }],
        lotAddress: '내성리 100', area: '500', cropsDisplay: '고추',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
        ...over
    }
}

async function seed(page, logs) {
    await page.goto('/soil/')
    await page.evaluate(({ k, v }) => { localStorage.clear(); localStorage.setItem(k, JSON.stringify(v)) }, { k: KEY, v: logs })
    await page.reload()
    await page.waitForLoadState('networkidle')
}

async function enterEdit(page) {
    await page.click('.nav-btn[data-view="list"]')
    await page.waitForSelector('#listView', { state: 'visible' })
    await page.locator('#logTableBody .btn-edit').first().click()
    await expect(page.locator('#formView')).toHaveClass(/active/)
    await page.waitForTimeout(200)
}

test.describe('흙토람 선택 동의 라디오 (SLS-1-304)', () => {
    test.beforeEach(({ page }) => { page.on('dialog', d => d.accept()) })

    test('기본은 미동의이고, 동의로 저장한 뒤 새 접수는 미동의로 돌아온다', async ({ page }) => {
        await seed(page, [])
        await expect(page.locator(consentN)).toBeChecked()

        await fillRequired(page, '동의접수')
        await page.check(consentY)
        await submit(page)
        let logs = await readLogs(page)
        expect(logs).toHaveLength(1)
        expect(logs[0].heuktoramOptionalConsent).toBe('Y')

        // 이전 접수자의 동의가 다음 접수로 넘어가면 안 된다
        await page.click('.nav-btn[data-view="form"]')
        await expect(page.locator(consentN)).toBeChecked()
        await expect(page.locator(consentY)).not.toBeChecked()

        // 손대지 않은 접수는 필드가 빠지지 않고 'N'으로 저장된다
        await fillRequired(page, '미동의접수')
        await submit(page)
        logs = await readLogs(page)
        expect(logs.find(l => l.name === '미동의접수')).toHaveProperty('heuktoramOptionalConsent', 'N')
    })

    test('초기화 버튼(접수번호 유지)도 미동의로 되돌린다', async ({ page }) => {
        await seed(page, [])
        await page.check(consentY)
        await page.click('#navResetBtn')
        await page.waitForTimeout(200)
        await expect(page.locator(consentN)).toBeChecked()
    })

    test('단건 수정: 저장된 동의를 복원하고 무변경 재저장해도 유지, 미동의로 바꾸면 N을 명시적으로 쓴다', async ({ page }) => {
        await seed(page, [record({ id: 's1', receptionNumber: '601', groupId: 'g-601', heuktoramOptionalConsent: 'Y' })])
        await enterEdit(page)
        await expect(page.locator(consentY)).toBeChecked()

        await submit(page)
        let logs = await readLogs(page)
        expect(logs).toHaveLength(1)
        expect(logs[0].heuktoramOptionalConsent).toBe('Y')
        // 수정 저장 뒤 cancelEditMode → resetForm 으로 빈 접수 폼이 되면 미동의다
        await page.click('.nav-btn[data-view="form"]')
        await expect(page.locator(consentN)).toBeChecked()

        await enterEdit(page)
        await expect(page.locator(consentY)).toBeChecked()
        await page.check(consentN)
        await submit(page)
        logs = await readLogs(page)
        expect(logs[0]).toHaveProperty('heuktoramOptionalConsent', 'N')
    })

    test('필드 없는 기존 레코드는 미동의로 열린다', async ({ page }) => {
        await seed(page, [record({ id: 's1', receptionNumber: '602', groupId: 'g-602' })])
        await enterEdit(page)
        await expect(page.locator(consentN)).toBeChecked()
    })

    test('그룹 수정: 동의가 그룹 전체에 같은 값으로 저장된다', async ({ page }) => {
        const group = (a, b) => [
            record({ id: 'g1', receptionNumber: '701', groupId: 'grp-7', parcelIndex: 1, totalParcels: 2, heuktoramOptionalConsent: a }),
            record({ id: 'g2', receptionNumber: '702', groupId: 'grp-7', parcelIndex: 2, totalParcels: 2, lotAddress: '내성리 200',
                parcels: [{ id: 'p2', lotAddress: '내성리 200', isMountain: false, subLots: [],
                    crops: [{ name: '벼', area: '900' }], category: '논', purpose: '일반재배', note: '' }],
                heuktoramOptionalConsent: b }),
        ]

        await seed(page, group('Y', 'Y'))
        await enterEdit(page)
        await expect(page.locator('.parcel-card')).toHaveCount(2)
        await expect(page.locator(consentY)).toBeChecked()
        await submit(page)
        let logs = await readLogs(page)
        expect(logs).toHaveLength(2)
        expect(logs.map(l => l.heuktoramOptionalConsent)).toEqual(['Y', 'Y'])

        // 값이 갈린 그룹은 미동의로 열린다 — 저장하면 그룹 전체가 N으로 맞춰진다
        await seed(page, group('Y', 'N'))
        await enterEdit(page)
        await expect(page.locator(consentN)).toBeChecked()
        await submit(page)
        logs = await readLogs(page)
        expect(logs.map(l => l.heuktoramOptionalConsent)).toEqual(['N', 'N'])
    })
})
