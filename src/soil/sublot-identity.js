/**
 * 하위필지 식별과 작물 배정 — 순수 로직 (SLS-1-315, sample-log-electron SAMPL-1-159·161 이식)
 *
 * 작물의 `subLotTarget`은 상위 작물 모달에서 고른 하위필지 **주소**다. 확정하면 `distributeCrops`가
 * 그 작물을 실제로 `subLot.crops`로 옮긴다 — 목록·엑셀·흙토람은 `subLot.crops`만 읽는다.
 * 인덱스가 아니라 주소를 키로 쓰는 이유: 하위필지를 지우면 인덱스가 밀려 다른 하위필지를 가리킨다.
 * 그래서 주소 중복은 `canAdd`가 입력 때 막는다.
 *
 * 옛 꼬리표(배정만 하고 옮기지 않은 작물)는 `migrateParcels`가 옮긴다. 결과 행 키가 자리 순서라
 * 부르는 쪽이 결과 이동(SLS-1-314)과 함께 써야 한다 — 토양 화면 로드(`_migrateLegacySubLots`)와 수정 화면.
 *
 * @global window.SubLotIdentity
 */
(function () {
    'use strict';

    const ALL = 'all';

    /** 하위필지 원소(문자열=옛 자료, 객체)의 식별 키 = 주소 */
    function keyOf(lot) {
        if (lot === null || lot === undefined) return '';
        const raw = (typeof lot === 'object') ? lot.lotAddress : lot;
        return String(raw ?? '').trim();
    }

    /** 드롭다운 옵션. 주소가 없거나 예약값 'all'인 하위필지는 '전체'와 구분되지 않아 뺀다 (그 하위필지 카드의 작물 추가는 남는다) */
    function buildOptions(subLots) {
        const options = [{ value: ALL, label: '전체 (상위 필지 전체)' }];
        (Array.isArray(subLots) ? subLots : []).forEach((lot, idx) => {
            const key = keyOf(lot);
            if (!key || key === ALL) return;
            options.push({ value: key, label: `하위 ${idx + 1}: ${key}` });
        });
        return options;
    }

    /** 하위필지로 추가할 수 있는가 — 주소가 키라 중복을 허용하면 지울 때 배정이 조용히 남은 쪽으로 옮겨 간다 */
    function canAdd(address, subLots) {
        const key = String(address ?? '').trim();
        if (!key) return { ok: false, reason: '주소를 입력하세요.' };
        if (key === ALL) return { ok: false, reason: `'${ALL}'은 예약된 값이라 하위필지 주소로 쓸 수 없습니다.` };
        if ((Array.isArray(subLots) ? subLots : []).some((lot) => keyOf(lot) === key)) {
            return { ok: false, reason: `이미 있는 하위필지입니다: ${key}` };
        }
        return { ok: true };
    }

    /** 저장된 배정이 지금도 유효한 하위필지를 가리키면 그 키, 아니면 'all' */
    function resolveTarget(subLotTarget, subLots) {
        const target = String(subLotTarget ?? '').trim();
        if (!target || target === ALL) return ALL;
        return (Array.isArray(subLots) ? subLots : []).some((lot) => keyOf(lot) === target) ? target : ALL;
    }

    function labelOf(subLotTarget, subLots) {
        const resolved = resolveTarget(subLotTarget, subLots);
        return resolved === ALL ? '' : `[${resolved}]`;
    }

    /** 예전 드롭다운(객체를 value에 넣음)이 남긴 값 */
    const isGarbageTarget = (value) => String(value ?? '').trim() === '[object Object]';

    /** 식별 가능한 하위필지가 하나라도 있어야 배정이 무효라고 판정할 수 있다 */
    function canJudge(subLots) {
        return (Array.isArray(subLots) ? subLots : []).some((l) => !!keyOf(l));
    }

    /**
     * 수정 화면용 정리. 판정할 수 없으면(하위필지가 없음) 원값을 둔다 — 분할 레코드의 형제처럼 하위필지 없이
     * 배정만 남은 레코드를 열고 확인만 눌러도 배정이 사라지면 안 된다.
     */
    function resolveForEdit(subLotTarget, subLots) {
        if (isGarbageTarget(subLotTarget)) return ALL;
        if (!canJudge(subLots)) return subLotTarget;
        return resolveTarget(subLotTarget, subLots);
    }

    /** 필지들의 배정을 제자리에서 정리한다(저장 직전). 바꾼 작물 수를 돌려준다 */
    function normalizeParcels(parcels) {
        let changed = 0;
        for (const parcel of (Array.isArray(parcels) ? parcels : [])) {
            if (!parcel) continue;
            // 하위필지 자신의 작물에 남은 배정은 무의미하다(이미 그 하위필지 것이다)
            for (const lot of (Array.isArray(parcel.subLots) ? parcel.subLots : [])) {
                if (!lot || typeof lot !== 'object' || !Array.isArray(lot.crops)) continue;
                for (const crop of lot.crops) {
                    if (crop && crop.subLotTarget !== undefined && crop.subLotTarget !== ALL) {
                        crop.subLotTarget = ALL;
                        changed++;
                    }
                }
            }
            if (!Array.isArray(parcel.crops)) continue;
            for (const crop of parcel.crops) {
                if (!crop || crop.subLotTarget === undefined) continue; // 없던 필드를 새로 만들지 않는다
                const after = resolveForEdit(crop.subLotTarget, parcel.subLots);
                if (crop.subLotTarget !== after) {
                    crop.subLotTarget = after;
                    changed++;
                }
            }
        }
        return changed;
    }

    /**
     * 주소 → 하위필지 객체. 걷기(collectCrops)·나누기(distributeCrops)가 같은 규칙을 써야 작물이 복제되지 않는다.
     * 빈 주소·'all'은 빼고, 중복은 첫 번째만, 같은 주소면 객체(작물을 가질 수 있음)가 문자열보다 먼저다.
     * promote=true일 때만 문자열을 객체로 바꾼다 — 모달을 열기만 하고 취소했는데 자료 모양이 바뀌면 안 된다.
     */
    function indexSubLots(subLots, promote) {
        const byKey = new Map();
        const list = Array.isArray(subLots) ? subLots : [];
        const isObj = (i) => list[i] && typeof list[i] === 'object';
        const order = [...list.keys()].filter(isObj).concat([...list.keys()].filter((i) => !isObj(i)));
        order.forEach((i) => {
            const lot = list[i];
            const key = keyOf(lot);
            if (!key || key === ALL || byKey.has(key)) return;
            if (promote) {
                if (typeof lot === 'string') list[i] = { lotAddress: lot, crops: [] };
                else if (!Array.isArray(lot.crops)) lot.crops = [];
            }
            byKey.set(key, list[i]);
        });
        return byKey;
    }

    /** 상위 작물 + 하위필지 작물을 편집용 한 목록으로 (소속은 subLotTarget). 기존 꼬리표는 덮어쓰지 않는다 */
    function collectCrops(parcel) {
        const out = [];
        for (const c of (Array.isArray(parcel?.crops) ? parcel.crops : [])) {
            if (c) out.push({ ...c, subLotTarget: c.subLotTarget ?? ALL });
        }
        for (const [key, lot] of indexSubLots(parcel?.subLots)) {
            if (typeof lot !== 'object' || !Array.isArray(lot.crops)) continue;
            for (const c of lot.crops) if (c) out.push({ ...c, subLotTarget: key });
        }
        return out;
    }

    /**
     * 편집 결과를 `parcel.crops`와 각 `subLot.crops`로 제자리에서 다시 나눈다.
     * 가리킬 하위필지가 없는 작물은 버리지 않고 상위에 둔다. 판정할 수 없으면 꼬리표도 남긴다(resolveForEdit와 같은 규칙).
     */
    function distributeCrops(parcel, crops) {
        if (!parcel) return;
        const subLots = Array.isArray(parcel.subLots) ? parcel.subLots : [];
        const byKey = indexSubLots(subLots, true);
        for (const lot of byKey.values()) lot.crops = [];
        const judgeable = canJudge(subLots);
        const own = [];
        for (const c of (Array.isArray(crops) ? crops : [])) {
            if (!c) continue;
            const target = String(c.subLotTarget ?? ALL);
            const lot = target !== ALL ? byKey.get(target) : null;
            const { subLotTarget, ...rest } = c;
            if (lot) lot.crops.push(rest);
            else if (target !== ALL && !judgeable) own.push({ ...rest, subLotTarget });
            else own.push(rest);
        }
        parcel.crops = own;
    }

    /** 이 필지가 쓸 수 있는 하위필지를 가졌는가 — 있으면 작물이 여럿이어도 접수 1건이다 (electron 2026-08-20 확정 규칙) */
    function hasUsableSubLots(parcel) {
        return canJudge(parcel && parcel.subLots);
    }

    /** 꼬리표만 달고 상위에 남은 작물이 있는가 — 가리킬 하위필지가 없는 꼬리표(분할 레코드의 형제)는 세지 않는다 */
    function needsMigration(parcels) {
        return (Array.isArray(parcels) ? parcels : []).some((parcel) => {
            if (!parcel || !Array.isArray(parcel.crops)) return false;
            const byKey = indexSubLots(parcel.subLots, false);
            return parcel.crops.some((c) => c && String(c.subLotTarget ?? ALL) !== ALL && byKey.has(String(c.subLotTarget)));
        });
    }

    /**
     * 옛 꼬리표 배정을 실제 이동으로 옮긴다(제자리). 작물 객체째 옮기므로 결과 행 키 표시(_resultKey)도 따라간다.
     * 가리킬 하위필지가 없는 꼬리표는 그대로 둔다 — 분할 레코드(subLots: [])의 배정을 지우면 되살릴 수 없다.
     * 이름·면적·단위가 같은 작물이 이미 그 하위필지에 있으면 넣지 않는다(같은 입력이 두 번 기록된 것).
     * @returns {number} 상위에서 뺀 작물 수
     */
    function migrateParcels(parcels) {
        let moved = 0;
        for (const parcel of (Array.isArray(parcels) ? parcels : [])) {
            if (!parcel || !Array.isArray(parcel.crops) || !Array.isArray(parcel.subLots)) continue;
            if (!needsMigration([parcel])) continue;
            const byKey = indexSubLots(parcel.subLots, true);
            const before = new Map([...byKey].map(([k, lot]) => [k, lot.crops.slice()]));
            const own = [];
            for (const crop of parcel.crops) {
                const target = String(crop?.subLotTarget ?? ALL);
                const lot = crop && target !== ALL ? byKey.get(target) : null;
                if (!lot) { own.push(crop); continue; }
                const { subLotTarget, ...rest } = crop; // eslint-disable-line no-unused-vars
                const dup = before.get(target).some((c) => c && c.name === rest.name
                    && String(c.area ?? '') === String(rest.area ?? '') && (c.unit || 'm2') === (rest.unit || 'm2'));
                if (!dup) lot.crops.push(rest);
                moved++;
            }
            parcel.crops = own;
        }
        return moved;
    }

    window.SubLotIdentity = {
        ALL, keyOf, buildOptions, canAdd, resolveTarget, resolveForEdit, canJudge, labelOf,
        normalizeParcels, indexSubLots, collectCrops, distributeCrops, hasUsableSubLots,
        needsMigration, migrateParcels
    };
})();
