// SLS-1-322: 주소 검색 — 예시 클릭 검색, 다크 모드 가독성
import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

async function mount() {
    document.body.innerHTML = '<div id="c"></div>';
    const queries = [];
    window.JusoService = {
        search: vi.fn(async (kw) => { queries.push(kw); return { ok: true, items: [], total: 0 }; })
    };
    window.electronAPI = { jusoSearch: () => {} };
    vi.resetModules();
    await import('../../src/shared/address.js');
    const mgr = new window.AddressManager({ container: document.getElementById('c') });
    mgr._renderSearchUI();
    return { mgr, queries };
}

describe('주소 검색 예시', () => {
    beforeEach(() => { document.head.innerHTML = ''; });

    it('예시 세 개는 결과가 나오는 말이고 「봉화읍 봉성로」는 없다', async () => {
        const { mgr } = await mount();
        const ex = [...mgr.container.querySelectorAll('.juso-example')].map((b) => b.textContent);
        expect(ex).toEqual(['봉화읍 내성로', '봉화군 삼계리', '봉화초등학교']);
        expect(mgr.container.textContent).not.toContain('봉성로');
    });

    it('예시를 누르면 입력칸이 채워지고 그 말로 검색한다', async () => {
        const { mgr, queries } = await mount();
        mgr.container.querySelectorAll('.juso-example')[1].click();
        expect(mgr.container.querySelector('.juso-search-input').value).toBe('봉화군 삼계리');
        await Promise.resolve();
        expect(queries).toEqual(['봉화군 삼계리']);
    });

    it('예시는 button 이라 키보드(Tab·Enter)로 누를 수 있다', async () => {
        const { mgr } = await mount();
        const b = mgr.container.querySelector('.juso-example');
        expect(b.tagName).toBe('BUTTON');
        expect(b.getAttribute('type')).toBe('button');
    });
});

describe('다크 모드 주소 검색 컨테이너', () => {
    it.each(['src/style.css', 'src/compost/compost-style.css'])('%s 가 컨테이너를 흰색으로 강제하지 않는다', (file) => {
        const css = read(file);
        const rules = css.match(/[^{}]*(?:postcode-container|daumPostcodeContainer)[^{}]*\{[^}]*\}/g) || [];
        const dark = rules.filter((r) => r.includes('data-theme="dark"'));
        expect(dark.length).toBeGreaterThan(0);
        for (const r of dark) expect(r).not.toMatch(/background:\s*(#fff\b|#ffffff|white)/i);
    });
});

describe('검색이 끝나기 전에 다른 검색을 시작하면', () => {
    it('늦게 온 이전 응답은 버리고 마지막 검색만 반영한다', async () => {
        document.body.innerHTML = '<div id="c"></div>';
        const pending = {};
        window.JusoService = {
            search: vi.fn((kw) => new Promise((res) => { pending[kw] = res; }))
        };
        window.electronAPI = { jusoSearch: () => {} };
        vi.resetModules();
        await import('../../src/shared/address.js');
        const mgr = new window.AddressManager({ container: document.getElementById('c') });
        mgr._renderSearchUI();
        const ex = mgr.container.querySelectorAll('.juso-example');
        ex[0].click(); // 봉화읍 내성로 — 응답 대기
        ex[1].click(); // 봉화군 삼계리 — 응답 대기
        const item = (road) => ({ roadAddr: road, jibunAddr: '', zipNo: '1' });
        pending['봉화군 삼계리']({ ok: true, items: [item('삼계리 주소')], total: 1 });
        await new Promise((r) => setTimeout(r, 0));
        pending['봉화읍 내성로']({ ok: true, items: [item('내성로 주소')], total: 99 });
        await new Promise((r) => setTimeout(r, 0));
        const text = mgr.container.querySelector('.juso-search-results').textContent;
        expect(text).toContain('삼계리 주소');
        expect(text).not.toContain('내성로 주소');
        expect(mgr._total).toBe(1);
        expect(mgr._lastKeyword).toBe('봉화군 삼계리');
    });

    it('이전 응답이 나중에 와도 상태 문구를 덮지 않는다(검색 중 → 이전 응답 도착)', async () => {
        document.body.innerHTML = '<div id="c"></div>';
        const pending = {};
        window.JusoService = { search: vi.fn((kw) => new Promise((res) => { pending[kw] = res; })) };
        window.electronAPI = { jusoSearch: () => {} };
        vi.resetModules();
        await import('../../src/shared/address.js');
        const mgr = new window.AddressManager({ container: document.getElementById('c') });
        mgr._renderSearchUI();
        const ex = mgr.container.querySelectorAll('.juso-example');
        ex[0].click();
        ex[2].click();
        pending['봉화읍 내성로']({ ok: true, items: [], total: 0 });
        await new Promise((r) => setTimeout(r, 0));
        expect(mgr.container.querySelector('.juso-search-status').textContent).toBe('검색 중...');
    });
});
