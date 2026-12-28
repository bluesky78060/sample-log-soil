// @ts-check
// 퇴비 접수 「액비도 함께 접수」 (SLS-1-324)
//
// 한 번 접수로 가축분퇴비 N번 + 가축분뇨발효액 N+1번 2건. 체크를 끄면 지금과 같아야 한다.
// 합성 데이터만 쓴다 — 새 브라우저 컨텍스트라 localStorage가 비어 있고 클라우드(Firebase)는 설정이 없어 꺼져 있다.
//
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
// 화면 캡처: SLS324_SHOTS=<폴더> 를 주면 저장한다(기본은 안 찍는다).
const { test, expect } = require('@playwright/test');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const XLSX = require('xlsx-js-style');
const { scanDark, freezeMotion, describe, darkInit } = require('./helpers/dark-contrast');

const YEAR = String(new Date().getFullYear());
const SHOTS = process.env.SLS324_SHOTS;

const shot = async (page, name) => {
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name), fullPage: false });
};

async function open(page, { theme = 'light', seed = [] } = {}) {
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    if (theme === 'dark') await darkInit(page);
    else await page.addInitScript(() => { try { localStorage.setItem('theme-preference', 'light'); } catch (e) { /* noop */ } });
    if (seed.length) {
        await page.addInitScript(({ rows, y }) => {
            if (!localStorage.getItem(`compostSampleLogs_${y}`)) localStorage.setItem(`compostSampleLogs_${y}`, JSON.stringify(rows));
        }, { rows: seed, y: YEAR });
    }
    await page.setViewportSize({ width: 1400, height: 1500 });
    const res = await page.goto('/compost/');
    expect(res && res.status(), 'docs/compost/ 없음 — `npm run build` 먼저').toBeLessThan(400);
    await page.waitForFunction(() => !!window.compostManager, null, { timeout: 10000 });
    await freezeMotion(page);
}

/** 합성 농가를 폼에 입력한다 (축종은 돼지) */
async function fillFarm(page, over = {}) {
    await page.fill('#name', '김농부(가명)');
    await page.fill('#phoneNumber', '010-1234-5678');
    await page.fill('#farmName', '가나농장');
    await page.fill('#farmAddressFull', '경상북도 봉화군 봉화읍 문단리 699-2');
    await page.fill('#farmArea', '2000');
    await page.click('.reception-method-btn >> nth=0');
    await pickCard(page, 'animalType', '돼지');
    await page.fill('#samplingDate', `${YEAR}-12-10`);
    await page.fill('#productionDate', `${YEAR}-12-01`);
    await page.fill('#sampleCount', '2');
    await page.fill('#rawMaterials', '돈분 70%, 톱밥 30%');
    await page.fill('#purpose', '비료사용');
    await page.fill('#note', '퇴비 비고');
    await page.fill('#businessNumber', '111-11-11111');
    await page.selectOption('#isFarm', '해당');
    await page.selectOption('#fertilizerLawApplies', '미해당');
    await page.check('#heuktoramConsentY', { force: true });
    for (const [sel, v] of Object.entries(over)) await page.fill(sel, v);
}

/** 카드형 라디오(입력은 숨겨져 있다)를 라벨 클릭으로 고른다 */
const pickCard = (page, name, value) =>
    page.locator('label.checkbox-card', { has: page.locator(`input[name="${name}"][value="${value}"]`) }).click();

const submit = (page) => page.click('#navSubmitBtn');
const stored = (page) => page.evaluate((y) => JSON.parse(localStorage.getItem(`compostSampleLogs_${y}`) || '[]'), YEAR);
const seedRow = (n, over = {}) => ({
    id: `seed-${n}`, receptionNumber: String(n), date: `${YEAR}-03-01`, name: `시드${n}(가명)`,
    phoneNumber: '010-0000-0000', sampleType: '가축분퇴비', animalType: '소', isComplete: false, ...over,
});

test.describe('액비도 함께 접수 — 끄면 지금과 같다', () => {
    test('체크하지 않으면 1건만 저장되고 pairId가 없다, 다음 번호는 N+1', async ({ page }) => {
        await open(page);
        await expect(page.locator('#liquidCompanionRow')).toBeVisible();
        await expect(page.locator('#liquidCompanionPanel')).toBeHidden();
        await fillFarm(page);
        await submit(page);
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const logs = await stored(page);
        expect(logs).toHaveLength(1);
        expect(logs[0].receptionNumber).toBe('1');
        expect(logs[0].sampleType).toBe('가축분퇴비');
        expect('pairId' in logs[0]).toBe(false);
        await expect(page.locator('#resultCompanionWrap')).toBeHidden();
        await expect(page.locator('#resultPrimaryHeading')).toBeHidden();
        await page.click('#closeResultBtn');
        await expect(page.locator('#receptionNumber')).toHaveValue('2');
    });

    test('가축분뇨발효액을 고르면 체크 행이 사라지고 체크는 풀린다 / 수정 중에도 안 보인다', async ({ page }) => {
        await open(page);
        await page.check('#includeLiquid');
        await expect(page.locator('#liquidCompanionPanel')).toBeVisible();
        await pickCard(page, 'sampleType', '가축분뇨발효액');
        await expect(page.locator('#liquidCompanionRow')).toBeHidden();
        await expect(page.locator('#includeLiquid')).not.toBeChecked();
        await pickCard(page, 'sampleType', '가축분퇴비');
        await expect(page.locator('#liquidCompanionRow')).toBeVisible();
        await expect(page.locator('#includeLiquid')).not.toBeChecked();   // 다시 켜도 체크는 풀린 채

        // 수정 모드
        await open(page, { seed: [seedRow(7)] });
        await page.evaluate(() => window.compostManager.editSample('seed-7'));
        await expect(page.locator('#liquidCompanionRow')).toBeHidden();
    });
});

test.describe('액비도 함께 접수 — 한 번에 2건', () => {
    test('번호·값 따라가기가 접수 전에 보이고, 접수하면 두 건이 함께 저장된다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#includeLiquid');
        const panel = page.locator('#liquidCompanionPanel');
        await expect(panel).toBeVisible();

        // 두 번째 번호가 접수 전에 보인다
        await expect(page.locator('#liquidReceptionNumber')).toHaveText('2');

        // 액비 칸은 퇴비 값을 따라간다 — 화면에 값이 그대로 보인다
        await expect(page.locator('#liquidSamplingDate')).toHaveValue(`${YEAR}-12-10`);
        await expect(page.locator('#liquidProductionDate')).toHaveValue(`${YEAR}-12-01`);
        await expect(page.locator('#liquidSampleCount')).toHaveValue('2');
        await expect(page.locator('#liquidRawMaterials')).toHaveValue('돈분 70%, 톱밥 30%');
        await expect(page.locator('#liquidPurpose')).toHaveValue('비료사용');
        await expect(page.locator('#liquidNote')).toHaveValue('퇴비 비고');
        await expect(page.locator('.liquid-follow[data-follow-for="purpose"]')).toHaveText('· 퇴비와 같음');

        // 액비만 다른 칸을 고친다: 용도·원료·채취일
        await page.fill('#liquidPurpose', '액비살포');
        await page.fill('#liquidRawMaterials', '돈분뇨 100%');
        await page.fill('#liquidSamplingDate', `${YEAR}-12-11`);
        await expect(page.locator('.liquid-follow[data-follow-for="purpose"]')).toHaveText('· 따로 입력');

        // 이후 퇴비 칸을 고치면: 고친 적 없는 칸은 따라가고, 따로 쓴 칸은 그대로
        await page.fill('#purpose', '비료사용(수정)');
        await page.fill('#note', '퇴비 비고(수정)');
        await expect(page.locator('#liquidPurpose')).toHaveValue('액비살포');
        await expect(page.locator('#liquidNote')).toHaveValue('퇴비 비고(수정)');
        await shot(page, 'form-panel-light.png');

        // 번호를 직접 고치면 액비 번호가 따라 바뀐다
        await page.fill('#receptionNumber', '20');
        await expect(page.locator('#liquidReceptionNumber')).toHaveText('21');
        await page.fill('#receptionNumber', '1');
        await expect(page.locator('#liquidReceptionNumber')).toHaveText('2');

        await submit(page);

        // 결과 창: 2건
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        await expect(page.locator('#resultPrimaryHeading')).toHaveText('① 가축분퇴비 · 접수번호 1');
        await expect(page.locator('#resultCompanionHeading')).toHaveText('② 가축분뇨발효액 · 접수번호 2');
        await expect(page.locator('#resultTableBody tr')).not.toHaveCount(0);
        await expect(page.locator('#resultCompanionBody tr')).not.toHaveCount(0);
        await expect(page.locator('#resultCompanionBody')).toContainText('액비살포');
        await expect(page.locator('#resultTableBody')).toContainText('비료사용(수정)');
        await shot(page, 'result-two-light.png');

        // 저장: 한 번에 2건, 같은 pairId
        const logs = await stored(page);
        expect(logs).toHaveLength(2);
        const [c, l] = [logs.find(x => x.sampleType === '가축분퇴비'), logs.find(x => x.sampleType === '가축분뇨발효액')];
        expect([c.receptionNumber, l.receptionNumber]).toEqual(['1', '2']);
        expect(c.id).not.toBe(l.id);
        expect(c.pairId).toBeTruthy();
        expect(l.pairId).toBe(c.pairId);
        for (const k of ['date', 'name', 'phoneNumber', 'farmName', 'farmAddress', 'farmArea', 'farmAreaUnit', 'animalType',
            'receptionMethod', 'businessNumber', 'isFarm', 'fertilizerLawApplies', 'heuktoramOptionalConsent', 'applicantType']) {
            expect(l[k], k).toEqual(c[k]);
        }
        expect(c).toMatchObject({ animalType: '돼지', heuktoramOptionalConsent: 'Y', isFarm: '해당', fertilizerLawApplies: '미해당',
            sampleCount: '2', samplingDate: `${YEAR}-12-10`, productionDate: `${YEAR}-12-01`, rawMaterials: '돈분 70%, 톱밥 30%',
            purpose: '비료사용(수정)', note: '퇴비 비고(수정)', farmArea: '2000' });
        expect(l).toMatchObject({ sampleCount: '2', samplingDate: `${YEAR}-12-11`, productionDate: `${YEAR}-12-01`,
            rawMaterials: '돈분뇨 100%', purpose: '액비살포', note: '퇴비 비고(수정)' });

        // 접수 뒤: 다음 번호 N+2, 체크 해제, 패널 닫힘, 액비 칸 초기화
        await page.click('#closeResultBtn');
        await expect(page.locator('#receptionNumber')).toHaveValue('3');
        await expect(page.locator('#includeLiquid')).not.toBeChecked();
        await expect(panel).toBeHidden();
        await page.check('#includeLiquid');
        await expect(page.locator('.liquid-follow[data-follow-for="purpose"]')).toHaveText('· 퇴비와 같음');
        await expect(page.locator('#liquidPurpose')).toHaveValue('');
    });

    test('N 또는 N+1이 이미 쓰인 번호면 저장 전에 알리고 아무것도 저장하지 않는다', async ({ page }) => {
        await open(page, { seed: [seedRow(5), seedRow(6)] });
        await fillFarm(page);
        await page.check('#includeLiquid');
        await expect(page.locator('#receptionNumber')).toHaveValue('7');
        await expect(page.locator('#liquidNumberWarning')).toBeHidden();

        // N(5)과 N+1(6)이 모두 겹친다 (N+1만 겹치는 경우는 유닛 테스트)
        await page.fill('#receptionNumber', '5');
        await expect(page.locator('#liquidNumberWarning')).toBeVisible();
        await expect(page.locator('#liquidNumberWarning')).toContainText('5번·6번은 이미 접수된 번호');
        await submit(page);
        expect(await stored(page)).toHaveLength(2);
        await expect(page.locator('#registrationResultModal')).toBeHidden();

        // N만 겹친다 / 숫자가 아니다
        await page.fill('#receptionNumber', '6');
        await expect(page.locator('#liquidNumberWarning')).toContainText('6번은 이미 접수된 번호');
        await submit(page);
        expect(await stored(page)).toHaveLength(2);
        await page.fill('#receptionNumber', '12-1');
        await expect(page.locator('#liquidNumberWarning')).toContainText('숫자가 아니면');
        await submit(page);
        expect(await stored(page)).toHaveLength(2);
        await shot(page, 'form-warning-light.png');

        // 고치면 저장된다
        await page.fill('#receptionNumber', '30');
        await expect(page.locator('#liquidNumberWarning')).toBeHidden();
        await submit(page);
        const logs = await stored(page);
        expect(logs.map(l => l.receptionNumber).sort()).toEqual(['30', '31', '5', '6']);
    });

    test('체크를 켰다 끈 뒤 숨은 액비 칸에 잘못된 값이 남아도 단건 접수·수정이 막히지 않는다 (코드리뷰 MAJOR)', async ({ page }) => {
        await open(page, { seed: [seedRow(7)] });
        await fillFarm(page);
        await page.check('#includeLiquid');
        await page.fill('#liquidSampleCount', '0');                 // min=1 위반
        await page.uncheck('#includeLiquid');
        await submit(page);
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect(await stored(page)).toHaveLength(2);                 // 시드 1 + 새 1
        await page.click('#closeResultBtn');

        // 수정 모드(체크 칸이 숨는다)에서도
        await page.check('#includeLiquid');
        await page.fill('#liquidSampleCount', '0');
        await page.evaluate(() => window.compostManager.editSample('seed-7'));
        await page.fill('#purpose', '수정된 용도');
        await submit(page);
        const logs = await stored(page);
        expect(logs.find(l => l.id === 'seed-7').purpose).toBe('수정된 용도');
    });

    test('모두 퇴비 값으로 되돌리기 / 초기화 / 연도 바꿈 뒤 번호 표시', async ({ page }) => {
        await open(page, { seed: [seedRow(7)] });
        await fillFarm(page);
        await page.check('#includeLiquid');
        await page.fill('#liquidPurpose', '액비살포');
        await page.click('#liquidFollowAllBtn');
        await expect(page.locator('#liquidPurpose')).toHaveValue('비료사용');
        await expect(page.locator('.liquid-follow[data-follow-for="purpose"]')).toHaveText('· 퇴비와 같음');

        // 연도를 바꾸면 접수번호가 코드로 다시 채워진다 — 액비 번호 표시도 따라와야 한다
        await expect(page.locator('#liquidReceptionNumber')).toHaveText('9');
        await page.evaluate(async (y) => { await window.compostManager.loadYearData(String(Number(y) + 1)); }, YEAR);
        await expect(page.locator('#receptionNumber')).toHaveValue('1');
        await expect(page.locator('#liquidReceptionNumber')).toHaveText('2');

        // 초기화 버튼
        await page.fill('#liquidPurpose', '또 따로');
        await page.evaluate(() => { window.confirm = () => true; });
        await page.click('#navResetBtn');
        await expect(page.locator('#includeLiquid')).not.toBeChecked();
        await expect(page.locator('#liquidCompanionPanel')).toBeHidden();
    });

    test('결과 창 엑셀: 단건은 1시트, 2건은 퇴비·액비 2시트', async ({ page }) => {
        await open(page);
        const sheets = async (pair) => {
            await fillFarm(page);
            if (pair) await page.check('#includeLiquid');
            await submit(page);
            const [download] = await Promise.all([page.waitForEvent('download'), page.click('#exportResultBtn')]);
            const wb = XLSX.read(await readFile(await download.path()), { type: 'buffer' });
            const name = download.suggestedFilename();
            await page.click('#closeResultBtn');
            return { names: wb.SheetNames, name };
        };
        const single = await sheets(false);
        expect(single.names).toEqual(['접수확인서']);
        const pair = await sheets(true);
        expect(pair.names).toEqual(['접수확인서(퇴비)', '접수확인서(액비)']);
        expect(pair.name).toMatch(/_2-3_/);
    });

    test('닭·오리 등이면 액비처방용 제한을 알리되 접수는 막지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#includeLiquid');
        await expect(page.locator('#liquidAnimalNotice')).toBeHidden();
        await pickCard(page, 'animalType', '닭·오리 등');
        await expect(page.locator('#liquidAnimalNotice')).toBeVisible();
        await expect(page.locator('#liquidAnimalNotice')).toContainText('돼지·소·기타');
        await submit(page);
        expect(await stored(page)).toHaveLength(2);
    });

    test('수정·삭제는 건별로 — 한 건을 지우거나 고쳐도 짝은 그대로다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#includeLiquid');
        await submit(page);
        await page.click('#closeResultBtn');
        const [c0, l0] = (await stored(page)).sort((a, b) => a.receptionNumber - b.receptionNumber);

        // 액비 건 수정: 용도만 고쳐 저장 → 퇴비 건·pairId는 그대로
        await page.evaluate((id) => window.compostManager.editSample(id), l0.id);
        await expect(page.locator('#liquidCompanionRow')).toBeHidden();
        await page.fill('#purpose', '액비 용도 수정');
        await page.evaluate(() => { window.confirm = () => true; });
        await submit(page);
        let logs = await stored(page);
        const c1 = logs.find(x => x.id === c0.id);
        const l1 = logs.find(x => x.id === l0.id);
        expect(c1).toEqual(c0);
        expect(l1.purpose).toBe('액비 용도 수정');
        expect(l1.pairId).toBe(c0.pairId);

        // 액비 건만 삭제
        await page.evaluate(async (id) => {
            window.confirm = () => true;
            await window.compostManager.deleteSample(id);
        }, l0.id);
        logs = await stored(page);
        expect(logs.map(x => x.id)).toEqual([c0.id]);
    });
});

test.describe('흙토람 퇴비 엑셀 — 함께 접수한 2건이 2행으로', () => {
    test('각자 시료번호(K)·시료종류(AA)·채취일(W)·용도(AD)로 나온다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#includeLiquid');
        await page.fill('#liquidPurpose', '액비살포');
        await page.fill('#liquidSamplingDate', `${YEAR}-12-11`);
        await submit(page);
        await page.click('#closeResultBtn');

        const res = await page.goto('/compost-analysis/');
        expect(res && res.status()).toBeLessThan(400);
        await page.waitForFunction(() => !!window.compostAnalysisPage && window.compostAnalysisPage.rows?.length === 2, null, { timeout: 10000 });
        const [download] = await Promise.all([
            page.waitForEvent('download'),
            page.click('#exportHeuktoramBtn'),
        ]);
        const buf = await readFile(await download.path());
        const wb = XLSX.read(buf, { type: 'buffer' });
        const ws = wb.Sheets['검정정보일괄입력'];
        const cell = (r, col) => String(ws[XLSX.utils.encode_cell({ r, c: XLSX.utils.decode_col(col) })]?.v ?? '');

        const rows = [4, 5].map(r => ({ K: cell(r, 'K'), AA: cell(r, 'AA'), W: cell(r, 'W'), AD: cell(r, 'AD'), L: cell(r, 'L'), AB: cell(r, 'AB') }));
        rows.sort((a, b) => Number(a.K) - Number(b.K));
        expect(rows).toEqual([
            { K: '1', AA: '가축분퇴비', W: `${YEAR}-12-10`, AD: '비료사용', L: '김농부(가명)', AB: '돼지' },
            { K: '2', AA: '가축분뇨발효액', W: `${YEAR}-12-11`, AD: '액비살포', L: '김농부(가명)', AB: '돼지' },
        ]);
        expect(cell(6, 'K')).toBe('');
    });
});

test.describe('가독성 — 라이트·다크 모두', () => {
    for (const theme of ['light', 'dark']) {
        test(`${theme}: 액비 패널(경고·안내 포함)과 2건 결과 창의 글자 대비`, async ({ page }) => {
            await open(page, { theme, seed: [seedRow(5), seedRow(6)] });
            expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe(theme === 'dark' ? 'dark' : 'light');
            await fillFarm(page);
            await page.check('#includeLiquid');
            await page.fill('#liquidPurpose', '액비살포');           // 「따로 입력」 표시도 보이게
            await pickCard(page, 'animalType', '닭·오리 등');   // 안내 문구
            await page.fill('#receptionNumber', '5');                // 경고 문구
            await expect(page.locator('#liquidNumberWarning')).toBeVisible();
            await expect(page.locator('#liquidAnimalNotice')).toBeVisible();

            const panelText = await scanDark(page, { root: '#liquidCompanionRow' });
            expect(panelText, `${theme} 패널 글자 대비 미달\n${describe(panelText)}`).toEqual([]);
            if (theme === 'dark') {
                const light = await scanDark(page, { root: '#liquidCompanionRow', light: true });
                expect(light, `다크인데 밝은 면\n${describe(light)}`).toEqual([]);
            }
            await shot(page, `form-panel-${theme}-warn.png`);

            await page.fill('#receptionNumber', '30');
            await submit(page);
            await expect(page.locator('#resultCompanionWrap')).toBeVisible();
            const modalText = await scanDark(page, { root: '#registrationResultModal' });
            expect(modalText, `${theme} 결과 창 글자 대비 미달\n${describe(modalText)}`).toEqual([]);
            if (theme === 'dark') {
                const light = await scanDark(page, { root: '#registrationResultModal .modal-content', light: true });
                expect(light, `다크인데 밝은 면\n${describe(light)}`).toEqual([]);
            }
            await shot(page, `result-two-${theme}.png`);
        });
    }
});

test.describe('저장 직전 검증·저장 실패 (PR #22 codexa 리뷰 MAJOR-1·2)', () => {
    /** 다른 창이 쓴 저장소를 이 창이 아직 모르는 상황을 만든다 — storage·focus 갱신을 앱보다 먼저 가로챈다 */
    const stale = (page) => page.addInitScript(() => {
        for (const type of ['storage', 'focus']) window.addEventListener(type, (e) => e.stopImmediatePropagation());
    });

    test('다른 창이 먼저 접수한 번호는, 이 창이 아직 몰라도 저장 직전에 다시 읽어 막는다 — 앞의 쌍을 덮어쓰지 않는다', async ({ page, context }) => {
        await stale(page);
        const pageB = await context.newPage();
        await stale(pageB);
        await open(page);
        await open(pageB);

        // A창: 1·2번 쌍 접수
        await fillFarm(page);
        await page.check('#includeLiquid');
        await submit(page);
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        const first = await stored(page);
        expect(first.map(l => l.receptionNumber).sort()).toEqual(['1', '2']);

        // B창은 갱신 신호를 못 받았다 — 아직 1번을 보여 주고 있고 자기 목록은 비어 있다
        expect(await pageB.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        await expect(pageB.locator('#receptionNumber')).toHaveValue('1');
        await fillFarm(pageB, { '#name': '다른창(가명)' });
        await pageB.check('#includeLiquid');
        await submit(pageB);

        // 저장하지 않고 알린다 — 앞의 두 건은 그대로
        await expect(pageB.locator('#registrationResultModal')).toBeHidden();
        await expect(pageB.locator('#liquidNumberWarning')).toContainText('1번·2번은 이미 접수된 번호');
        const after = await stored(pageB);
        expect(after.map(l => l.id).sort()).toEqual(first.map(l => l.id).sort());
        // 최신 목록을 읽어 왔으므로 이 창도 A의 두 건을 이제 안다
        expect(await pageB.evaluate(() => window.compostManager.sampleLogs.length)).toBe(2);

        // 번호를 고치면 A의 두 건을 보존한 채 4건이 된다
        await pageB.fill('#receptionNumber', '3');
        await submit(pageB);
        await expect(pageB.locator('#registrationResultModal')).toBeVisible();
        const all = await stored(pageB);
        expect(all.map(l => l.receptionNumber).sort()).toEqual(['1', '2', '3', '4']);
    });

    /** localStorage 쓰기를 용량 초과로 만든다. 클라우드는 켜진 것으로 꾸며 호출 여부를 센다 */
    const breakStorage = (page) => page.evaluate(() => {
        window.__cloudCalls = 0;
        window.firestoreDb = { isEnabled: () => true, batchSave: async () => { window.__cloudCalls++; return true; } };
        const orig = Storage.prototype.setItem;
        window.__restoreStorage = () => { Storage.prototype.setItem = orig; };
        Storage.prototype.setItem = function (k, v) {
            if (String(k).startsWith('compostSampleLogs_')) throw new DOMException('quota', 'QuotaExceededError');
            return orig.call(this, k, v);
        };
    });

    test('저장 공간이 부족하면 성공 안내·폼 초기화 없이, 2건 모두 남기지 않고, 클라우드에도 보내지 않는다', async ({ page }) => {
        await open(page);
        await fillFarm(page);
        await page.check('#includeLiquid');
        await page.fill('#liquidPurpose', '액비살포');
        await breakStorage(page);
        await submit(page);

        await expect(page.locator('#registrationResultModal')).toBeHidden();
        await expect(page.locator('.toast').filter({ hasText: '등록되었습니다' })).toHaveCount(0);
        await expect(page.locator('.toast').filter({ hasText: '2건 모두 등록되지 않았습니다' })).toBeVisible();
        // 입력은 그대로 — 다시 시도할 수 있다
        await expect(page.locator('#name')).toHaveValue('김농부(가명)');
        await expect(page.locator('#includeLiquid')).toBeChecked();
        await expect(page.locator('#liquidPurpose')).toHaveValue('액비살포');
        await expect(page.locator('#receptionNumber')).toHaveValue('1');
        // 메모리에도 저장소에도 클라우드에도 없다
        expect(await page.evaluate(() => window.compostManager.sampleLogs.length)).toBe(0);
        expect(await page.evaluate(() => window.__cloudCalls)).toBe(0);

        // 공간이 생기면 같은 입력으로 접수된다
        await page.evaluate(() => window.__restoreStorage());
        await submit(page);
        await expect(page.locator('#registrationResultModal')).toBeVisible();
        expect((await stored(page)).map(l => l.receptionNumber).sort()).toEqual(['1', '2']);
    });

    test('연도 전환 때 클라우드 병합본이 로컬에 못 써졌어도, 다음 저장소 재읽기가 메모리를 낡은 목록으로 되돌리지 않는다', async ({ page }) => {
        await open(page);
        // 병합본(2건)은 메모리에만 있고 저장소에는 1건뿐인 상태를 만든다 — 로컬 쓰기 실패 뒤의 모습
        const kept = await page.evaluate((y) => {
            const m = window.compostManager;
            const key = m.getStorageKey(String(y));
            localStorage.setItem(key, JSON.stringify([{ id: 's1', receptionNumber: '1', sampleType: '가축분퇴비' }]));
            m.sampleLogs = [
                { id: 's1', receptionNumber: '1', sampleType: '가축분퇴비' },
                { id: 'c2', receptionNumber: '2', sampleType: '가축분퇴비' },
            ];
            // 로드는 기준값으로 「실제로 저장소에 남은 쪽」(1건)을 기억한다 (BaseSampleManager._cacheMergedLogs, SLS-1-325)
            m._rememberStoredLogs(key, localStorage.getItem(key));
            m.refreshFromStorage();
            return m.sampleLogs.length;
        }, YEAR);
        expect(kept).toBe(2);
    });
});

// SLS-1-324 때 재현만 해 두었던 결함을 SLS-1-325에서 고쳤다 — 저장값은 그대로 두고 집계·표시에서 합친다.
test.describe('통계 — 시료종류·축종의 옛 표기를 한 막대로 합친다 (SLS-1-325)', () => {
    test('저장값 「가축분뇨발효액」·「가축분액비」는 한 막대, 「닭·오리 등」·「닭/오리」도 한 막대다', async ({ page }) => {
        await open(page, { seed: [
            seedRow(1, { sampleType: '가축분퇴비', animalType: '돼지' }),
            seedRow(2, { sampleType: '가축분뇨발효액', animalType: '돼지' }),
            seedRow(3, { sampleType: '가축분뇨발효액', animalType: '닭·오리 등' }),
            seedRow(4, { sampleType: '가축분액비', animalType: '닭/오리' }),
        ] });
        const result = await page.evaluate(() => {
            const m = window.compostManager;
            m.showStatistics();
            const bars = [...document.querySelectorAll('#statsByCompostType > *')]
                .map(el => el.textContent.replace(/\s+/g, ' ').trim());
            const animals = [...document.querySelectorAll('#statsByAnimalType > *')]
                .map(el => el.textContent.replace(/\s+/g, ' ').trim());
            return { bars, animals };
        });
        const joined = result.bars.join(' | ');
        expect(joined).toMatch(/가축분뇨발효액\s*3/);
        expect(joined).not.toContain('가축분액비');
        const animals = result.animals.join(' | ');
        expect(animals).toMatch(/닭·오리 등\s*2/);
        expect(animals).not.toContain('닭/오리');
        // 저장된 옛 값은 바꾸지 않는다
        const stored = await page.evaluate((y) => JSON.parse(localStorage.getItem(`compostSampleLogs_${y}`)), YEAR);
        expect(stored.find(l => l.id === 'seed-4')).toMatchObject({ sampleType: '가축분액비', animalType: '닭/오리' });
        // 목록 배지도 같은 이름으로 보인다
        await page.evaluate(() => window.compostManager.switchView('list'));
        const row = page.locator('#logTableBody tr', { hasText: '시드4(가명)' }).first();
        await expect(row).toContainText('가축분뇨발효액');
        await expect(row).toContainText('닭·오리 등');
    });
});
