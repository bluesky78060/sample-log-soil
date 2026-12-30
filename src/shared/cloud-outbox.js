/**
 * @fileoverview 클라우드 보류함 — 아직 클라우드에 닿지 않은 수정·삭제 (SLS-1-339)
 *
 * localStorage `<module>CloudPending_<연도>` = { id: { op: 'up'|'del', base, token } }. id 당 하나, 마지막 조작이 덮는다.
 *   base  = 고치기 전에 본 서버 updatedAt. null = 모른다. 이보다 새 문서가 있으면 다른 PC 가 고친 것이다.
 *   token = 조작마다 새 값. 올리는 사이 다시 고쳤는지 가린다.
 *   sent  = 마지막으로 올려 본 사본. 서버 문서가 이것이면 확인을 못 했어도 자기 업로드다.
 * 레코드의 표시 (업로드 사본에서는 뺀다):
 *   cloudAt  = 마지막으로 본 서버 updatedAt
 *   syncedAt = 있으면 cloudAt 이후 고치지 않았다(클라우드 우선). 고치면 지운다. true = 클라우드에 있지만 내용이 같은지는 모른다
 *
 * ⚠️ 확인(조회)과 쓰기 사이는 원자적이지 않다 — 그 짧은 틈의 다른 PC 수정은 덮인다.
 */

const LOCK_NAME = 'sample-log-cloud-outbox';

/** 키 순서와 무관한 문자열 — 같은 값이면 같다 (JSON.stringify는 키 순서가 바뀌면 다르다) */
export function canonical(v) {
    if (v && typeof v.toJSON === 'function') v = v.toJSON();
    if (Array.isArray(v)) return `[${v.map(x => (x === undefined ? 'null' : canonical(x))).join(',')}]`;
    if (v && typeof v === 'object') {
        const keys = Object.keys(v).filter(k => v[k] !== undefined && typeof v[k] !== 'function').sort();
        return `{${keys.map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
    }
    return JSON.stringify(v) ?? 'null';
}

const idOf = (l) => String(l?.id ?? '').trim();

/** 서버 시각만 {seconds, nanoseconds} 로. 문자열 등은 서버가 찍은 것이 아니라 null */
const stampOf = (t) => (typeof t?.seconds === 'number' ? { seconds: t.seconds, nanoseconds: t.nanoseconds || 0 } : null);

const isNewer = (a, b) => !!a && (a.seconds - b.seconds || a.nanoseconds - b.nanoseconds) > 0;

const timeOf = (t) => {
    const s = stampOf(t);
    return s ? s.seconds * 1000 + s.nanoseconds / 1e6 : (new Date(t || 0).getTime() || 0);
};

/** 클라우드 문서가 이 사본의 업무 값을 모두 담고 있는가. 문서에만 있는 값(createdAt 등)은 보지 않는다 */
const covers = (doc, l) => Object.keys(l)
    .every(k => ['id', 'syncedAt', 'updatedAt', 'cloudAt'].includes(k) || canonical(doc[k]) === canonical(l[k]));

/** 클라우드 문서를 로컬 레코드로 */
function fromCloud(doc) {
    const stamp = stampOf(doc.updatedAt);
    return stamp ? { ...doc, cloudAt: stamp, syncedAt: stamp } : doc;
}

function readLogs(key) {
    try {
        const logs = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(logs) ? logs : null;
    } catch {
        return null;
    }
}

const outboxKey = (type, year) => `${type}CloudPending_${year}`;

export function readOutbox(type, year) {
    try {
        return JSON.parse(localStorage.getItem(outboxKey(type, year))) || {};
    } catch {
        return {};
    }
}

function writeOutbox(type, year, items) {
    if (Object.keys(items).length === 0) localStorage.removeItem(outboxKey(type, year));
    else localStorage.setItem(outboxKey(type, year), JSON.stringify(items));
}

function pendingYears(type) {
    return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
        .filter(k => k?.startsWith(`${type}CloudPending_`)).map(k => k.slice(-4));
}

export const hasPending = (type) => pendingYears(type).length > 0;

const PROJECT_KEY = 'cloudProjectId';

/** 다른 Firebase 프로젝트에서 받은 표시를 믿으면 「서버에서 지워졌다」가 되어 이 PC 의 접수를 지운다 */
export function forgetOldProject(projectId, storagePrefixes) {
    const before = localStorage.getItem(PROJECT_KEY);
    if (before && before !== projectId) {
        const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
        for (const key of keys) {
            if (!storagePrefixes.some(p => key.startsWith(`${p}_`))) continue;
            const logs = readLogs(key);
            if (logs) localStorage.setItem(key, JSON.stringify(logs.map(l => ({ ...l, syncedAt: undefined, cloudAt: undefined }))));
        }
        for (const key of keys) if (/CloudPending_\d{4}$/.test(key)) localStorage.removeItem(key);
    }
    localStorage.setItem(PROJECT_KEY, projectId);
}

/**
 * @param {Array<{id: string, op: 'up'|'del', base?: Object}>} ops
 * @returns {boolean} false = 못 썼다(용량)
 */
export function enqueue(type, year, ops) {
    if (ops.length === 0) return true;
    const items = readOutbox(type, year);
    for (const { id, op, base } of ops) {
        items[id] = { ...items[id], op, base: items[id] ? items[id].base : (base || null), token: `${Date.now()}-${Math.random()}` };
    }
    try {
        writeOutbox(type, year, items);
        return true;
    } catch (e) {
        (window.logger?.warn || console.warn)('클라우드 보류함 저장 실패:', e);
        return false;
    }
}

// ========================================
// 병합
// ========================================

/** 클라우드 목록을 조회하기 **직전**의 이 PC 상태 — 조회하는 사이 올리거나 지운 것을 목록이 모른다 */
export function snapshotBeforeRead(type, storageKey, year) {
    return {
        pending: readOutbox(type, year),
        seen: new Map((readLogs(storageKey) || []).map(l => [idOf(l), canonical(l?.cloudAt)]))
    };
}

/**
 * 로컬·클라우드 목록에서 어느 쪽을 남길지 정해 SyncUtils 병합에 넘길 두 목록을 만든다.
 * 보류 중인 접수의 충돌은 여기서 판정하지 않는다 — flushOutbox 가 서버를 다시 보고 정한다.
 * @returns {{local: Array, cloud: Array, dirty: Array}} dirty = 고쳤는데 보류함에 없어 다시 넣어야 하는 레코드
 */
export function applyOutbox(type, year, local, cloud, start) {
    const pending = { ...start.pending, ...readOutbox(type, year) };
    const mine = new Map(local.map(l => [idOf(l), l]));
    const inCloud = new Set();
    const nextCloud = [];
    const dirty = [];
    const held = (id, l) => pending[id] || start.seen.get(id) !== canonical(l.cloudAt);

    for (const doc of cloud) {
        const id = idOf(doc);
        const l = mine.get(id);
        inCloud.add(id);
        if (!l) {
            if (pending[id]?.op !== 'del' && !start.seen.has(id)) nextCloud.push(fromCloud(doc));
            continue;
        }
        const stamp = stampOf(doc.updatedAt);
        const keepDirty = (base) => {
            const d = { ...l, cloudAt: base };
            delete d.syncedAt;
            dirty.push(d);
            return d;
        };
        if (held(id, l)) nextCloud.push(l);
        else if (l.cloudAt && !l.syncedAt) nextCloud.push(keepDirty(l.cloudAt));
        else if (l.cloudAt && l.syncedAt !== true) nextCloud.push(stamp && !isNewer(l.cloudAt, stamp) ? fromCloud(doc) : l);
        else if (covers(doc, l) || timeOf(doc.updatedAt) > timeOf(l.updatedAt)) nextCloud.push(fromCloud(doc));
        else if (!stamp) nextCloud.push(l);
        else if (timeOf(l.updatedAt) > timeOf(doc.updatedAt)) nextCloud.push(keepDirty(stamp));
        // 같은 시각인데 내용이 다르다 — 로드가 채운 기본값일 수 있어 올리지 않는다(올리면 PC 마다 연도 전체를 다시 올린다)
        else nextCloud.push({ ...l, cloudAt: stamp, syncedAt: true });
    }
    const rest = [];
    for (const l of local) {
        const id = idOf(l);
        if (id && inCloud.has(id)) continue;
        (id && held(id, l) ? nextCloud : rest).push(l);
    }
    return { local: rest, cloud: nextCloud, dirty };
}

// ========================================
// 올리기
// ========================================

/**
 * 서버에서 읽은 문서(docs)를 이 PC 의 대장과 보류함에 반영한다. 지워진 접수는 되살리지 않는다.
 * token 이 그대로면 끝난 것이고, 바뀌었으면(올리는 사이 다시 고침) 새 항목의 base 만 올린다.
 * @param {Map<string, Object>} sent 문서와 같아야 할 사본. 없거나 다르면 클라우드 문서가 이긴 것이다
 * @returns {Set<string>} 끝난 id
 */
function land(type, year, key, docs, sent, tokens) {
    const done = new Set();
    const logs = readLogs(key);
    if (!logs || docs.size === 0) return done;
    const items = readOutbox(type, year);
    const mine = (id) => sent.has(id) && covers(docs.get(id), sent.get(id));
    const found = new Set();
    logs.forEach((l, i) => {
        const id = idOf(l);
        const doc = docs.get(id);
        if (!doc) return;
        found.add(id);
        const stamp = stampOf(doc.updatedAt);
        // 올리는 사이 고쳤는데 보류함에 못 쓴 수정은 「올림」 표시 없이 남긴다 — 다음 로드가 올린다
        if (items[id]?.token === tokens[id]) {
            logs[i] = !mine(id) ? fromCloud(doc) : { ...l, cloudAt: stamp, ...(covers(doc, l) ? { syncedAt: stamp } : {}) };
        }
        else if (mine(id)) logs[i] = { ...l, cloudAt: stamp };
    });
    for (const [id, doc] of docs) {
        if (!found.has(id) && items[id]?.op === 'del' && items[id].token === tokens[id]) logs.push(fromCloud(doc));   // 취소한 삭제
    }
    let written = true;
    try {
        localStorage.setItem(key, JSON.stringify(logs));
    } catch (e) {
        written = false;
        (window.logger?.warn || console.warn)('클라우드 반영을 대장에 쓰지 못함:', e);
    }
    for (const [id, doc] of docs) {
        if (written && items[id]?.token === tokens[id]) {
            delete items[id];
            done.add(id);
        } else if (items[id] && mine(id)) {
            items[id].base = stampOf(doc.updatedAt);
        }
    }
    writeOutbox(type, year, items);
    return done;
}

/** 올린 문서를 다시 읽어 서버 시각을 받아 적는다. @returns {Promise<boolean>} 확인했는지 */
export async function confirmUploads(type, year, key, sent, tokens) {
    const docs = await window.firestoreDb.getFromServer(type, year, [...sent.keys()]);
    if (docs) {
        land(type, year, key, new Map([...docs].filter(([, d]) => d)), sent, tokens);
        return true;
    }
    return false;
}

export const tokensOf = (items) => Object.fromEntries(Object.entries(items).map(([id, i]) => [id, i.token]));

function settle(type, year, ids, tokens) {
    const items = readOutbox(type, year);
    for (const id of ids) if (items[id]?.token === tokens[id]) delete items[id];
    writeOutbox(type, year, items);
}

async function flushYear(type, storagePrefix, year, toCloud) {
    const result = { failed: false, kept: [], restored: [] };
    const key = `${storagePrefix}_${year}`;
    const items = readOutbox(type, year);
    const logs = readLogs(key);
    if (!logs) return result;   // 깨진 대장으로 「로컬에 없다」를 판정하지 않는다
    const tokens = tokensOf(items);
    const local = new Map(logs.map(l => [idOf(l), l]));
    // 로컬에 없는 up, 로컬에 남아 있는 del 은 할 일이 아니다
    const [todo, void_] = [[], []];
    for (const id of Object.keys(items)) ((items[id].op === 'up') === local.has(id) ? todo : void_).push(id);
    settle(type, year, void_, tokens);
    if (todo.length === 0) return result;

    const db = window.firestoreDb;
    const docs = await db.getFromServer(type, year, todo);
    if (!docs) return { ...result, failed: true };

    const bases = {};
    const sent = new Map();
    const same = new Map();
    const toDelete = [];
    const newer = new Map();   // 다른 PC 가 고쳤다 — 클라우드를 남긴다
    const landing = new Map();
    for (const id of todo) {
        const { op, sent: prev } = items[id];
        const doc = docs.get(id);
        const stamp = stampOf(doc?.updatedAt);
        const base = prev && doc && covers(doc, prev) ? stamp : items[id].base;
        bases[id] = base;
        if (op === 'del') {
            if (stamp && (!base || isNewer(stamp, base))) newer.set(id, doc);
            else toDelete.push(id);
            continue;
        }
        const copy = { ...toCloud(local.get(id)), id };
        if (stamp && covers(doc, copy)) same.set(id, copy);
        else if (doc && (base ? isNewer(stamp, base) : timeOf(doc.updatedAt) > timeOf(copy.updatedAt))) newer.set(id, doc);
        else sent.set(id, copy);
    }
    for (const id of same.keys()) landing.set(id, docs.get(id));
    for (const [id, doc] of newer) landing.set(id, doc);
    const landed = land(type, year, key, landing, same, tokens);
    for (const [id, doc] of newer) {
        if (!landed.has(id)) continue;
        if (items[id].op === 'del') result.restored.push(doc.receptionNumber);
        else result.kept.push(local.get(id).receptionNumber);
    }

    if (sent.size > 0) {
        const pending = readOutbox(type, year);
        // shortcut: 많이 올릴 때는 사본을 안 적는다(공간이 두 배). 그때 확인을 못 하면 다음 수정이 자기 업로드와 충돌할 수 있다
        if (sent.size <= 100) {
            for (const [id, copy] of sent) if (pending[id]) Object.assign(pending[id], { sent: copy, base: bases[id] });
        }
        try {
            writeOutbox(type, year, pending);
        } catch (e) {
            (window.logger?.warn || console.warn)('보낸 사본을 보류함에 적지 못함:', e);
        }
        const ok = new Set();
        const all = await db.batchSave(type, year, [...sent.values()], ids => ids.forEach(id => ok.add(id)));
        const uploaded = new Map([...sent].filter(([id]) => all || ok.has(id)));
        const confirmed = uploaded.size === 0 || await confirmUploads(type, year, key, uploaded, tokens);
        result.failed = !all || !confirmed;
    }
    const deleted = await Promise.all(toDelete.map(id => db.delete(type, year, id)));
    settle(type, year, toDelete.filter((_, i) => deleted[i]), tokens);
    if (deleted.includes(false)) result.failed = true;
    return result;
}

let tail = Promise.resolve();

/** 한 번에 하나 — 이 창은 promise 로, 다른 창과는 navigator.locks 로 (없거나 거부되면 이 창만) */
function exclusive(fn) {
    const run = async () => {
        let started = false;
        try {
            if (navigator.locks?.request) return await navigator.locks.request(LOCK_NAME, () => { started = true; return fn(); });
        } catch (e) {
            if (started) throw e;
        }
        return fn();
    };
    tail = tail.catch(() => {}).then(run);
    return tail;
}

/**
 * 보류함의 모든 연도를 올린다. 온라인·Firebase 확인은 호출자 몫이다.
 * @param {(log: Object) => Object} toCloud 업로드 사본
 * @returns {Promise<{years: string[], failed: boolean, kept: string[], restored: string[]}>}
 *   kept = 클라우드를 남기고 이 PC 의 수정을 버린 접수번호, restored = 삭제를 취소한 접수번호
 */
export function flushOutbox(type, storagePrefix, toCloud) {
    return exclusive(async () => {
        const total = { years: pendingYears(type), failed: false, kept: [], restored: [] };
        for (const year of total.years) {
            try {
                const r = await flushYear(type, storagePrefix, Number(year), toCloud);
                total.failed = total.failed || r.failed;
                total.kept.push(...r.kept);
                total.restored.push(...r.restored);
            } catch (e) {
                (window.logger?.error || console.error)('클라우드 보류분 올리기 실패:', e);
                total.failed = true;
            }
        }
        return total;
    });
}
