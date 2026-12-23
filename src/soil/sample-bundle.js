// @ts-check
/**
 * 「한 시료 묶음」 순수 로직 (SLS-1-312 · DOM/매니저 비의존 · 단위 테스트 대상)
 *
 * 한 시료를 지번 여러 곳에서 채취하면 지번마다 접수번호를 따로 주고(5, 6, 7),
 * 그 번호들이 한 시료라는 표시로 `sampleBundleId`를 같게 둔다. 한 접수 안에 묶음이 여럿일 수 있다.
 *  - 묶음 판정은 **`sampleBundleId`만** 본다. `groupId`(한 번에 접수한 레코드)를 쓰면
 *    과거 다필지 접수가 전부 한 시료가 되어 검정결과가 서로 덮인다.
 *  - 묶음이 아닌 레코드는 `''`로 저장한다(Firestore merge:true라 필드를 빼면 옛 값이 남는다).
 *  - 대표번호는 저장하지 않는다. 묶음에서 가장 앞 접수번호다.
 *
 * @global window.SampleBundle
 */
(function () {
    'use strict';

    const LAND_CLASS1_DEFAULT = '농가의뢰';

    /** @param {any} log @returns {string} 묶음 id, 묶음이 아니면 '' */
    function bundleIdOf(log) {
        const v = log && log.sampleBundleId;
        return typeof v === 'string' ? v.trim() : '';
    }

    /** @param {any} log */
    function landClassOf(log) {
        const v = log && log.landClass1;
        return (v && String(v).trim()) || LAND_CLASS1_DEFAULT;
    }

    /**
     * @param {any} rn 접수번호 ('5', '5-1', 'F5')
     * @returns {{fill: boolean, base: number, sub: number}} 숫자가 아니면 base = Infinity
     */
    function parseNumber(rn) {
        const s = String(rn || '').trim();
        const fill = s.startsWith('F');
        const parts = s.replace(/^F/, '').split('-');
        const base = parseInt(parts[0], 10);
        const sub = parts.length > 1 ? parseInt(parts[1], 10) : 0;
        return { fill, base: Number.isNaN(base) ? Infinity : base, sub: Number.isNaN(sub) ? 0 : sub };
    }

    /** 접수번호 오름차순 비교 (본번 → 가지번호) @param {any} a @param {any} b */
    function compareReceptionNumbers(a, b) {
        const x = parseNumber(a);
        const y = parseNumber(b);
        if (x.fill !== y.fill) return x.fill ? 1 : -1;
        if (x.base !== y.base) return x.base < y.base ? -1 : 1;
        return x.sub - y.sub;
    }

    /** @param {Array<any>} logs @param {string} bundleId */
    function membersOf(logs, bundleId) {
        if (!bundleId) return [];
        return (logs || []).filter(l => bundleIdOf(l) === bundleId);
    }

    /** 대표 = 가장 앞 접수번호 @param {Array<any>} members */
    function representativeOf(members) {
        const list = [...(members || [])];
        list.sort((a, b) => compareReceptionNumbers(a && a.receptionNumber, b && b.receptionNumber));
        return list[0] || null;
    }

    /** 본번 표기('5', 'F5')의 정렬된 중복 없는 목록 @param {Array<any>} members */
    function baseNumbersOf(members) {
        const bases = new Set();
        (members || []).forEach(m => {
            const base = String((m && m.receptionNumber) || '').trim().split('-')[0];
            if (base) bases.add(base);
        });
        return [...bases].sort(compareReceptionNumbers);
    }

    /**
     * 사람이 읽는 묶음 이름: 이어진 번호면 '5~7', 아니면 '5, 7'.
     * 접수대장 「묶음」 열에도 이 값을 쓴다(가져오기는 같은 값끼리 다시 묶는다).
     * @param {Array<any>} members
     */
    function labelOf(members) {
        const bases = baseNumbersOf(members);
        if (bases.length === 0) return '';
        if (bases.length === 1) return bases[0];
        const nums = bases.map(b => parseNumber(b));
        const sameKind = nums.every(n => n.fill === nums[0].fill && Number.isFinite(n.base));
        const contiguous = sameKind && nums.every((n, i) => i === 0 || n.base === nums[i - 1].base + 1);
        return contiguous ? `${bases[0]}~${bases[bases.length - 1]}` : bases.join(', ');
    }

    /**
     * 묶음 id → { members, label, representative } (목록·내보내기에서 한 번만 계산)
     * @param {Array<any>} logs
     * @returns {Map<string, {members: Array<any>, label: string, representative: any}>}
     */
    function indexBundles(logs) {
        /** @type {Map<string, Array<any>>} */
        const byId = new Map();
        (logs || []).forEach(l => {
            const id = bundleIdOf(l);
            if (!id) return;
            if (!byId.has(id)) byId.set(id, []);
            /** @type {Array<any>} */ (byId.get(id)).push(l);
        });
        const out = new Map();
        byId.forEach((members, id) => {
            out.set(id, { members, label: labelOf(members), representative: representativeOf(members) });
        });
        return out;
    }

    /**
     * 남은 구성원이 묶음 구실을 못 하는가(본번이 2개 미만). 삭제 뒤 묶음을 풀지 정한다.
     * @param {Array<any>} members
     */
    function isTrivial(members) {
        return baseNumbersOf(members).length < 2;
    }

    /**
     * 검정결과를 함께 쓰는 레코드인가 (흙토람 결과 복사·가져오기·빈칸 채우기 공통 판정).
     *  1) 같은 레코드
     *  2) 같은 본번(5, 5-1) — 작물 분할·옛 하위필지 (기존 규칙 그대로). 단 둘 다 묶음이 있는데
     *     서로 다르면 동명이번호의 다른 시료다
     *  3) 같은 묶음 id + 같은 경지구분
     * ⚠️ groupId는 보지 않는다.
     * ⚠️ 2)는 경지구분을 보지 않는다 — 이 저장소의 기존 흙토람 복사 규칙이 그렇다(바꾸면 별도 결정).
     * @param {any} a @param {any} b
     */
    function isResultSibling(a, b) {
        if (!a || !b) return false;
        if (a.id != null && a.id === b.id) return true;
        const bundleA = bundleIdOf(a);
        const bundleB = bundleIdOf(b);
        if (bundleA !== '' && bundleB !== '' && bundleA !== bundleB) return false;
        const baseA = String(a.receptionNumber || '').replace(/-\d+$/, '');
        const baseB = String(b.receptionNumber || '').replace(/-\d+$/, '');
        if (baseA && baseA === baseB) return true;
        return bundleA !== '' && bundleA === bundleB && landClassOf(a) === landClassOf(b);
    }

    // ── 접수 폼 ──────────────────────────────────────────────
    // 폼은 필지마다 묶음 번호를 갖는다: 0 = 묶음 없음, 1.. = 묶음 1, 묶음 2 …

    /**
     * 필지가 1개뿐인 묶음 번호 목록 (저장을 막는다)
     * @param {Array<number>} bundleNos 저장할 필지 순서대로
     * @returns {Array<number>}
     */
    function singletonBundles(bundleNos) {
        /** @type {Map<number, number>} */
        const count = new Map();
        (bundleNos || []).forEach(n => { if (n > 0) count.set(n, (count.get(n) || 0) + 1); });
        return [...count.entries()].filter(([, c]) => c < 2).map(([n]) => n).sort((a, b) => a - b);
    }

    /**
     * 필지별 묶음 번호 → 필지별 sampleBundleId. 같은 번호는 같은 id, 다른 번호는 다른 id.
     * 그룹 수정에서 되살린 번호는 예전 id를 잇는다.
     * @param {Array<number>} bundleNos
     * @param {Map<number, string>} idsByNo 이을 id
     * @param {() => string} newId
     * @returns {Array<string>}
     */
    function resolveBundleIds(bundleNos, idsByNo, newId) {
        const ids = new Map(idsByNo || []);
        const used = new Set(ids.values());
        return (bundleNos || []).map(n => {
            if (!(n > 0)) return '';
            if (!ids.has(n)) {
                let id = newId();
                while (used.has(id)) id = newId();
                used.add(id);
                ids.set(n, id);
            }
            return /** @type {string} */ (ids.get(n));
        });
    }

    /**
     * 그룹 수정 복원: 필지별 sampleBundleId → 필지별 묶음 번호(처음 나온 순서로 1, 2 …)
     * @param {Array<string>} parcelBundleIds
     * @returns {{nos: Array<number>, idsByNo: Map<number, string>}}
     */
    function restoreBundleNos(parcelBundleIds) {
        /** @type {Map<string, number>} */
        const noById = new Map();
        /** @type {Map<number, string>} */
        const idsByNo = new Map();
        const nos = (parcelBundleIds || []).map(raw => {
            const id = typeof raw === 'string' ? raw.trim() : '';
            if (!id) return 0;
            if (!noById.has(id)) {
                const no = noById.size + 1;
                noById.set(id, no);
                idsByNo.set(no, id);
            }
            return /** @type {number} */ (noById.get(id));
        });
        return { nos, idsByNo };
    }

    const api = {
        bundleIdOf, compareReceptionNumbers, membersOf, representativeOf, baseNumbersOf,
        landClassOf, labelOf, indexBundles, isTrivial, isResultSibling,
        singletonBundles, resolveBundleIds, restoreBundleNos
    };
    if (typeof window !== 'undefined') window.SampleBundle = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
