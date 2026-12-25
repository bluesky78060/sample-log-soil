/**
 * @fileoverview 토양 검정결과 행 키와, 접수 수정 때 결과를 새 키로 옮기는 계획 (SLS-1-314)
 *
 * 결과 행 키는 레코드 id와 **자리 번호**다 — `${id}_${필지}_c${작물}`, 하위 지번은
 * `${id}_${필지}_s${하위}_c${작물}`, 필지가 없으면 `${id}_0_0`. 앞 자리를 지우면 뒤가 당겨져
 * 결과가 다른 작물에 붙으므로, 수정 화면은 작물(·빈 하위 지번)에 원래 행 키 `_resultKey`를 달고
 * 저장 때 이 모듈이 새 키 배치를 계산한다. 키 형식은 그대로다 — 이미 저장된 결과를 다시 읽는 법은 바뀌지 않는다.
 *
 * 흙토람 화면(heuktoram-script.js)도 행 키를 여기서 받는다. 두 곳이 다르게 세면 옮긴 결과가 엉뚱한 행에 뜬다.
 */
(function () {
    'use strict';

    const TYPE = 'soil';
    /**
     * 행 구성 표지 — 결과 행이 아니다. 접수 수정으로 행 자리가 바뀌면 새 값을 쓰고, 흙토람 창은 저장할 때
     * 이 값이 연 뒤 그대로인지도 본다. 결과 값만 비교하면 둘 다 빈 행(또는 같은 값)일 때 옛 화면의 입력이
     * 자리를 물려받은 다른 작물로 들어간다.
     */
    const LAYOUT_KEY = '__layout__';
    const lsKey = (year) => `soilTestResults_${year}`;

    const bareKey = (id) => `${id}_0_0`;
    const mainKey = (id, pi, ci) => `${id}_${pi}_c${ci}`;
    const subKey = (id, pi, si, sci) => `${id}_${pi}_s${si}_c${sci}`;

    const normSubLot = (raw) => (typeof raw === 'string' ? { lotAddress: raw, crops: [] } : (raw || { crops: [] }));

    /**
     * 흙토람 행과 같은 순서·같은 키의 행 목록. origin = 수정 화면이 달아 둔 원래 행 키.
     * 상위 작물이 없어도 대표 지번 행 하나(`_c0`)를 둔다 — 작물을 모두 하위필지로 보낸 필지의 지번이 흙토람에서 빠지지 않게.
     * 그 행의 원래 키는 필지의 `_vacantResultKey`다.
     */
    function rowsOf(log) {
        const rows = [];
        const id = log.id;
        if (!log.parcels || log.parcels.length === 0) {
            rows.push({ key: bareKey(id), log, parcel: null, subLot: null, crop: null, origin: null });
            return rows;
        }
        log.parcels.forEach((parcel, pi) => {
            if (!parcel.crops || parcel.crops.length === 0) {
                rows.push({ key: mainKey(id, pi, 0), log, parcel, subLot: null, crop: null, origin: parcel._vacantResultKey || null });
            }
            (parcel.crops || []).forEach((crop, ci) => rows.push({
                key: mainKey(id, pi, ci), log, parcel, subLot: null, crop, origin: crop._resultKey || null
            }));
            (parcel.subLots || []).forEach((raw, si) => {
                const sub = normSubLot(raw);
                if (sub.crops && sub.crops.length > 0) {
                    sub.crops.forEach((crop, sci) => rows.push({
                        key: subKey(id, pi, si, sci), log, parcel, subLot: sub, crop, origin: crop._resultKey || null
                    }));
                } else {
                    rows.push({ key: subKey(id, pi, si, 0), log, parcel, subLot: sub, crop: null, origin: sub._resultKey || null });
                }
            });
        });
        return rows;
    }

    const rowKeySet = (log) => new Set(rowsOf(log).map(r => r.key));

    function hasData(fields) {
        if (!fields || typeof fields !== 'object') return false;
        return Object.values(fields).some(v => v !== undefined && v !== null && String(v).trim() !== '');
    }

    function stableJson(v) {
        if (v === undefined) return 'undefined';
        if (v === null || typeof v !== 'object') return JSON.stringify(v);
        if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
        return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(',')}}`;
    }

    function rowLabel(row) {
        const lot = row.subLot ? row.subLot.lotAddress : (row.parcel ? row.parcel.lotAddress : row.log.lotAddress);
        const crop = (row.crop && row.crop.name) || '작물 없음';
        return [row.log.receptionNumber, lot, crop].filter(Boolean).join(' · ');
    }

    /**
     * 옛 레코드 → 새 레코드로 바뀔 때 결과 맵에 할 일.
     * @param {Array} oldLogs 수정 전 레코드
     * @param {Array} newLogs 수정 후 레코드 (작물에 `_resultKey`가 달린 상태)
     * @param {Object|null} map 현재 결과 맵. null이면 「모름」 — 옛 행 전부에 결과가 있다고 본다
     * @returns {{patch:{deletes:string[],puts:Object}, expected:Object, lost:Array, stale:Array, noop:boolean}}
     *   noop  = 행 자리가 하나도 바뀌지 않았다 (결과가 없어도 자리가 바뀌면 표지를 쓴다)
     *   lost  = 옛 행인데 이어받는 새 행이 없어 저장하면 지워지는 결과
     *   stale = 새로 생긴 행 자리에 남아 있던 예전 결과 (지우지 않으면 새 작물에 되살아난다)
     */
    function plan(oldLogs, newLogs, map) {
        const known = map || {};
        const has = (k) => (map ? hasData(known[k]) : oldKeys.has(k));
        const oldRows = oldLogs.flatMap(rowsOf);
        const oldKeys = new Set(oldRows.map(r => r.key));
        const newRows = newLogs.flatMap(rowsOf);

        const claimed = new Set();
        const sourceOf = new Map();               // 새 키 → 옛 키
        for (const r of newRows) {
            const o = r.origin;
            // 같은 원래 행을 둘이 들고 있으면 앞의 것만 잇는다 — 결과가 두 작물로 복사되지 않게
            if (o && oldKeys.has(o) && !claimed.has(o)) { claimed.add(o); sourceOf.set(r.key, o); }
        }

        const layoutChanged = oldRows.some(r => !claimed.has(r.key))
            || newRows.some(r => sourceOf.get(r.key) !== r.key);
        const affected = new Set([...oldKeys, ...newRows.map(r => r.key)]);
        const expected = {};
        const patch = { deletes: [], puts: {} };
        for (const k of affected) {
            expected[k] = known[k];
            const src = sourceOf.get(k);
            const next = src !== undefined && hasData(known[src]) ? known[src] : undefined;
            if (stableJson(next) === stableJson(known[k])) continue;
            if (next === undefined) patch.deletes.push(k);
            else patch.puts[k] = JSON.parse(JSON.stringify(next));
        }

        if (layoutChanged) {
            // moves = 옛 키 → 새 키(지워졌으면 null). 옛 배치로 입력하던 흙토람 창이 그 입력을 새 자리로 옮겨 다시 쓴다
            const moves = Object.fromEntries(oldRows.map(r => [r.key, null]));
            sourceOf.forEach((o, nk) => { moves[o] = nk; });
            expected[LAYOUT_KEY] = known[LAYOUT_KEY];
            patch.puts[LAYOUT_KEY] = {
                rev: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
                prev: known[LAYOUT_KEY]?.rev ?? null,
                moves
            };
        }

        const lost = oldRows.filter(r => !claimed.has(r.key) && has(r.key)).map(r => ({ key: r.key, label: rowLabel(r) }));
        const stale = newRows
            .filter(r => !sourceOf.has(r.key) && !oldKeys.has(r.key) && has(r.key))
            .map(r => ({ key: r.key, label: rowLabel(r) }));
        return { patch, expected, lost, stale, noop: !layoutChanged };
    }

    /** 레코드에 남기지 않는 수정 화면 표시를 뺀 사본. 문자열이던 빈 하위 지번은 문자열로 되돌린다 */
    function stripTags(log) {
        const cleanCrop = (c) => {
            if (!c || typeof c !== 'object' || !('_resultKey' in c)) return c;
            const { _resultKey, ...rest } = c;
            return rest;
        };
        const cleanSub = (s) => {
            if (!s || typeof s !== 'object') return s;
            const { _resultKey, _wasString, ...rest } = s;
            const crops = (rest.crops || []).map(cleanCrop);
            if (_wasString && crops.length === 0) return rest.lotAddress;
            return { ...rest, crops };
        };
        if (!Array.isArray(log.parcels)) return log;
        return {
            ...log,
            parcels: log.parcels.map(({ _vacantResultKey, ...p }) => ({ // eslint-disable-line no-unused-vars
                ...p,
                crops: Array.isArray(p.crops) ? p.crops.map(cleanCrop) : p.crops,
                subLots: Array.isArray(p.subLots) ? p.subLots.map(cleanSub) : p.subLots
            }))
        };
    }

    /** 수정 화면에 올릴 작물 사본 — 그 자리에 흙토람 행이 있을 때만 원래 행 키를 단다 */
    function tagCrops(crops, keys, id, pi) {
        return crops.map((c, ci) => {
            const k = mainKey(id, pi, ci);
            return keys.has(k) ? { ...c, _resultKey: k } : { ...c };
        });
    }

    /** 수정 화면에 올릴 하위 지번 사본. 문자열은 객체로 바꾸고 `_wasString`으로 표시한다 (저장 때 되돌린다) */
    function tagSubLots(subLots, id, pi) {
        return (subLots || []).map((raw, si) => {
            const wasString = typeof raw === 'string';
            const sub = wasString ? { lotAddress: raw, crops: [], _wasString: true } : { ...raw };
            const crops = (sub.crops || []).map((c, sci) => ({ ...c, _resultKey: subKey(id, pi, si, sci) }));
            const out = { ...sub, crops };
            if (crops.length === 0) out._resultKey = subKey(id, pi, si, 0);
            return out;
        });
    }

    function readLs(year) {
        try { return JSON.parse(localStorage.getItem(lsKey(year)) || '{}') || {}; }
        catch { return {}; }
    }

    function applyTo(map, patch) {
        const out = { ...map };
        patch.deletes.forEach(k => { delete out[k]; });
        Object.entries(patch.puts).forEach(([k, v]) => { out[k] = v; });
        return out;
    }

    /**
     * 결과 맵 읽기. IndexedDB가 주 저장소이고 localStorage는 백업 미러다(흙토람 화면과 같다).
     * @returns {Promise<{map:Object|null, store:'idb'|'ls'|null, error?:any}>} map=null은 읽지 못함
     */
    async function readResults(year) {
        const DB = window.AnalysisDB;
        if (DB) {
            try {
                await DB.init();
                const map = await DB.getMap(TYPE, year);
                healMirror(year, map);
                return { map, store: 'idb' };
            } catch (error) {
                // 흙토람 창은 IDB가 열리면 IDB만 읽는다 — 여기서 미러만 고치면 그 창에는 안 보인다
                return { map: null, store: null, error };
            }
        }
        return { map: readLs(year), store: 'ls' };
    }

    /**
     * 읽은 뒤 바뀌지 않았을 때만(expected와 같을 때만) 한 번에 쓴다.
     * IDB는 한 트랜잭션, 그다음 localStorage 미러에 같은 변경을 덧씌운다.
     * @returns {Promise<{ok:boolean, conflict?:boolean, error?:any}>}
     */
    async function commit(year, store, expected, patch) {
        // 창마다 localStorage 사본이 따로라 읽기·비교·쓰기가 창 사이에선 원자적이지 않다 — 같은 출처 창끼리 잠근다.
        // 잠금 API 가 없으면(옛 브라우저) 예전처럼 잠그지 않는다
        const locks = typeof navigator !== 'undefined' ? navigator.locks : null;
        return locks?.request
            ? locks.request(`soilResultCommit_${year}`, () => commitNow(year, store, expected, patch))
            : commitNow(year, store, expected, patch);
    }

    async function commitNow(year, store, expected, patch) {
        if (store === 'idb') {
            try {
                await window.AnalysisDB.applyPatch(TYPE, year, expected, patch);
            } catch (error) {
                return error && error.name === 'ResultConflict' ? { ok: false, conflict: true } : { ok: false, error };
            }
            if (!mirrorStale(year)) {
                try { localStorage.setItem(lsKey(year), JSON.stringify(applyTo(readLs(year), patch))); }
                catch (e) {
                    (window.logger?.warn || console.warn)('LS 백업 실패(IDB는 저장됨):', e);
                    markMirrorStale(year);
                }
            }
            return { ok: true };
        }
        // 기본 저장소를 쓰던 연도의 사본이 낡았다 — 그 위에 쓰면 옛 배치의 값이 살아난다
        if (mirrorStale(year)) return { ok: false, error: new Error('검정결과 백업 사본이 최신이 아닙니다') };
        const cur = readLs(year);
        if (Object.keys(expected).some(k => stableJson(cur[k]) !== stableJson(expected[k]))) return { ok: false, conflict: true };
        try { localStorage.setItem(lsKey(year), JSON.stringify(applyTo(cur, patch))); }
        catch (error) { return { ok: false, error }; }
        return { ok: true };
    }

    /**
     * IDB 는 바꿨는데 LS 사본을 못 쓴 연도. 옛 배치의 사본을 남기면 IDB 를 못 읽어 사본으로 연 화면에서
     * 다른 작물의 결과가 붙는다 — 사본을 지우고 표시해 둔다. 다음에 IDB 를 읽으면 통째로 다시 쓴다.
     */
    const staleKey = (year) => `soilResultMirrorStale_${year}`;
    function markMirrorStale(year) {
        try { localStorage.removeItem(lsKey(year)); } catch { /* 지우지도 못하면 아래 표시가 사본을 막는다 */ }
        try { localStorage.setItem(staleKey(year), String(Date.now())); } catch { /* 사본이 지워졌으면 비어 보일 뿐이다 */ }
    }
    function mirrorStale(year) {
        try { return localStorage.getItem(staleKey(year)) !== null; } catch { return false; }
    }
    function healMirror(year, map) {
        if (!map || !mirrorStale(year)) return;
        try {
            localStorage.setItem(lsKey(year), JSON.stringify(map));
            localStorage.removeItem(staleKey(year));
        } catch { /* 여전히 못 쓰면 표시를 남겨 둔다 */ }
    }

    /**
     * IDB 에서 읽은 값(expected)과 LS 사본이 다른 결과 행 키. 예전 저장은 LS 를 먼저 쓰고 IDB 실패를 넘겼다 —
     * 어느 쪽이 새 값인지 알 수 없으니 옮기기 전에 묻는다.
     */
    function mirrorDiff(year, expected) {
        const ls = readLs(year);
        return Object.keys(expected).filter(k => k !== LAYOUT_KEY && stableJson(ls[k]) !== stableJson(expected[k]));
    }

    /** commit을 되돌리는 변경 — 그사이 아무도 안 고쳤을 때만 (commit의 expected·patch를 뒤집는다) */
    function inverse(expected, patch) {
        const after = applyTo(expected, patch);
        const back = { deletes: [], puts: {} };
        Object.keys(expected).forEach(k => {
            if (expected[k] === undefined) back.deletes.push(k);
            else back.puts[k] = expected[k];
        });
        const afterOnly = {};
        Object.keys(expected).forEach(k => { afterOnly[k] = after[k]; });
        return { expected: afterOnly, patch: back };
    }

    /**
     * 결과 이동 중 표시 — 토양 창이 결과를 옮긴 뒤 접수를 쓰기 전까지 건다.
     * 그 사이 흙토람 창이 읽으면 옛 접수에 새 표지가 붙어 옛 행 입력이 비교 후 쓰기를 통과한다.
     * 창이 죽어 남은 표시는 MOVE_STALE_MS 뒤 무시한다.
     */
    const MOVE_STALE_MS = 15000;
    const moveKey = (year) => `soilResultMove_${year}`;
    /** @returns {boolean} 표시를 걸었는가 — 못 걸면 결과를 옮기지 않는다(용량 초과면 접수 저장도 어차피 실패한다) */
    function beginMove(year) {
        try { localStorage.setItem(moveKey(year), String(Date.now())); return true; }
        catch { return false; }
    }
    function endMove(year) {
        try { localStorage.removeItem(moveKey(year)); } catch { /* 지울 수 없으면 시간이 지나 무시된다 */ }
    }
    function moveInProgress(year) {
        const t = Number(localStorage.getItem(moveKey(year)));
        return t > 0 && Date.now() - t < MOVE_STALE_MS;
    }

    /** 표지 from 으로 본 행 키를 표지 to 의 키로 — 바로 다음 배치가 아니면 알 수 없다(null) */
    function movesBetween(from, to) {
        if (stableJson(from) === stableJson(to)) return {};
        if (to && (to.prev ?? null) === (from?.rev ?? null)) return to.moves || {};
        return null;
    }

    /** 흙토람 화면이 결과 맵에서 떼어 두는 표지 */
    function splitLayout(map) {
        const { [LAYOUT_KEY]: layout, ...rows } = map || {};
        return { layout, rows };
    }

    window.SoilResultRemap = {
        LAYOUT_KEY, inverse, splitLayout, movesBetween, moveKey, beginMove, endMove, moveInProgress,
        bareKey, mainKey, subKey, rowsOf, rowKeySet, hasData, stableJson, plan, stripTags,
        tagCrops, tagSubLots, readResults, commit, applyTo, mirrorDiff, mirrorStale, healMirror
    };
})();
