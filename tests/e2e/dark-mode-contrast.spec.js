// @ts-check
// SLS-1-323: 다크 모드에서 글자가 안 보이는 곳이 없어야 한다
//
// 발단: 다크 모드에서 목록 행에 마우스를 올리면 오른쪽 고정 「관리」 칸만 흰 배경이 돼
//       「수정」「삭제」가 사라졌고, 주소 검색 결과는 흰 바탕에 흰 글자였다.
//       둘 다 **라이트용 규칙이 다크 규칙을 명시도로 이긴** 것이다 — 눈으로는 상태마다
//       돌려 봐야 해서 놓치기 쉽다.
//
// 그래서 화면·상태별로 **실제 계산된 색의 대비를 잰다**(helpers/dark-contrast.js).
// 시나리오마다 두 가지를 본다: 글자 대비 미달 / 다크인데 남은 밝은 면.
//
// 변이 검증: 이 파일은 수정 전 빌드에서 시나리오 대부분이 실패해야 한다.
//   - 완료 행 고정 칸(1.05)·등록 결과표(1.15)·통계 모달 카드·설정 인라인 색 등
//   - 한 시나리오가 통과한다고 다른 시나리오의 수정이 증명되지는 않는다.
//
// ⚠️ docs/ 빌드 산출물 대상 — `npm run build` 먼저.
// ⚠️ 못 보는 것: `<option>` 팝업의 실제 색, 배경 이미지, 인쇄물(인쇄·라벨·성적서 색은 일부러 안 건드린다).
const { test, expect } = require('@playwright/test');
const { scanDark, freezeMotion, describe, darkInit } = require('./helpers/dark-contrast');

const YEAR = new Date().getFullYear();

const soilRows = () => {
    const mk = (i, o = {}) => ({
        id: `s${i}`, receptionNumber: String(i), date: `${YEAR}-03-${String(10 + i).padStart(2, '0')}`,
        name: `홍길동${i} (가명)`, phoneNumber: `010-0000-000${i}`, address: `(36100) 경상북도 봉화군 봉화읍 가나리 12${i}`,
        addressPostcode: '36100', addressRoad: `경상북도 봉화군 봉화읍 봉화로 ${i}`, addressDetail: '가나리',
        subCategory: i % 2 ? '일반농경지' : '성토', purpose: '작물재배', receptionMethod: '방문', note: i === 2 ? '비고 메모' : '',
        landClass1: '농가의뢰', groupId: `g${i}`, parcelIndex: 1, totalParcels: 1,
        lotAddress: `경상북도 봉화군 봉화읍 가나리 12${i}`, area: '1500', cropsDisplay: '사과',
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), isComplete: false,
        parcels: [{ id: `p${i}`, lotAddress: `경상북도 봉화군 봉화읍 가나리 12${i}`, isMountain: false, subLots: [], crops: [{ name: '사과', area: '1500' }], category: '일반농경지', purpose: '작물재배', note: '' }],
        ...o,
    });
    return [
        mk(1), mk(2), mk(3, { isComplete: true }),
        // 묶음(같은 groupId 두 필지)
        mk(4, { groupId: 'gg', parcelIndex: 1, totalParcels: 2 }),
        mk(5, { groupId: 'gg', parcelIndex: 2, totalParcels: 2, receptionNumber: '4-1' }),
        mk(6, { isComplete: true }), mk(7), mk(8),
    ];
};

const compostRows = () => [1, 2, 3, 4, 5].map((i) => ({
    id: `c${i}`, receptionNumber: String(i), date: `${YEAR}-04-0${i}`, name: `김농부${i} (가명)`, phoneNumber: `010-1111-000${i}`,
    address: `(36100) 경상북도 봉화군 봉화읍 가나리 3${i}`, farmName: `농장${i}`, isComplete: i === 3,
    lotAddress: `경상북도 봉화군 봉화읍 가나리 3${i}`,
    // 시료 종류·축종이 있어야 검정결과 모달이 항목(입력칸)을 만들고 목록에 축종 배지가 뜬다
    sampleType: i % 2 ? '가축분퇴비' : '가축분뇨발효액', animalType: ['cow', 'pig', 'chicken', 'other', 'cow'][i - 1],
}));

/** 합성 데이터만 — 실제 데이터 폴더·클라우드는 열지 않는다(새 컨텍스트라 localStorage가 비어 있다) */
async function open(page, path, { seed = true, wide = false } = {}) {
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    await darkInit(page);
    if (seed) {
        await page.addInitScript(({ soil, compost, y }) => {
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(soil));
            localStorage.setItem(`compostSampleLogs_${y}`, JSON.stringify(compost));
            // 보관 기간을 넘긴 연도 — 설정의 연도별 삭제 목록에 「삭제 권장」 행이 나온다
            localStorage.setItem(`soilSampleLogs_${y - 4}`, JSON.stringify([{ id: 'o1', receptionNumber: '1', name: '옛자료' }]));
        }, { soil: soilRows(), compost: compostRows(), y: YEAR });
    }
    if (wide) await page.setViewportSize({ width: 1600, height: 1300 });
    const res = await page.goto(path);
    expect(res && res.status(), `docs${path} 없음 — \`npm run build\` 먼저`).toBeLessThan(400);
    await page.waitForLoadState('networkidle');
    await freezeMotion(page);
    expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), '다크 테마가 적용돼야 한다').toBe('dark');
}

/** 글자 대비와 남은 밝은 면을 함께 단언한다 */
async function expectReadable(page, label, opts = {}) {
    const text = await scanDark(page, opts);
    expect(text, `${label}: 글자 대비 미달\n${describe(text)}`).toEqual([]);
    const light = await scanDark(page, { ...opts, light: true });
    expect(light, `${label}: 다크인데 밝은 면\n${describe(light)}`).toEqual([]);
}

async function toList(page, kind) {
    const mgr = kind === 'soil' ? 'soilManager' : 'compostManager';
    await page.waitForFunction((m) => !!window[m], mgr);
    await page.evaluate((m) => window[m].switchView('list'), mgr);
    await page.waitForSelector('#listView tbody tr');
    await page.selectOption('#completedFilter', '').catch(() => {});
    await page.waitForTimeout(250);
}

async function hoverRow(page, selector) {
    const box = await page.locator(selector).first().boundingBox();
    if (!box) throw new Error(`행을 못 찾음: ${selector}`);
    await page.mouse.move(box.x + 150, box.y + box.height / 2);
    await page.waitForTimeout(150);
}

test.describe('다크 모드 대비 — 목록 (완료 행·마우스 올림·선택·고정 칸)', () => {
    for (const kind of ['soil', 'compost']) {
        test(`${kind}: 목록 기본 상태(완료 행 포함)`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await toList(page, kind);
            await expectReadable(page, `${kind} 목록`);
        });

        test(`${kind}: 완료 행에 마우스를 올리면 고정 칸도 읽힌다`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await toList(page, kind);
            await hoverRow(page, '#listView tbody tr.row-completed');
            await expectReadable(page, `${kind} 완료 행 hover`, { root: '#listView tbody tr.row-completed' });
        });

        test(`${kind}: 보통 행에 마우스를 올려도 관리 칸이 읽힌다`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await toList(page, kind);
            await hoverRow(page, '#listView tbody tr:not(.row-completed):not(.farm-separator)');
            await expectReadable(page, `${kind} 보통 행 hover`);
        });

        test(`${kind}: 고정 칸은 불투명하다(가로 스크롤 때 밑이 비치지 않는다)`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await toList(page, kind);
            // 마우스 올림·완료 상태의 고정 칸 배경이 반투명이면 스크롤되는 열이 비쳐 보인다
            const sel = '#listView tbody tr.row-completed';
            for (const hover of [false, true]) {
                if (hover) await hoverRow(page, sel); else await page.mouse.move(0, 0);
                const bad = await page.evaluate((s) => {
                    const tr = document.querySelector(s);
                    return [...tr.querySelectorAll('td.sticky-col')].map((td) => {
                        const m = getComputedStyle(td).backgroundColor.match(/rgba?\(([^)]+)\)/);
                        const p = m[1].split(',').map(Number);
                        return { cls: td.className, a: p.length > 3 ? p[3] : 1 };
                    }).filter((x) => x.a < 1);
                }, sel);
                expect(bad, `${kind} 고정 칸이 반투명 (hover=${hover})`).toEqual([]);
            }
        });
    }

    test('soil: 행을 선택하고 일괄 버튼에 올리거나 초점을 줘도 읽힌다', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await toList(page, 'soil');
        await page.locator('#listView tbody tr td.col-checkbox input').nth(0).check();
        await page.locator('#listView tbody tr td.col-checkbox input').nth(1).check();
        await expectReadable(page, 'soil 선택 행');
        for (const id of ['btnBulkComplete', 'btnBulkDelete', 'btnBulkMailDate']) {
            await page.hover(`#${id}`);
            await expectReadable(page, `soil ${id} hover`);
        }
        await page.focus('#btnBulkMailDate');
        await expectReadable(page, 'soil 일괄 버튼 초점');
    });

    test('soil: 전체 보기와 가로 스크롤 상태', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await toList(page, 'soil');
        await page.evaluate(() => document.querySelector('#listView table').classList.add('full-view'));
        await page.evaluate(() => { document.querySelector('#listView .table-wrapper').scrollLeft = 300; });
        await expectReadable(page, 'soil 전체 보기 + 스크롤');
    });

    test('compost: 열 전환(기본/전체 보기) 버튼과 판정 버튼', async ({ page }) => {
        await open(page, '/compost/', { wide: true });
        await toList(page, 'compost');
        await page.click('#toggleColumnsBtn');
        await expectReadable(page, 'compost 열 전환 활성');
    });

    for (const kind of ['soil', 'compost']) {
        test(`${kind}: 빈 목록(빈 상태 안내)`, async ({ page }) => {
            await open(page, `/${kind}/`, { seed: false, wide: true });
            // 빈 목록에는 행이 없어 toList의 행 대기가 걸리므로 직접 전환한다
            const mgr = kind === 'soil' ? 'soilManager' : 'compostManager';
            await page.waitForFunction((m) => !!window[m], mgr);
            await page.evaluate((m) => window[m].switchView('list'), mgr);
            await page.waitForTimeout(300);
            await expectReadable(page, `${kind} 빈 목록`);
        });
    }
});

test.describe('다크 모드 대비 — 접수 화면·모달·토스트·드롭다운', () => {
    for (const kind of ['soil', 'compost']) {
        test(`${kind}: 접수 폼 기본·필수 표시·빈 제출`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await expectReadable(page, `${kind} 접수 폼`);
            await page.evaluate(() => { const b = document.getElementById('navSubmitBtn'); b && b.click(); });
            await page.waitForTimeout(300);
            await expectReadable(page, `${kind} 빈 제출 후`);
        });

        test(`${kind}: 토스트 네 종류`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await page.evaluate(() => ['success', 'error', 'warning', 'info'].forEach((t) => window.showToast(`토스트 ${t}`, t, 60000)));
            await expectReadable(page, `${kind} 토스트`);
        });

        test(`${kind}: 파트 선택 드롭다운`, async ({ page }) => {
            await open(page, `/${kind}/`, { wide: true });
            await page.evaluate(() => {
                const m = document.querySelector('.brand-dropdown-menu');
                m.classList.add('show', 'open', 'active'); m.style.display = 'block'; m.style.opacity = '1'; m.style.visibility = 'visible';
            });
            await expectReadable(page, `${kind} 드롭다운`, { root: '.brand-dropdown-menu' });
        });
    }

    // 모달은 하나씩 연다. 각 모달의 초기 내용 + (있으면) 데이터가 채워진 상태.
    const MODALS = {
        soil: ['cropAreaModal', 'listSearchModal', 'mailDateModal', 'registrationResultModal', 'statisticsModal', 'regionSelectionModal'],
        compost: ['statsModal', 'listSearchModal', 'mailDateModal', 'excelImportModal', 'compostAnalysisModal', 'registrationResultModal'],
    };
    for (const kind of ['soil', 'compost']) {
        for (const id of MODALS[kind]) {
            test(`${kind}: 모달 #${id}`, async ({ page }) => {
                await open(page, `/${kind}/`, { wide: true });
                const exists = await page.evaluate((i) => !!document.getElementById(i), id);
                expect(exists, `#${id} 없음 — 시나리오가 낡았다`).toBe(true);
                await page.evaluate((i) => {
                    const m = document.getElementById(i);
                    m.classList.remove('hidden'); m.style.display = 'flex'; m.style.opacity = '1'; m.style.visibility = 'visible';
                }, id);
                // 강제로 켠 모달이 실제로 보여야 스캐너가 건너뛰지 않는다(안 보이면 0건으로 '통과'해 버린다)
                await expect(page.locator(`#${id}`), `#${id}가 보이지 않는다`).toBeVisible();
                await expectReadable(page, `${kind} #${id}`, { root: `#${id}` });
            });
        }
    }

    test('soil: 등록 결과 모달에 값이 채워진 상태(머리칸·표)', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await page.waitForFunction(() => !!window.soilManager && window.soilManager.sampleLogs.length > 0);
        await page.evaluate(() => window.soilManager.showRegistrationResult(window.soilManager.sampleLogs[0]));
        await expectReadable(page, 'soil 등록 결과', { root: '#registrationResultModal' });
    });

    test('soil: 통계 모달에 데이터가 있을 때(카드·막대·분기 요약)', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await toList(page, 'soil');
        await page.click('#btnStatistics');
        await page.waitForTimeout(400);
        await expectReadable(page, 'soil 통계', { root: '#statisticsModal' });
    });

    test('compost: 통계 모달에 데이터가 있을 때', async ({ page }) => {
        await open(page, '/compost/', { wide: true });
        await toList(page, 'compost');
        await page.click('#statsBtn');
        await page.waitForTimeout(400);
        await expectReadable(page, 'compost 통계', { root: '#statsModal' });
    });

    test('compost: 검정결과(부숙도) 모달에 시료가 열린 상태', async ({ page }) => {
        await open(page, '/compost/', { wide: true });
        await toList(page, 'compost');
        // ⚠️ `.btn-result`는 판정(적합/부적합) 토글이지 모달 여는 버튼이 아니다 — 열린 것을 확인하고 잰다
        await page.locator('#listView .btn-analysis-open').first().click();
        await expect(page.locator('#compostAnalysisModal')).toBeVisible();
        await expect(page.locator('#compostAnalysisModal .ca-result-input').first()).toBeVisible();
        await expectReadable(page, 'compost 검정결과 모달', { root: '#compostAnalysisModal' });
    });

    test('compost: 검정결과 모달의 기준 비교 표시(✓·✕는 JS가 글자색을 인라인으로 박는다)', async ({ page }) => {
        await open(page, '/compost/', { wide: true });
        await toList(page, 'compost');
        await page.locator('#listView .btn-analysis-open').first().click();
        await expect(page.locator('#compostAnalysisModal')).toBeVisible();
        for (const value of ['999999', '0.1']) {
            await page.evaluate((v) => {
                document.querySelectorAll('#compostAnalysisModal .ca-result-input').forEach((el) => {
                    el.value = v; el.dispatchEvent(new Event('input', { bubbles: true }));
                });
            }, value);
            const marks = await page.locator('#compostAnalysisModal td span[style*="color"]').count();
            expect(marks, `기준 비교 표시가 있어야 잰다(${value})`).toBeGreaterThan(0);
            await expectReadable(page, `compost 검정결과 기준 비교(${value})`, { root: '#compostAnalysisModal' });
            // ✓·✕는 기호만 있는 글자라 expectReadable이 건너뛴다 — 따로 잰다
            const symbols = await scanDark(page, { root: '#compostAnalysisModal', symbolsOnly: true });
            expect(symbols.length, `✓/✕ 기호를 찾아 재야 한다(${value})`).toBeGreaterThanOrEqual(marks);
            const weak = symbols.filter((x) => x.ratio < x.min);
            expect(weak, `기호 대비 미달(${value})\n${weak.map((x) => `${x.ratio} ${x.text} ${x.sel}`).join('\n')}`).toEqual([]);
        }
    });

    test('스캐너 자체: 기호 글자색을 배경색과 같게 바꾸면 기호 검사가 잡는다', async ({ page }) => {
        await open(page, '/compost/', { wide: true });
        await toList(page, 'compost');
        await page.locator('#listView .btn-analysis-open').first().click();
        await expect(page.locator('#compostAnalysisModal')).toBeVisible();
        await page.evaluate(() => {
            document.querySelectorAll('#compostAnalysisModal .ca-result-input').forEach((el) => {
                el.value = '999999'; el.dispatchEvent(new Event('input', { bubbles: true }));
            });
        });
        const root = '#compostAnalysisModal';
        const before = await scanDark(page, { root, symbolsOnly: true });
        expect(before.length).toBeGreaterThan(0);
        expect(before.every((x) => x.ratio >= x.min)).toBe(true);
        // 기호 글자색을 칸 배경과 같게 — 대비 1:1
        await page.evaluate(() => {
            document.querySelectorAll('#compostAnalysisModal td span[style*="color"]').forEach((el) => {
                let bg = 'rgba(0, 0, 0, 0)';
                for (let n = el.parentElement; n; n = n.parentElement) {
                    const c = getComputedStyle(n).backgroundColor;
                    if (c && c !== 'rgba(0, 0, 0, 0)' && c !== 'transparent') { bg = c; break; }
                }
                el.style.setProperty('color', bg, 'important');
            });
        });
        const after = await scanDark(page, { root, symbolsOnly: true });
        const weak = after.filter((x) => x.ratio < x.min);
        expect(weak.length, '글자색=배경색인데 기호 검사가 못 잡는다').toBeGreaterThan(0);
        expect(Math.min(...weak.map((x) => x.ratio))).toBeLessThan(1.5);
        // 일반 검사는 기호를 건너뛰므로 이 상태를 못 잡는다 — 그래서 기호 검사가 따로 있다
        const general = await scanDark(page, { root });
        expect(general.filter((x) => /[✓✕]/.test(x.text))).toEqual([]);
    });

    test('soil: 작물 검색 모달(결과 목록·선택된 행)', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await page.click('#cropSearchBtn');
        await page.waitForSelector('#cropList li');
        await expectReadable(page, 'soil 작물 목록', { root: '#cropModal' });
        await page.locator('#cropModal input[type=text], #cropModal input[type=search]').first().fill('사과');
        await page.waitForTimeout(500);
        await page.locator('#cropList li').first().click();
        await expectReadable(page, 'soil 작물 선택 행', { root: '#cropModal' });
    });

    test('soil: 검색 모달에 값이 있고 필터가 걸린 상태', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await toList(page, 'soil');
        await page.click('#openSearchModalBtn');
        await page.fill('#searchNameInput', '홍');
        await expectReadable(page, 'soil 검색 모달', { root: '#listSearchModal' });
        await page.click('#applySearchBtn');
        await page.waitForTimeout(300);
        await expectReadable(page, 'soil 필터 적용 후');
    });

    test('soil: 수정 모드', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await toList(page, 'soil');
        await page.locator('#listView .btn-edit').first().click();
        await page.waitForTimeout(400);
        await expectReadable(page, 'soil 수정 모드');
    });

    test('주소 검색(JUSO) 결과 — 입력·결과·마우스 올림', async ({ page }) => {
        await open(page, '/soil/', { wide: true });
        await page.evaluate(() => {
            window.JusoService.search = async () => ({
                ok: true, total: 2,
                items: [1, 2].map((n) => ({ roadAddr: `경상북도 봉화군 봉화읍 내성로 ${n}`, jibunAddr: `경상북도 봉화군 봉화읍 내성리 ${n}`, zipNo: '36200', emdNm: '봉화읍', sggNm: '봉화군', siNm: '경상북도' })),
            });
            window.electronAPI = Object.assign(window.electronAPI || {}, { jusoSearch: () => {} });
            const modal = document.getElementById('addressModal');
            modal.classList.remove('hidden');
            const c = document.getElementById('daumPostcodeContainer');
            c.innerHTML = '';
            new window.AddressManager({ container: c })._renderSearchUI();
        });
        await expectReadable(page, '주소 검색 입력', { root: '#addressModal' });
        const input = page.locator('#addressModal .juso-search-input');
        await input.fill('내성로');
        await input.press('Enter');
        await page.waitForSelector('#addressModal .juso-search-results li');
        await expectReadable(page, '주소 검색 결과', { root: '#addressModal' });
        await page.hover('#addressModal .juso-search-results li');
        await expectReadable(page, '주소 검색 결과 hover', { root: '#addressModal' });
    });
});

test.describe('다크 모드 대비 — 그 밖의 화면', () => {
    test('첫 화면(통계 패널·카드 hover)과 그 모달', async ({ page }) => {
        await open(page, '/');
        await page.hover('.sample-type-card');
        await expectReadable(page, '첫 화면');
        for (const id of ['noticeModal', 'whatsnewModal', 'syncModal']) {
            await page.evaluate((i) => document.getElementById(i).classList.add('show'), id);
            await expectReadable(page, `첫 화면 #${id}`, { root: `#${id}` });
            await page.evaluate((i) => document.getElementById(i).classList.remove('show'), id);
        }
    });

    test('첫 화면: 클라우드 동기화 버튼·상태줄', async ({ page }) => {
        await open(page, '/');
        await page.evaluate(() => {
            document.getElementById('syncBtn').style.display = 'flex';
            document.getElementById('syncStatus').style.display = 'flex';
        });
        await expectReadable(page, '동기화 영역');
    });

    test('설정: 연도별 삭제(삭제 권장 행·올해 배지)·인증·접근 상태', async ({ page }) => {
        await open(page, '/settings/');
        await page.waitForSelector('#yearPurgeList label');
        // 숨겨진 패널(인증 파일 정보 등)도 펼쳐서 잰다
        await page.evaluate(() => {
            document.querySelectorAll('[hidden],.hidden,[style*="display: none"]').forEach((e) => {
                e.removeAttribute('hidden'); e.classList.remove('hidden'); if (e.style.display === 'none') e.style.display = '';
            });
        });
        await expectReadable(page, '설정');
    });

    // 코드 리뷰(PR #21)가 짚은 회귀: 색만 바꾸는 속성 선택자가 **자기 배경을 인라인으로 가진 요소**까지 잡아
    // 밝은 바탕에 밝은 글자(1.39:1)가 됐다. 이 상태들은 버튼을 눌러야 생긴다.
    test('설정: 접수번호 점검 결과(자료 없음·이상 없음·확인 필요)', async ({ page }) => {
        await open(page, '/settings/', { seed: false });
        const run = async (rows) => {
            await page.evaluate((logs) => {
                for (let i = localStorage.length - 1; i >= 0; i--) {
                    const k = localStorage.key(i);
                    if (/^soilSampleLogs_\d{4}$/.test(k)) localStorage.removeItem(k);
                }
                if (logs) localStorage.setItem(`soilSampleLogs_${new Date().getFullYear()}`, JSON.stringify(logs));
                document.getElementById('auditReceptionBtn').click();
            }, rows);
            await page.waitForSelector('#auditReceptionResult > *');
        };
        const dup = (id) => ({ id, receptionNumber: '9', name: `중복${id} (가명)`, landClass1: '농가의뢰', subCategory: '일반농경지', date: `${YEAR}-03-01` });
        await run(null);
        await expectReadable(page, '점검: 자료 없음', { root: '#auditReceptionResult' });
        await run([{ id: 'ok', receptionNumber: '1', name: '정상 (가명)', landClass1: '농가의뢰', subCategory: '일반농경지', date: `${YEAR}-03-01` }]);
        await expectReadable(page, '점검: 이상 없음', { root: '#auditReceptionResult' });
        await run([dup('a'), dup('b')]);
        expect(await page.locator('#auditReceptionResult').textContent()).toContain('확인 필요');
        await expectReadable(page, '점검: 확인 필요(결과 표 포함)', { root: '#auditReceptionResult' });
    });

    test('설정: 클라우드 연결 상태 배지(저장됨·연결 중·연결됨·미연결·실패)', async ({ page }) => {
        await open(page, '/settings/', { seed: false });
        const badge = '#connectionStatus';
        // 배지는 숨겨진 인증 파일 카드 안에 있다 — 숨은 채로 재면 스캐너가 건너뛰어 통과해 버린다
        await page.evaluate(() => {
            document.getElementById('authFileSection').style.display = '';
            document.getElementById('manualSettingsContent').style.display = '';
        });
        expect(await page.locator(badge).isVisible(), '배지가 보이는 상태에서 재야 한다').toBe(true);
        await page.evaluate(() => document.getElementById('firebaseForm').dispatchEvent(new Event('submit', { cancelable: true })));
        await expect(page.locator(badge)).toContainText('저장됨');
        await expectReadable(page, '연결 배지: 저장됨', { root: badge });
        const press = async (initialize) => {
            await page.evaluate((mode) => {
                window.firebaseConfig.initialize = mode === 'pending' ? () => new Promise(() => {})
                    : mode === 'ok' ? async () => true : mode === 'no' ? async () => false
                        : async () => { throw new Error('합성 실패'); };
                document.getElementById('testConnectionBtn').click();
            }, initialize);
        };
        for (const [mode, text] of [['pending', '연결 중'], ['ok', '연결됨'], ['no', '미연결'], ['throw', '연결 실패']]) {
            await press(mode);
            await expect(page.locator(badge)).toContainText(text);
            await expectReadable(page, `연결 배지: ${text}`, { root: badge });
        }
    });

    test('라벨 인쇄: 엑셀을 올린 뒤의 미리보기 표·필드 매핑', async ({ page }) => {
        // 합성 엑셀(가명 3행) — 실제 자료는 쓰지 않는다
        await open(page, '/label-print/', { seed: false, wide: true });
        await page.setInputFiles('#labelFile', require('node:path').join(__dirname, 'fixtures', 'label-synthetic.xlsx'));
        await page.waitForSelector('#labelDataTable th');
        await page.waitForSelector('#labelFieldMapping .field-mapping');
        await expectReadable(page, '라벨 미리보기·필드 매핑');
    });

    test('라벨 인쇄: 채운 버튼(라벨 생성·인쇄)에 마우스를 올리면 배경이 바뀐다', async ({ page }) => {
        // 화면 보정(.btn:not(.btn-outline))이 원래 hover 규칙을 덮어 hover가 죽은 적이 있다
        await open(page, '/label-print/', { seed: false, wide: true });
        await page.setInputFiles('#labelFile', require('node:path').join(__dirname, 'fixtures', 'label-synthetic.xlsx'));
        await page.waitForSelector('#btnGenerateLabels');
        // 생성 버튼을 누르면 모달이 덮으므로, 미리보기 카드만 펼쳐서 둘 다 마우스를 올려 본다
        await page.evaluate(() => document.getElementById('labelPreview').classList.remove('hidden'));
        await expect(page.locator('#btnPrintLabels')).toBeVisible();
        for (const id of ['#btnGenerateLabels', '#btnPrintLabels']) {
            const btn = page.locator(id);
            await btn.evaluate((e) => e.scrollIntoView({ block: 'center' }));   // 움직이는 요소라 hover() 대신 좌표로 올린다
            await page.mouse.move(0, 0);
            await page.waitForTimeout(100);
            const rest = await btn.evaluate((e) => getComputedStyle(e).backgroundColor);
            const box = await btn.boundingBox();
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await page.waitForTimeout(150);
            const hover = await btn.evaluate((e) => getComputedStyle(e).backgroundColor);
            expect(hover, `${id} hover 배경이 그대로다`).not.toBe(rest);
            expect(hover, `${id} hover 배경은 흰 글자 4.5:1을 받쳐야 한다`).toBe('rgb(86, 112, 95)');
        }
    });

    test('흙토람: 목록과 결과 가져오기 창', async ({ page }) => {
        await open(page, '/heuktoram/', { wide: true });
        await expectReadable(page, '흙토람');
        await page.evaluate(() => document.getElementById('resultImporterModal').classList.remove('hidden'));
        await expectReadable(page, '흙토람 결과 가져오기', { root: '#resultImporterModal' });
    });

    test('퇴·액비 검정결과 화면과 결과 가져오기 창', async ({ page }) => {
        await open(page, '/compost-analysis/', { wide: true });
        await expectReadable(page, '검정결과 화면');
        await page.evaluate(() => document.getElementById('resultImporterModal').classList.remove('hidden'));
        await expectReadable(page, '검정결과 가져오기', { root: '#resultImporterModal' });
    });

    test('라벨 인쇄 화면(화면 UI만 — 출력물 색은 대상 아님)', async ({ page }) => {
        await open(page, '/label-print/', { wide: true });
        await page.evaluate(() => {
            document.querySelectorAll('[hidden],.hidden').forEach((e) => { e.removeAttribute('hidden'); e.classList.remove('hidden'); });
        });
        await expectReadable(page, '라벨 인쇄', { root: '.container' });
        await page.evaluate(() => document.getElementById('labelModal').classList.add('show', 'active', 'open'));
        await expectReadable(page, '라벨 모달', { root: '#labelModal' });
    });

    test('업데이트 내역(펼침 포함)', async ({ page }) => {
        await open(page, '/release/');
        await page.evaluate(() => document.querySelectorAll('.toggle-btn').forEach((b) => b.click()));
        await expectReadable(page, '업데이트 내역');
    });

    test('문의 게시판·관리자(숨은 패널 펼침)', async ({ page }) => {
        for (const path of ['/feedback/', '/feedback-admin/']) {
            await open(page, path, { seed: false });
            await page.evaluate(() => {
                document.querySelectorAll('[hidden],.hidden,[style*="display: none"]').forEach((e) => {
                    e.removeAttribute('hidden'); e.classList.remove('hidden'); if (e.style.display === 'none') e.style.display = '';
                });
            });
            await expectReadable(page, path);
        }
    });

    test('네이티브 컨트롤(select 목록·날짜 창)이 다크 색 구성표를 쓴다', async ({ page }) => {
        // 공용 style.css를 안 쓰는 화면(설정·문의)은 색 구성표가 기본이라 옵션 목록이 밝게 뜰 수 있었다
        for (const path of ['/settings/', '/feedback/', '/feedback-admin/', '/soil/', '/compost/', '/heuktoram/', '/label-print/']) {
            await open(page, path, { seed: false });
            const info = await page.evaluate(() => ({
                scheme: getComputedStyle(document.documentElement).colorScheme,
                native: document.querySelectorAll('select, input[type=date], input[type=month], input[type=time]').length,
            }));
            if (info.native > 0) expect(info.scheme, `${path} color-scheme`).toBe('dark');
        }
    });
});

test.describe('인쇄물 색은 그대로다 (다크 테마는 인쇄에서도 유지된다)', () => {
    // 코드 리뷰(PR #21) MAJOR: 다크 보정이 @media screen 밖에 있어 인쇄물의 완료 행 고정 칸 배경(연초록 → #212d22)과
    // 행 불투명도(.85 → .93)가 바뀌었다. 아래 기대값은 이 티켓 이전 빌드(origin/main)에서 같은 조건으로 잰 값이다.
    for (const kind of ['soil', 'compost']) {
        test(`${kind}: 인쇄 미디어에서 완료 행의 고정 칸 배경·행 불투명도는 예전 값`, async ({ page }) => {
            await page.emulateMedia({ media: 'print' });
            await open(page, `/${kind}/`, { wide: true });
            await toList(page, kind);
            const v = await page.evaluate(() => {
                const tr = document.querySelector('#listView tbody tr.row-completed');
                const td = tr.querySelector('td.sticky-col');
                return { opacity: getComputedStyle(tr).opacity, sticky: getComputedStyle(td).backgroundColor };
            });
            expect(v).toEqual({ opacity: '0.85', sticky: 'rgb(240, 253, 244)' });
        });
    }

    test('인쇄 미디어에서 채운 버튼·글자색은 예전 값(화면 보정이 새지 않는다)', async ({ page }) => {
        await page.emulateMedia({ media: 'print' });
        const sage = 'rgb(124, 144, 130)';   // #7C9082 — 화면에서는 흰 글자 대비 때문에 #5f7767로 짙게 쓴다
        const cases = [
            ['/soil/', '.nav-btn.active', 'backgroundColor', sage],
            ['/', '.sync-btn', 'backgroundColor', sage],
            ['/label-print/', '.btn-pink', 'backgroundColor', sage],
            ['/feedback/', '.btn-primary', 'backgroundColor', sage],
            ['/release/', '.footer-note', 'color', 'rgb(100, 116, 139)'],
        ];
        for (const [path, sel, prop, want] of cases) {
            await open(page, path, { seed: false });
            const got = await page.evaluate(([s, p]) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[p] : null; }, [sel, prop]);
            expect(got, `${path} ${sel} ${prop} (print)`).toBe(want);
        }
    });

    test('같은 요소가 화면 미디어에서는 보정된다(위 두 테스트가 빈 검사가 아님을 보인다)', async ({ page }) => {
        await open(page, '/', { seed: false });
        const got = await page.evaluate(() => getComputedStyle(document.querySelector('.sync-btn')).backgroundColor);
        expect(got).toBe('rgb(95, 119, 103)');
    });
});

test.describe('라이트 모드는 그대로다', () => {
    // 이 티켓의 CSS는 전부 [data-theme="dark"] 아래에 있다. 라이트에서 같은 지점이 변하지 않는지 한 곳만 지킨다.
    test('라이트 목록: 완료 행 고정 칸은 연초록, 관리 칸은 흰색', async ({ page }) => {
        page.on('dialog', (d) => d.dismiss().catch(() => {}));
        await page.addInitScript(({ soil, y }) => {
            localStorage.setItem('theme-preference', 'light');
            localStorage.setItem(`soilSampleLogs_${y}`, JSON.stringify(soil));
        }, { soil: soilRows(), y: YEAR });
        await page.setViewportSize({ width: 1600, height: 1000 });
        await page.goto('/soil/');
        await page.waitForLoadState('networkidle');
        await toList(page, 'soil');
        const bg = await page.evaluate(() => {
            const done = document.querySelector('#listView tbody tr.row-completed td.col-num');
            const plain = document.querySelector('#listView tbody tr:not(.row-completed):not(.farm-separator) td.col-num');
            return [getComputedStyle(done).backgroundColor, getComputedStyle(plain).backgroundColor];
        });
        expect(bg).toEqual(['rgb(240, 253, 244)', 'rgb(255, 255, 255)']);
    });
});
