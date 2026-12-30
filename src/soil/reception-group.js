/**
 * 접수번호 그룹핑 순수 로직 (DOM/매니저 비의존 · 단위 테스트 대상)
 *
 * 본필지+하위필지 연동 규칙:
 *  - 접수번호 '503', '503-1', '503-2'는 첫 '-' 앞의 본번 '503'으로 같은 그룹.
 *  - 성토(F접두) 시료는 번호가 같아도 일반 시료와 별개 그룹으로 분리한다.
 *    예: '503'과 'F503'은 base는 같지만 isFill이 달라 다른 그룹.
 *  - 구분(landClass1)이 다르면 번호가 같아도 별개 그룹. 빈 값은 '농가의뢰'. 문자열 target은 비교하지 않는다.
 *  - 본번이 빈 문자열('')이면 그룹 없음(어떤 그룹과도 매칭되지 않음).
 *  - 같은 「한 시료 묶음」(sampleBundleId)은 번호가 달라도 같은 그룹 (SLS-1-312). groupId는 보지 않는다.
 *
 * SoilSampleManager의 완료 버튼 그룹 연동(_bindTableEvents)과
 * 일괄 완료 대상 계산(_bindBulkActions)이 모두 이 함수에 위임한다(알고리즘 단일화).
 *
 * @global window.ReceptionGroup
 */
(function () {
    'use strict';

    // sample-bundle.js의 bundleIdOf와 같은 규칙 — 이 모듈은 단독으로도 쓰여 사본을 둔다
    const bundleOf = (log) => (typeof log?.sampleBundleId === 'string' ? log.sampleBundleId.trim() : '');

    // sample-bundle.js의 landClassOf와 같은 규칙
    const landClassOf = (log) => (log?.landClass1 && String(log.landClass1).trim()) || '농가의뢰';

    /**
     * 접수번호를 그룹 키로 파싱한다.
     * @param {string} receptionNumber - 접수번호 (예: '503-1', 'F503')
     * @returns {{base: string, isFill: boolean}} base=본번(F제거·'-' 앞), isFill=성토 여부
     */
    function parseReceptionGroup(receptionNumber) {
        const rec = receptionNumber || '';
        return { base: rec.replace(/^F/, '').split('-')[0], isFill: rec.startsWith('F') };
    }

    /**
     * 두 접수번호가 같은 그룹(같은 본번 + 같은 성토 여부)인지.
     * base가 빈 문자열이면 항상 false.
     * @param {string} recA
     * @param {string} recB
     * @returns {boolean}
     */
    function isSameGroup(recA, recB) {
        const a = parseReceptionGroup(recA);
        const b = parseReceptionGroup(recB);
        return a.base !== '' && a.base === b.base && a.isFill === b.isFill;
    }

    /**
     * 기준 시료와 같은 그룹인 로그 전체를 반환한다 (테이블 완료 버튼용).
     * 기준을 로그 객체로 주면 같은 묶음(번호가 달라도)까지 넣는다. 접수번호 문자열만 주면 본번 그룹만.
     * @param {Array<{receptionNumber?: string, sampleBundleId?: string}>} logs
     * @param {string|{receptionNumber?: string, sampleBundleId?: string}} target 접수번호 또는 기준 로그
     * @returns {Array} 같은 그룹 로그 배열 (본번도 묶음도 없으면 빈 배열)
     */
    function findRelatedLogs(logs, target) {
        const targetLog = (target && typeof target === 'object') ? target : null;
        const parsed = parseReceptionGroup(targetLog ? (targetLog.receptionNumber || '') : target);
        const targetBundle = bundleOf(targetLog);
        if (parsed.base === '' && !targetBundle) return [];
        return (logs || []).filter(l => {
            if (targetBundle && bundleOf(l) === targetBundle) return true;
            if (parsed.base === '') return false;
            const g = parseReceptionGroup(l.receptionNumber || '');
            return g.base === parsed.base && g.isFill === parsed.isFill
                && (!targetLog || landClassOf(l) === landClassOf(targetLog));
        });
    }

    /**
     * 선택된 id들의 그룹 + 연관 로그까지 포함한 대상 id 집합을 반환한다 (일괄 완료용).
     * 선택된 항목은 본번이 비어도 무조건 포함하고, 그 외에는 선택 그룹과 일치할 때만 포함한다.
     * @param {Array<{id: *, receptionNumber?: string}>} logs
     * @param {Array<string|number>} selectedIds
     * @returns {Set<string>} 대상 id 문자열 집합
     */
    function computeBulkTargetIds(logs, selectedIds) {
        const all = logs || [];
        const selectedSet = new Set((selectedIds || []).map(String));
        // 선택된 항목들의 그룹 키 목록 (본번 있는 것만)
        const selectedGroups = (selectedIds || [])
            .map(id => {
                const log = all.find(l => String(l.id) === String(id));
                return { ...parseReceptionGroup(log?.receptionNumber || ''), landClass: landClassOf(log) };
            })
            .filter(g => g.base);
        const selectedBundles = new Set((selectedIds || [])
            .map(id => bundleOf(all.find(l => String(l.id) === String(id))))
            .filter(Boolean));

        const targetIds = new Set();
        all.forEach(log => {
            if (selectedSet.has(String(log.id))) {
                targetIds.add(String(log.id));
                return;
            }
            if (selectedBundles.has(bundleOf(log))) {
                targetIds.add(String(log.id));
                return;
            }
            const g = parseReceptionGroup(log.receptionNumber || '');
            if (g.base && selectedGroups.some(s => s.base === g.base && s.isFill === g.isFill && s.landClass === landClassOf(log))) {
                targetIds.add(String(log.id));
            }
        });
        return targetIds;
    }

    const api = { parseReceptionGroup, isSameGroup, findRelatedLogs, computeBulkTargetIds };
    if (typeof window !== 'undefined') window.ReceptionGroup = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
