/**
 * @fileoverview 전체 내보내기·연도 삭제의 자료 처리 (SLS-1-334). 화면은 settings-script.js 가 맡는다.
 * types 는 settings-script.js 의 SAMPLE_TYPES — 시료 종은 거기서만 늘린다.
 */

/** localStorage 에 있는 `${prefix}_${연도}` 키 */
function storedKeys(types) {
    const prefixes = types.flatMap(t => [t.storagePrefix, ...(t.extraKeys || [])]);
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
        .filter(key => /_\d{4}$/.test(key) && prefixes.includes(key.slice(0, -5)));
}

/**
 * 이 PC 의 모든 연도 자료. 키는 저장소 키 그대로(`soilSampleLogs_2026`)다.
 * @returns {Promise<{data:Object, broken:string[], resultsFailed:boolean}>}
 *   broken = 읽을 수 없어 원문 문자열로 담은 키, resultsFailed = 토양 검정결과를 IndexedDB 에서 못 읽어 사본만 담았다
 */
export async function collectExport(types) {
    const data = {};
    const broken = [];
    let resultsFailed = false;
    try {
        await window.AnalysisDB.init();
        for (const [type, year] of await window.AnalysisDB.listYears()) {
            // 퇴비 결과의 정본은 localStorage 다 — IndexedDB 에는 이관 때의 옛 사본만 있다
            if (type === 'soil') data[`soilTestResults_${year}`] = await window.AnalysisDB.getMap(type, year);
        }
    } catch (e) {
        console.error('검정결과 저장소 읽기 실패:', e);
        resultsFailed = true;
    }
    for (const key of storedKeys(types)) {
        if (key in data) continue;
        const raw = localStorage.getItem(key);
        try {
            data[key] = JSON.parse(raw);
        } catch {
            data[key] = raw;
            broken.push(key);
        }
    }
    return { data, broken, resultsFailed };
}

/** 자료가 있는 연도별 접수·검정결과 건수. 검정결과만 남았거나 읽을 수 없는 연도도 지울 수 있게 넣는다 */
export async function collectYearInventory(types) {
    const { data, broken } = await collectExport(types);
    const rows = new Map();
    for (const [key, value] of Object.entries(data)) {
        const year = Number(key.slice(-4));
        const row = rows.get(year) || { year, count: 0, results: 0, broken: false };
        rows.set(year, row);
        if (broken.includes(key)) row.broken = true;
        else if (types.some(t => t.storagePrefix === key.slice(0, -5))) row.count += Array.isArray(value) ? value.length : 0;
        else row.results += Object.keys(value || {}).filter(k => k !== '__layout__').length;
    }
    return [...rows.values()].filter(r => r.count || r.results || r.broken).sort((a, b) => a.year - b.year);
}

/** 값이 채워진 Firebase 설정인가. 해석할 수 없으면(Base64 포함) 설정이 있는 것으로 본다 */
function isFilledConfig(text) {
    if (!text?.trim()) return false;
    try {
        const config = JSON.parse(text);
        return !!(config.apiKey && config.projectId);
    } catch {
        return true;
    }
}

/** 클라우드를 쓰도록 설정된 PC 인가. 인증 파일을 읽지 못하면 쓰는 것으로 본다 */
export async function hasCloudConfig() {
    if (isFilledConfig(localStorage.getItem('firebase_config'))) return true;
    const auth = await window.electronAPI?.readAuthFile?.();
    return !!auth?.error || (!!auth?.exists && isFilledConfig(auth.content));
}

/**
 * 한 연도 삭제: 전 종 조회 → 클라우드 → 자동저장 파일 → 이 PC. 하나라도 실패하면 던진다.
 * localStorage 를 맨 뒤에 지워야 실패한 연도가 목록에 남아 다시 시도할 수 있다.
 * @returns {Promise<{cloud:number}>} 클라우드에서 지운 건수
 */
export async function purgeYearData(types, year) {
    try {
        await window.AnalysisDB.init();
    } catch (e) {
        throw new Error(`검정결과 저장소를 열지 못해 삭제하지 않았습니다. (${e.message})`);
    }

    const cloudDocs = [];
    if (window.firestoreDb?.isEnabled?.()) {
        for (const type of types) {
            const res = await window.firestoreDb.getAllWithMeta(type.key, year);
            if (res.failed || res.fromCache) {
                throw new Error(`클라우드의 ${type.name} 자료를 확인하지 못해 삭제하지 않았습니다. 인터넷 연결을 확인한 뒤 다시 시도하세요.`);
            }
            res.documents.forEach(doc => cloudDocs.push([type.key, doc.id]));
        }
    } else if (await hasCloudConfig()) {
        throw new Error('클라우드에 연결되지 않아 삭제하지 않았습니다. 인터넷 연결을 확인하고 이 화면을 다시 연 뒤 시도하세요.');
    }

    let cloud = 0;
    for (const [key, id] of cloudDocs) {
        if (!(await window.firestoreDb.delete(key, year, id))) {
            throw new Error(`클라우드 자료 ${cloudDocs.length}건 중 ${cloud}건만 지우고 멈췄습니다. 이 PC의 자료는 그대로 있습니다. 다시 시도하세요.`);
        }
        cloud++;
    }

    // 파일이 남으면 그 연도를 다시 열 때 지운 자료가 되살아난다
    if (window.electronAPI?.isElectron === true) {
        for (const type of types) {
            const path = await window.electronAPI.getAutoSavePath(type.key, year);
            const res = await window.electronAPI.writeFile(path, '[]');
            if (!res?.success) {
                throw new Error(`자동저장 파일을 비우지 못했습니다(${path}). 이 PC의 자료는 그대로 있습니다(클라우드를 쓰면 클라우드 자료는 이미 삭제됨). USB를 연결하거나 자동저장 폴더를 바꾼 뒤 다시 시도하세요.`);
            }
        }
    }

    for (const type of types) await window.AnalysisDB.deleteYear(type.key, year);
    for (const type of types) {
        [...(type.extraKeys || []), ...(type.purgeKeys || [])]
            .forEach(prefix => localStorage.removeItem(`${prefix}_${year}`));
        // '[]' 는 「지웠다」는 표시다 — 키가 없으면 옛 폴더의 백업이 묻지 않고 되살아난다
        localStorage.setItem(`${type.storagePrefix}_${year}`, '[]');
    }
    return { cloud };
}
