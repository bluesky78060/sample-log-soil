import { hasCloudConfig } from '../settings/year-data.js';
import { applyOutbox, canonical, enqueue, flushOutbox, hasPending, snapshotBeforeRead } from './cloud-outbox.js';

// ========================================
// Base Sample Manager 클래스
// 모든 시료 타입의 공통 기능을 관리하는 기본 클래스
// ========================================

/**
 * 시료 관리의 기본 클래스
 * 지원 시료 2종(soil, compost)이 공통으로 사용한다.
 * SLS-1-192에서 5종 통합본의 공통 골격 20개를 백포트했다 — 편집/리셋 Template Method,
 * 필터 매처, 폼 데이터 수집, 라벨 인쇄. 시료 종 추가 시 이 계층을 먼저 확인할 것.
 */
class BaseSampleManager {
    /**
     * @param {Object} config - 시료 타입별 설정
     * @param {string} config.moduleKey - 모듈 키 (예: 'soil', 'water')
     * @param {string} config.moduleName - 모듈 표시명 (예: '토양', '수질분석')
     * @param {string} config.storageKey - localStorage 키 (예: 'soilSampleLogs')
     * @param {boolean} config.debug - 디버그 모드 여부
     */
    constructor(config) {
        // 설정
        this.moduleKey = config.moduleKey;
        this.moduleName = config.moduleName;
        this.storageKey = config.storageKey;
        this.sampleType = config.sampleType || config.moduleName;
        this.autoSaveFile = config.autoSaveFile || `${config.moduleKey}-autosave.json`;
        this.debug = config.debug || false;

        // 상태
        this.sampleLogs = [];
        this.selectedYear = new Date().getFullYear().toString();
        this.editingId = null;
        // 그룹 묶음 수정용 멤버 ID 목록 (단건 편집 시 빈 배열)
        // SLS-1-192: 백포트된 editSample/resetForm 본문이 참조하므로 복원
        this.editingGroupIds = [];
        // 검색 필터 상태 (서브클래스가 자체 기본값으로 덮어쓸 수 있음)
        // SLS-1-192: 백포트된 필터 매처(matchesNameFilter 등)가 전제
        this.currentSearchFilter = {
            dateFrom: '', dateTo: '', name: '',
            receptionFrom: '', receptionTo: '', completed: ''
        };
        this.currentPage = 1;
        this.itemsPerPage = 100;
        this.totalPages = 1;
        this.listViewStale = true;  // PER-5: 목록 뷰 리렌더 필요 여부
        this._firebaseCache = new Map();  // PER-9: 연도별 Firebase 데이터 캐시 { data, timestamp }
        this._firebaseCacheTTL = 30000;   // PER-9: 캐시 유효 시간 (30초)
        this._firebaseCacheMax = 5;       // 메모리 누수 방지: 캐시 보관 연도 상한
        this._cloudSyncFailed = false;       // L2: 클라우드 동기화 실패 상태 (중복 토스트 방지)
        this._localSaveFailed = false;       // SLS-1-198: 직전 saveLogs의 localStorage 기록 실패 여부
        this._cloudConfigured = false;       // 클라우드 설정이 있는 PC 인가 — init 에서 한 번 판정 (SLS-1-339)
        this._onlineStartHandler = null;     // 오프라인으로 시작한 창의 online 리스너
        this._retryCloudSyncHandler = null;  // L2: online 복귀 재시도 리스너 참조
        this._hashChangeHandler = null;   // destroy()에서 해제하기 위한 핸들러 참조

        // PaginationManager 인스턴스
        this.pagination = null;

        // DOM 참조 (서브클래스에서 설정)
        this.form = null;
        this.tableBody = null;
        this.emptyState = null;
        this.recordCountEl = null;

        // 자동 저장 관련
        this.autoSaveTimer = null;
        this.lastSavedDataHash = null;

        // FileAPI 인스턴스
        if (window.createFileAPI) {
            this.FileAPI = window.createFileAPI(this.moduleKey);
        }
    }

    // ========================================
    // 초기화
    // ========================================

    /**
     * 매니저 초기화
     */
    async init() {
        try {
            this.log('초기화 시작');

            // FileAPI 초기화
            if (this.FileAPI) {
                await this.FileAPI.init(this.getCurrentYear());
            }

            // Firebase + AutoSave 병렬 초기화
            await Promise.all([
                this.initFirebase(),
                this.initAutoSave()
            ]);

            // UI 초기화 (DOM 요소 캐싱)
            this.initUI();

            // 항상 올해를 연다 — 데이터가 있는 연도를 고르면 새해 접수가 작년 대장에 들어간다 (SLS-1-328)
            this.selectedYear = String(this.getCurrentYear());
            this.syncYearSelects(this.selectedYear);
            this.log('선택된 연도:', this.selectedYear);

            // 선택된 연도의 데이터 로드
            await this.loadYearData(this.selectedYear);
            this._listenForFirstOnline();

            // 이벤트 리스너 설정
            this.setupEventListeners();

            // 타입별 추가 이벤트 (서브클래스 hook)
            this.setupTypeSpecificEvents();

            // hash 기반 뷰 전환
            this.handleHashChange();
            this._hashChangeHandler = () => this.handleHashChange();
            window.addEventListener('hashchange', this._hashChangeHandler);

            this.log('초기화 완료');
        } catch (error) {
            (window.logger?.error || console.error)('매니저 초기화 실패:', error);
        }
    }

    /**
     * Firebase 초기화
     */
    async initFirebase() {
        this._cloudConfigured = await hasCloudConfig().catch(() => true);
        if (window.firebaseConfig?.initialize && !window.firebaseInitialized) {
            try {
                window.firebaseInitialized = await window.firebaseConfig.initialize();
                this.log('Firebase 초기화 결과:', window.firebaseInitialized);
            } catch (err) {
                (window.logger?.error || console.error)('Firebase 초기화 에러:', err);
            }
        }

        if (window.firebaseInitialized && window.firestoreDb?.init && !window.firestoreInitialized) {
            try {
                window.firestoreInitialized = await window.firestoreDb.init();
                this.log('Firestore 초기화 결과:', window.firestoreInitialized);
            } catch (err) {
                (window.logger?.error || console.error)('Firestore 초기화 에러:', err);
            }
        }
    }

    /** 오프라인으로 시작한 창 — 연결되면 Firebase 를 초기화하고 클라우드와 합친다 (SLS-1-339) */
    _listenForFirstOnline() {
        if (!this._usesCloud() || window.firebaseConfig?.isEnabled()) return;
        this._onlineStartHandler = async () => {
            this._onlineStartHandler = null;
            await this.initFirebase();
            if (!window.firebaseConfig?.isEnabled()) { this._listenForFirstOnline(); return; }
            // 로드가 접수번호 칸을 다음 번호로 채운다 — 고치는 중이거나 직접 적은 번호는 돌려놓는다
            const input = document.getElementById('receptionNumber');
            const typed = input && (this.editingId || this._isEditing?.() || input.value !== this.generateNextReceptionNumber?.()) ? input.value : null;
            await this.loadYearData(this.selectedYear);
            if (typed !== null) input.value = typed;
        };
        window.addEventListener('online', this._onlineStartHandler, { once: true });
    }

    // ========================================
    // 연도 관리
    // ========================================

    /**
     * 현재 연도 반환
     */
    getCurrentYear() {
        return new Date().getFullYear();
    }

    /**
     * 연도별 스토리지 키 생성
     * @param {string} year - 연도
     */
    getStorageKey(year) {
        return `${this.storageKey}_${year}`;
    }

    /**
     * 연도 없는 옛 키를 올해 대장으로 옮긴다.
     * 연도별 키가 하나라도 있으면 이미 옮긴 것이다 — 옛 키는 남아 있어 새해마다 다시 복사될 수 있다.
     */
    migrateYearlessData() {
        const oldData = this.safeParseArray(this.storageKey);
        if (oldData.length === 0) return;
        for (let year = this.getCurrentYear(); year >= 2020; year--) {
            if (localStorage.getItem(this.getStorageKey(year))) return;
        }
        localStorage.setItem(this.getStorageKey(this.selectedYear), JSON.stringify(oldData));
        this.log('기존 데이터를 년도별 저장소로 마이그레이션:', oldData.length, '건');
    }

    /**
     * 연도 선택 드롭다운 동기화
     * @param {string} newYear - 새로운 연도
     */
    syncYearSelects(newYear) {
        const yearSelect = document.getElementById('yearSelect');
        const listYearSelect = document.getElementById('listYearSelect');

        if (yearSelect) yearSelect.value = newYear;
        if (listYearSelect) listYearSelect.value = newYear;

        this.selectedYear = newYear;
        this.onYearChange(newYear);
    }

    // ========================================
    // 데이터 관리
    // ========================================

    /**
     * localStorage에서 JSON 배열을 안전하게 읽기 (M5: 3벌 중복 제거)
     * @param {string} key - localStorage 키
     * @returns {Array}
     */
    safeParseArray(key) {
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    // ========================================
    // 저장소 쓰기 — 다른 창과 합치기 (SLS-1-325)
    // ========================================
    // 같은 PC의 다른 창(다른 접수 창·설정·퇴비 분석 창)도 같은 키에 쓴다. 메모리 목록을 통째로 쓰면
    // 그 창이 그새 저장한 접수를 지우고, 지운 접수를 되살린다. 그래서 쓰기 직전에 다시 읽어
    // 「이 창이 마지막으로 읽거나 쓴 값」(_lastLogsKey/_lastLogsRaw)을 기준으로 3방향으로 합친다.
    // ⚠️ 기준은 다시 읽은 값이 아니라 **이 창이 실제로 읽거나 쓴 그 문자열**이어야 한다 — 쓰고 나서
    //    다시 읽으면 그 사이 다른 창이 쓴 것을 「알던 것」으로 삼아 다음 저장에서 지운다.
    // 다른 PC는 저장소가 따로라 여기서 막지 못한다(클라우드 병합 몫).

    static _isQuotaError(e) {
        return e?.name === 'QuotaExceededError' || e?.code === 22;
    }

    static _logKey(log) {
        return (log && log.id !== undefined && log.id !== null && log.id !== '')
            ? `id:${String(log.id)}` : `json:${JSON.stringify(log)}`;
    }

    /**
     * 목록 → 레코드 키 배열. 같은 키가 또 나오면 `#2`, `#3`을 붙인다 — 같은 id 두 건(가져오기 중복)이 한 건으로 뭉개지지 않게.
     * ⚠️ 순번은 자리 기준이다. 같은 id 두 건의 순서를 바꾸거나 앞의 것을 지우면 짝이 어긋나 충돌로 잡힌다 — 사용자 조작은 거부되지만 배경 저장은 그대로 쓴다.
     */
    static _logKeys(arr) {
        const seen = new Map();
        return arr.map(l => {
            const k = BaseSampleManager._logKey(l);
            const n = (seen.get(k) || 0) + 1;
            seen.set(k, n);
            return n === 1 ? k : `${k}#${n}`;
        });
    }

    static _canonical(v) { return canonical(v); }

    /** 병합이 「고쳤다」로 보지 않는 칸 — 클라우드 동기화가 업무 값 없이 바꾸는 것 */
    static get SYNC_META_KEYS() { return ['syncedAt', 'updatedAt', 'cloudAt']; }

    /**
     * 업무 값만의 비교 문자열 — id(키가 이미 대조했다)와 동기화 메타데이터를 뺀다.
     * cropIndex·cropSplitCount 의 null 은 없는 것과 같다 — 업로드 사본이 빈 값을 채운 것이다(soil `_forCloud`)
     */
    static _body(l) {
        if (!l || typeof l !== 'object') return BaseSampleManager._canonical(l);
        const meta = BaseSampleManager.SYNC_META_KEYS;
        const o = {};
        for (const k of Object.keys(l)) if (k !== 'id' && !meta.includes(k)) o[k] = l[k];
        for (const k of ['cropIndex', 'cropSplitCount']) if (o[k] === null) delete o[k];
        return BaseSampleManager._canonical(o);
    }

    static _hasId(l) { return !!l && l.id !== undefined && l.id !== null && l.id !== ''; }

    /** 남기기로 한 레코드(target)에 상대 쪽이 바꾼 동기화 메타데이터를 옮겨 준다 (제자리) */
    static _adoptFrom(target, base, other) {
        if (!target || !other || target === other) return;
        const c = BaseSampleManager._canonical;
        for (const k of BaseSampleManager.SYNC_META_KEYS) {
            if (c(target[k]) !== c(base?.[k]) || c(other[k]) === c(base?.[k])) continue;
            if (other[k] === undefined) delete target[k]; else target[k] = other[k];
        }
    }

    /**
     * 3방향 병합. 레코드 단위로, 한쪽만 바꿨으면 바꾼 쪽, 양쪽이 다르게 바꿨으면 **다른 창(theirs)** 을 남긴다.
     * 지운 쪽과 고친 쪽이 엇갈리면 고친 쪽을 남긴다 — 어느 쪽이든 되살림·덮어쓰기 대신 충돌로 알린다.
     * 「고쳤다」는 업무 값(_body)으로 본다 — 키 순서·syncedAt·updatedAt만 다르면 같은 레코드다.
     * @returns {{logs: Array, conflicts: string[]}} conflicts = 이 창의 변경을 버린 레코드 키
     */
    static mergeStoredLogs(base, mine, theirs) {
        const BSM = BaseSampleManager;
        const entries = (arr, keys) => new Map(arr.map((l, i) => [keys[i], { rec: l, body: BSM._body(l) }]));
        const B = entries(base, BSM._logKeys(base));
        const T = entries(theirs, BSM._logKeys(theirs));
        const mineKeyList = BSM._logKeys(mine);
        const mineKeys = new Set();
        const logs = [];
        const conflicts = [];

        for (const [i, m] of mine.entries()) {
            const k = mineKeyList[i];
            mineKeys.add(k);
            const b = B.get(k);
            if (!b) { logs.push(m); continue; }                     // 이 창이 새로 넣었다
            const ms = BSM._body(m);
            const t = T.get(k);
            if (!t) {                                               // 다른 창이 지웠다 — 되살리지 않는다
                if (ms !== b.body) conflicts.push(k);
                continue;
            }
            if (t.body === b.body || t.body === ms) {
                BSM._adoptFrom(m, b.rec, t.rec);
                logs.push(m);
                continue;
            }
            if (ms !== b.body) conflicts.push(k);
            else BSM._adoptFrom(t.rec, b.rec, m);
            logs.push(t.rec);
        }
        for (const [k, b] of B) {
            if (mineKeys.has(k)) continue;                          // 이 창이 지웠다
            const t = T.get(k);
            if (t && t.body !== b.body) {                           // 그새 다른 창이 고쳤다 — 지우지 않는다
                conflicts.push(k);
                logs.push(t.rec);
            }
        }
        for (const [k, t] of T) {
            if (!B.has(k) && !mineKeys.has(k)) logs.push(t.rec);    // 다른 창이 새로 넣었다
        }
        return { logs, conflicts };
    }

    /** @param {Set<string>|null} [memoryIds] raw에는 없고 이 창의 메모리에만 있는 id (_giveMemoryIds) */
    _rememberStoredLogs(key, raw, memoryIds = null) {
        this._lastLogsKey = key;
        this._lastLogsRaw = raw;
        this._memoryOnlyIds = memoryIds && memoryIds.size > 0 ? memoryIds : null;
    }

    /** 저장소 문자열 → 배열. 비었으면 [], 깨졌거나 배열이 아니면 null */
    _parseStoredLogs(raw) {
        if (raw === null || raw === undefined || raw === '') return [];
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch {
            return null;
        }
        return Array.isArray(parsed) ? parsed : null;
    }

    /** 로드가 메모리에 거는 것과 같은 마이그레이션 — 안 걸면 마이그레이션만으로 「이 창이 고쳤다」가 된다 */
    _normalizeStoredLogs(logs) {
        let out = this.migrateCompletedField(logs);
        for (const migrate of this.getAdditionalMigrations()) {
            const r = migrate(out);
            if (r) out = r;
        }
        return out;
    }

    /**
     * ID 없는 옛 접수에 무작위 id를 붙인다 (제자리, 메모리에서만).
     * ⚠️ 읽는 자리에서 이 id를 저장소에 쓰지 않는다 — 읽기만 한 창이 다른 창의 저장을 덮게 된다.
     *    id는 이 창의 다음 저장과 함께 들어가고, 그 전에 저장소가 바뀌면 저장을 거부한다(_writeStoredLogs 'legacy').
     * 내용 해시를 쓰지 않는다: 같은 백업을 복원한 다른 PC 사본이 같은 id를 받아 클라우드 한 문서에 겹쳐 쓴다.
     * @returns {Set<string>} 붙인 id
     */
    _giveMemoryIds(arr) {
        const given = new Set();
        for (const l of arr) {
            if (!l || typeof l !== 'object' || BaseSampleManager._hasId(l)) continue;
            l.id = this.generateId();
            given.add(String(l.id));
        }
        return given;
    }

    /**
     * 저장소를 직접 읽는 다른 창(흙토람·퇴비 검정결과)에 넘기기 전에 메모리에만 있는 id를 먼저 쓴다 (SLS-1-326).
     * 안 쓰면 그 창은 넘긴 id를 못 찾고, ID 없는 접수끼리 결과 키가 같아진다. false = 못 썼다(안내·다시 읽기는 commitLogChange가)
     */
    _persistMemoryIds() {
        return !this._memoryOnlyIds || this.commitLogChange(this.beginLogChange());
    }

    /** 로컬에 써지기 전의 id(_giveMemoryIds)를 단 기록을 뺀다 — 클라우드에 먼저 올리면 다음에 읽는 창이 같은 접수에 다른 id를 붙여 두 건이 된다 */
    _withoutMemoryOnlyIds(logs) {
        const ids = this._memoryOnlyIds;
        return ids ? logs.filter(l => !ids.has(String(l?.id))) : logs;
    }

    /** 연도 키를 읽어 배열로 돌려주고 기준으로 기억한다. 저장소에는 쓰지 않는다 */
    _readStoredLogs(key) {
        const raw = localStorage.getItem(key);
        const logs = this._parseStoredLogs(raw) || [];
        this._rememberStoredLogs(key, raw, this._giveMemoryIds(logs));
        return logs;
    }

    /** 저장소가 기준과 달라졌으면 그 값(배열), 아니면(또는 기준을 모르거나 저장소 값이 깨졌으면) null */
    _storedIfChanged(key) {
        if (this._lastLogsKey !== key) return null;
        const raw = localStorage.getItem(key);
        if (raw === this._lastLogsRaw) return null;
        return this._parseStoredLogs(raw);   // 깨진 값은 예전처럼 덮어써 고친다
    }

    /**
     * 메모리 목록을 연도 키에 쓴다 — 쓰기 직전 다른 창의 변경을 합친다.
     * @param {{guardKeys?: Set<string>|null, replace?: boolean}} [opts] guardKeys = 이번 조작이 바꾼 레코드. 그중 하나라도 충돌하면 쓰지 않는다.
     *        replace = 메모리 목록으로 통째 바꾼다(JSON 「대체」) — 그새 다른 창이 바꿨으면 합치지도 쓰지도 않는다
     * @returns {{ok: boolean, reason?: 'quota'|'conflict'|'error'|'stale'|'changed'|'legacy', conflicts: string[]}}
     *          guardKeys 없이 부르면 용량 초과 외의 예외는 예전처럼 던진다
     */
    _writeStoredLogs({ guardKeys = null, replace = false } = {}) {
        const key = this.getStorageKey(this.selectedYear);
        // 다른 연도를 읽어 둔 채면 메모리는 그 연도의 목록이다(연도 전환의 클라우드 로드 대기 중 등) — 새 연도 키에 쓰지 않는다
        if (this._lastLogsKey != null && this._lastLogsKey !== key) return { ok: false, reason: 'stale', conflicts: [] };
        // 대체는 합치면 다른 창의 새 접수가 조용히 남는다 — 사용자가 최신 목록을 본 뒤 다시 고르게 한다
        if (replace && this._lastLogsKey === key && localStorage.getItem(key) !== this._lastLogsRaw) {
            return { ok: false, reason: 'changed', conflicts: [] };
        }
        let conflicts = [];
        let next = this.sampleLogs;
        const theirs = this._storedIfChanged(key);
        if (theirs) {
            // 이 창이 읽은 값에 ID 없는 접수가 있었으면 저쪽 기록과 짝을 지을 수 없다 — 합치면 같은 접수가 두 건이 된다.
            // 쓰지 않고 다시 읽는다(사용자 조작은 commitLogChange가, 배경 쓰기는 여기서). 한 번 저장하면 id가 들어가므로 대장마다 한 번뿐이다.
            if (this._memoryOnlyIds) {
                if (!guardKeys) this._rereadAfterLegacyRefusal();
                return { ok: false, reason: 'legacy', conflicts: [] };
            }
            const base = this._parseStoredLogs(this._lastLogsRaw) || [];
            const merged = BaseSampleManager.mergeStoredLogs(
                this._normalizeStoredLogs(base), this.sampleLogs, this._normalizeStoredLogs(theirs));
            conflicts = merged.conflicts;
            if (guardKeys && conflicts.some(k => guardKeys.has(k))) return { ok: false, reason: 'conflict', conflicts };
            next = merged.logs;
        }
        if (guardKeys && this._usesCloud()) {
            // 「클라우드와 같다」 표시를 지운다 — 보류함에 못 써도 다음 로드가 다시 올린다
            const keys = BaseSampleManager._logKeys(next);
            next.forEach((l, i) => { if (guardKeys.has(keys[i])) delete l.syncedAt; });
        }
        // 쓴 문자열(다음 기준)에 ID 없는 접수를 남기지 않는다 — 다른 창이 직접 쓴 ID 없는 기록(설정 창 복원 등)도 여기서 id를 받는다
        this._giveMemoryIds(next);
        const raw = JSON.stringify(next);
        try {
            localStorage.setItem(key, raw);
        } catch (e) {
            const quota = BaseSampleManager._isQuotaError(e);
            if (!quota && !guardKeys) throw e;
            (window.logger?.warn || console.warn)('localStorage 저장 실패:', e);
            return { ok: false, reason: quota ? 'quota' : 'error', conflicts };
        }
        // 써진 뒤에만 합친 목록을 메모리에 들인다 — 실패했는데 들이면 저쪽 기록에 방금 준 id가 이 창에만 남아, 다음 병합에서 같은 접수가 두 건이 된다
        this.sampleLogs = next;
        this._rememberStoredLogs(key, raw);
        return { ok: true, conflicts };
    }

    /**
     * 다른 창이 쓴 것을 메모리에 들인다(쓰지 않는다). 기준을 모르면 저장소 값을 그대로 들인다.
     * @param {{requireBase?: boolean}} [opts] true = 기준을 모르면 아무것도 하지 않는다 — 메모리에만 있는 것
     *        (용량 초과로 못 쓴 자동저장 복원본 등)을 저장소 값으로 지우지 않으려면 이쪽이다
     * @returns {boolean} 메모리가 바뀌었는지
     */
    absorbStoredLogs({ requireBase = false } = {}) {
        const key = this.getStorageKey(this.selectedYear);
        if (requireBase && this._lastLogsKey !== key) return false;
        const raw = localStorage.getItem(key);
        if (this._lastLogsKey === key && raw === this._lastLogsRaw) return false;
        const theirs = this._parseStoredLogs(raw);
        if (!theirs) {
            (window.logger?.warn || console.warn)('접수 데이터 재읽기 실패 — 기존 데이터 유지');
            return false;
        }
        const memoryIds = this._giveMemoryIds(theirs);
        const normalized = this._normalizeStoredLogs(theirs);
        // 읽은 값에 ID 없는 접수가 있었으면 짝을 지을 수 없다 — 합치지 않고 저장소 값으로 바꾼다(_writeStoredLogs 'legacy'와 같은 이유)
        if (this._lastLogsKey === key && !this._memoryOnlyIds) {
            const base = this._normalizeStoredLogs(this._parseStoredLogs(this._lastLogsRaw) || []);
            this.sampleLogs = BaseSampleManager.mergeStoredLogs(base, this.sampleLogs, normalized).logs;
        } else {
            this.sampleLogs = normalized;
        }
        this._rememberStoredLogs(key, raw, memoryIds);
        this.listViewStale = true;
        return true;
    }

    /** 배경 쓰기가 'legacy'로 거부됐을 때 — 저장소 값으로 다시 읽고 알린다 */
    _rereadAfterLegacyRefusal() {
        this.absorbStoredLogs();
        this.filterAndRenderLogs();
        this.updateRecordCount();
        this.showToast('다른 창에서 대장이 바뀌어 목록을 다시 읽었습니다.', 'info');
    }

    _notifyMergeConflicts(conflicts) {
        if (!conflicts?.length) return;
        this.showToast(
            `다른 창에서 같은 접수를 고치거나 지워 ${conflicts.length}건은 그 창의 내용을 남겼습니다. 목록을 확인해 주세요.`,
            'warning'
        );
    }

    // ========================================
    // 사용자 조작 저장 — 실패하면 되돌린다 (SLS-1-325)
    // ========================================
    // 접수·수정·삭제처럼 사용자가 결과를 믿는 조작은 이 창의 저장소에 써진 것을 확인한 뒤에야
    // 클라우드·자동저장·성공 안내로 넘어간다. 못 쓰면 조작 전으로 되돌린다 — 호출자는 성공 안내와
    // 입력 초기화를 하지 않는다. (SLS-1-198의 「로컬이 차도 클라우드로 계속」은 백그라운드 저장에만 남는다.)
    //   const change = this.beginLogChange();  ...this.sampleLogs를 바꾼다...
    //   if (!this.commitLogChange(change)) return;

    beginLogChange() {
        const list = this.sampleLogs.slice();
        return { list, raws: list.map(l => JSON.stringify(l)), keys: BaseSampleManager._logKeys(list) };
    }

    /** 이번 조작이 더하거나 지우거나 고친 레코드 키 */
    _changedKeys(change) {
        const before = new Map(change.keys.map((k, i) => [k, change.raws[i]]));
        const touched = new Set();
        const seen = new Set();
        const keys = BaseSampleManager._logKeys(this.sampleLogs);
        for (const [i, l] of this.sampleLogs.entries()) {
            const k = keys[i];
            seen.add(k);
            const raw = before.get(k);
            // 동기화 표시만 바뀐 것은 고친 것이 아니다 — 조작 도중 끝난 업로드가 표시를 붙인다
            if (raw === undefined || (raw !== JSON.stringify(l) && BaseSampleManager._body(JSON.parse(raw)) !== BaseSampleManager._body(l))) touched.add(k);
        }
        for (const k of before.keys()) if (!seen.has(k)) touched.add(k);
        return touched;
    }

    _restoreLogChange(change) {
        // 제자리에서 고친 객체만 사본으로 바꾼다 — 안 바뀐 객체는 참조를 그대로 둔다
        this.sampleLogs = change.list.map((l, i) => (JSON.stringify(l) === change.raws[i] ? l : JSON.parse(change.raws[i])));
    }

    /**
     * @param {Object} change beginLogChange()의 반환값
     * @param {Object} [opts]
     * @param {Object} [opts.saveOptions] saveLogs에 함께 넘길 옵션 (soil: fileIfLocalFails)
     * @param {boolean} [opts.inputKept] 안내문에 「입력은 그대로 두었습니다」를 붙인다
     * @param {string} [opts.quotaMessage] 저장 공간 부족 안내를 바꾼다
     * @param {boolean} [opts.silent] 안내하지 않는다
     * @param {boolean} [opts.replace] 목록을 통째 바꾼다(JSON 「대체」) — 그새 다른 창이 바꿨으면 쓰지 않는다
     * @returns {boolean} 저장소에 써졌는지. false면 메모리는 조작 전(+다른 창의 최신)으로 돌아가 있다
     */
    commitLogChange(change, opts = {}) {
        const usesCloud = this._usesCloud();
        if (usesCloud) this._giveMemoryIds(this.sampleLogs);
        const guardKeys = this._changedKeys(change);
        const cloudAt = usesCloud ? this._refreshCloudAt(change) : null;
        // 비관적으로 시작한다 — saveLogs는 async라 쓰기 전에 던지면 거부된 promise만 남고 실패가 기록되지 않는다
        this._lastWriteFailure = { ok: false, reason: 'error', conflicts: [] };
        this._lastCommitReason = null;
        Promise.resolve(this.saveLogs({ ...(opts.saveOptions || {}), guardKeys, replace: !!opts.replace }))
            .catch(e => (window.logger?.error || console.error)('저장 중 오류:', e));
        const failure = this._lastWriteFailure;
        if (!failure) {
            if (usesCloud) this._sendChange(change, guardKeys, cloudAt, !!opts.replace);
            return true;
        }
        this._lastCommitReason = failure.reason;
        this._restoreLogChange(change);
        try {
            this.absorbStoredLogs({ requireBase: true });
        } catch (e) {
            (window.logger?.warn || console.warn)('저장 실패 후 재읽기 실패 — 조작 전 목록 유지:', e);
        }
        this.listViewStale = true;
        this.filterAndRenderLogs();
        this.updateRecordCount();
        if (!opts.silent) this._notifyChangeRejected(failure.reason, opts);
        return false;
    }

    // ========================================
    // 클라우드 보류함 (SLS-1-339) — 규칙은 cloud-outbox.js
    // ========================================

    _usesCloud() {
        return this._cloudConfigured || window.firestoreDb?.isEnabled?.() === true;
    }

    /**
     * 폼이 들고 있던 옛 cloudAt 을 지금 값으로 바꾼다 — 그사이 업로드가 끝났으면 옛 값은 자기 업로드와 충돌한다.
     * @returns {Map<string, Object>} id → 조작 직전의 cloudAt
     */
    _refreshCloudAt(change) {
        const latest = this._storedIfChanged(this.getStorageKey(this.selectedYear)) || [];
        const map = new Map([...change.list, ...latest].map(l => [String(l?.id), l?.cloudAt]));
        for (const l of this.sampleLogs) {
            const at = map.get(String(l?.id));
            if (at && canonical(at) !== canonical(l.cloudAt)) l.cloudAt = at;
        }
        return map;
    }

    /** 이번 조작이 바꾼 접수를 보류함에 넣고 올린다. 「대체」로 빠진 접수는 클라우드에서 지우지 않는다 */
    _sendChange(change, guardKeys, cloudAt, replace) {
        const keys = BaseSampleManager._logKeys(this.sampleLogs);
        const live = new Map(this.sampleLogs.map(l => [String(l.id), l]));
        const ids = new Set([
            ...change.list.filter((_, i) => guardKeys.has(change.keys[i])),
            ...this.sampleLogs.filter((_, i) => guardKeys.has(keys[i]))
        ].filter(BaseSampleManager._hasId).map(l => String(l.id)));
        const gone = replace ? [] : [...ids].filter(id => !live.has(id));
        this._enqueueCloud(this.selectedYear, [...ids].map(id => live.get(id)).filter(Boolean),
            gone.map(id => ({ id, op: 'del', base: cloudAt.get(id) })));
        this._flushCloud();
    }

    /**
     * @param {Array<Object>} ups 올릴 레코드 — 로컬에 써진 것만 (올릴 때 저장소에서 다시 읽는다)
     * @param {Array<Object>} [dels] enqueue 의 삭제 항목
     */
    _enqueueCloud(year, ups, dels = []) {
        if (!this._usesCloud()) return;
        const ops = this._withoutMemoryOnlyIds(ups).filter(BaseSampleManager._hasId)
            .map(l => ({ id: String(l.id), op: 'up', base: l.cloudAt }));
        if (!enqueue(this.moduleKey, year, [...ops, ...dels])) this._handleCloudSyncFailure();
    }

    /** 보류함의 모든 연도를 올린다. Firebase 가 꺼져 있으면(오프라인 시작) 연결된 뒤의 로드가 올린다 */
    async _flushCloud() {
        if (!window.firestoreDb?.isEnabled?.() || !hasPending(this.moduleKey)) return;
        if (navigator.onLine === false) { this._handleCloudSyncFailure(); return; }
        const { years, failed, kept, restored } = await flushOutbox(this.moduleKey, this.storageKey, l => this._forCloud(l));
        years.forEach(y => this._firebaseCache.delete(y));
        const rerender = kept.length > 0 || restored.length > 0 || !!this._memoryOnlyIds;
        if (this.absorbStoredLogs({ requireBase: true })) {
            if (rerender) {
                this.filterAndRenderLogs();
                this.updateRecordCount();
            }
            this.triggerAutoSave();
        }
        if (failed) this._handleCloudSyncFailure();
        else this._clearCloudSyncFailure();
        const numbers = (list) => `${list.slice(0, 5).join(', ')}번${list.length > 5 ? ` 외 ${list.length - 5}건` : ''}`;
        if (kept.length > 0) {
            this.showToast(`다른 PC에서 먼저 고친 접수 ${numbers(kept)}은 그 내용을 남기고, 이 PC에서 고친 내용은 버렸습니다. 확인한 뒤 필요하면 다시 고쳐 주세요.`, 'warning');
        }
        if (restored.length > 0) {
            this.showToast(`다른 PC에서 고쳤을 수 있는 접수 ${numbers(restored)}은 지우지 않았습니다. 확인한 뒤 필요하면 다시 삭제해 주세요.`, 'warning');
        }
    }

    /** 업로드 사본 — 서브클래스가 빠진 필드를 채운다 */
    _forCloud(log) {
        return log;
    }

    // ========================================
    // 수정 폼 — 연 뒤 바뀐 값을 옛 값으로 덮지 않는다 (SLS-1-325)
    // ========================================
    // 폼은 연 때의 값을 들고 있다. 그 뒤 다른 창의 변경을 이 창이 들였으면(포커스 갱신·다른 저장의 병합)
    // 저장 직전 병합도 「이 창이 고쳤다」로만 본다 — 그래서 연 때의 사본과 견준다.

    _rememberEditSnapshot(records) {
        this._editSnapshot = new Map(records.filter(Boolean).map(r => [String(r.id), JSON.parse(JSON.stringify(r))]));
    }

    /**
     * 폼을 연 뒤 바뀐 칸을 이 저장(next)이 되돌리거나, 그새 지워진 레코드를 되살리는지.
     * 이 창의 다른 작업(완료 토글 등)이 바꾼 칸도 next가 지금 값을 그대로 이으면 충돌이 아니다.
     * @param {Array} next 이 저장이 남길 레코드 (id로 짝짓는다)
     * @param {(log: Object) => boolean} [replacedScope] 이 저장이 통째로 갈아 끼우는 범위 — 연 뒤 그 안에 생긴 레코드도 충돌
     */
    _editWouldOverwrite(next, replacedScope = null) {
        const snap = this._editSnapshot;
        if (!snap || snap.size === 0) return false;
        const c = BaseSampleManager._canonical;
        const skip = new Set([...BaseSampleManager.SYNC_META_KEYS, 'addressVerified']);
        const nextById = new Map(next.map(l => [String(l.id), l]));
        for (const [id, before] of snap) {
            const cur = this.sampleLogs.find(l => String(l.id) === id);
            if (!cur) return true;   // 연 뒤 지워졌다 — 저장하면 되살린다
            const n = nextById.get(id) || {};
            for (const k of new Set([...Object.keys(before), ...Object.keys(cur), ...Object.keys(n)])) {
                if (!skip.has(k) && c(cur[k]) !== c(before[k]) && c(n[k]) !== c(cur[k])) return true;
            }
        }
        return !!replacedScope && this.sampleLogs.some(l => replacedScope(l) && !snap.has(String(l.id)));
    }

    _notifyEditOverwrite() {
        this.showToast(
            '수정 폼을 연 뒤 다른 창에서(또는 이 창의 다른 작업으로) 이 접수가 바뀌거나 지워져, 덮어쓰지 않도록 저장하지 않았습니다. ' +
            '입력은 그대로 두었으니 목록에서 다시 열어 확인해 주세요.',
            'error'
        );
    }

    _notifyChangeRejected(reason, { inputKept = false, quotaMessage = '' } = {}) {
        const kept = inputKept ? ' 입력은 그대로 두었습니다.' : '';
        if (reason === 'changed') {
            this.showToast('다른 창에서 그새 접수가 바뀌어 기존 데이터를 대체하지 않았습니다. 목록을 최신으로 바꿨으니 확인한 뒤 다시 불러와 주세요.', 'error');
            return;
        }
        if (reason === 'stale') {
            this.showToast(`연도 목록을 불러오는 중이라 저장하지 않았습니다.${kept} 목록이 바뀐 뒤 다시 시도해 주세요.`, 'error');
            return;
        }
        if (reason === 'legacy') {
            this.showToast(
                `옛 형식 접수가 있는 대장이 다른 창에서 그새 바뀌어, 같은 접수가 두 건이 되지 않도록 저장하지 않았습니다.${kept} ` +
                '목록을 다시 읽었으니 확인한 뒤 다시 시도해 주세요.',
                'error'
            );
            return;
        }
        if (reason === 'conflict') {
            this.showToast(
                `다른 창에서 같은 접수를 먼저 고치거나 지워 저장하지 않았습니다.${kept} 목록을 최신으로 바꿨으니 확인한 뒤 다시 시도해 주세요.`,
                'error'
            );
            return;
        }
        this.showToast(quotaMessage || (
            `저장 공간이 부족하거나 브라우저 저장소에 쓸 수 없어 저장하지 못했습니다.${kept} ` +
            '이 화면의 JSON 저장으로 백업하고, 설정에서 오래된 연도 데이터를 정리한 뒤 다시 시도해 주세요.'
        ), 'error');
    }

    /**
     * 데이터 저장
     * @param {{guardKeys?: Set<string>}} [opts] commitLogChange 전용 — 주면 로컬 쓰기 실패 시 클라우드·자동저장 없이 멈춘다
     */
    async saveLogs({ guardKeys = null, replace = false } = {}) {
        this.listViewStale = true;  // PER-5: 데이터 변경 시 목록 리렌더 필요
        this._firebaseCache.delete(this.selectedYear);  // PER-9: 캐시 무효화
        // 저장 전 hook (서브클래스에서 데이터 가공)
        const processed = this.onBeforeSave(this.sampleLogs);
        if (processed) this.sampleLogs = processed;

        // ID 생성 (없는 경우)
        this.sampleLogs = this.sampleLogs.map(item => ({
            ...item,
            id: item.id || this.generateId()
        }));

        // 로컬 저장 먼저 (UI 블로킹 방지)
        // SLS-1-198: quota 초과 시 return하지 않는다 — 끊으면 자동저장 파일·카운트·onAfterSave 훅이 함께 죽는다.
        // 클라우드는 여기서 올리지 않는다: commitLogChange가 바뀐 접수만 보류함으로 보낸다 (SLS-1-339).
        // 사용자 조작(guardKeys)은 예외 — commitLogChange가 되돌린다 (SLS-1-325).
        this._localSaveFailed = false;
        const written = this._writeStoredLogs({ guardKeys, replace });
        if (written.ok) {
            this._lastWriteFailure = null;
            this.log('💾 로컬 저장 완료:', this.sampleLogs.length, '건');
            this._warnIfStorageNearFull();
            this._notifyMergeConflicts(written.conflicts);
        } else {
            this._localSaveFailed = true;
            if (guardKeys) this._lastWriteFailure = written;
            // stale: 파일에도 다른 연도 목록을 쓰지 않는다. legacy: 쓰려던 목록은 버려졌다(다시 읽었다)
            if (guardKeys || written.reason === 'stale' || written.reason === 'legacy') return;
            this._notifyQuotaExceeded();
        }

        // 자동 저장 트리거
        this.triggerAutoSave();

        // 레코드 수 업데이트
        this.updateRecordCount();

        // 저장 후 hook
        this.onAfterSave(this.sampleLogs);
    }

    /**
     * 샘플 삭제 — 클라우드 삭제는 commitLogChange가 보류함으로 보낸다
     * @param {string} id - 삭제할 샘플 ID
     */
    async deleteSample(id) {
        this.listViewStale = true;  // PER-5
        this._firebaseCache.delete(this.selectedYear);  // PER-9: 캐시 무효화

        // 로컬 삭제 먼저 (UI 블로킹 방지). 로컬에 못 쓰면 지우지 않는다 — 클라우드만 지우면 다음 병합이 어긋난다
        const change = this.beginLogChange();
        this.sampleLogs = this.sampleLogs.filter(l => String(l.id) !== String(id));
        if (!this.commitLogChange(change)) return false;
        this.filterAndRenderLogs();
        this.showToast('삭제되었습니다.', 'success');

        return true;
    }

    /**
     * SLS-1-198: 이 인스턴스에서 실제로 동작 가능한 백업 경로 판정.
     * window.isElectron만으로는 부족하다 — 자동저장이 비활성이거나 폴더/파일 핸들이
     * 없으면 Electron이어도 파일에 아무것도 쓰이지 않아 "파일에 보관됩니다"가 거짓이 된다.
     * 웹도 File System Access(autoSaveFileHandle)로 파일 자동저장이 가능하다.
     * 서브클래스가 autoSaveFileHandle을 선언하지 않아도 !!undefined === false로
     * 보수적(백업 없음) 판정이라 거짓 안심이 나가지 않는다.
     */
    _getBackupAvailability() {
        // 코드리뷰 MAJOR-2: 웹 분기는 "핸들 보유"가 아니라 "저장 시 실제로 파일에 쓰는가"로
        // 판정한다. base의 triggerAutoSave는 Electron 전용이라, base를 그대로 쓰는 서브클래스
        // (퇴비)는 웹에서 파일 자동저장 경로가 없다 — 핸들만 보고 "파일에 기록됩니다"라고 하면
        // 거짓 안심이다. 웹 저장-시-기록을 자체 구현한 서브클래스(soil)만 생성자에서
        // _webAutoSaveOnSave = true를 선언한다. 미선언은 undefined → false (보수적 판정).
        const fileBackupAvailable =
            localStorage.getItem(`${this.moduleKey}AutoSaveEnabled`) === 'true' &&
            (window.isElectron
                ? !!this.FileAPI?.autoSavePath && !this._autoSaveBlocked
                : (this._webAutoSaveOnSave === true && !!this.autoSaveFileHandle));
        return { fileBackupAvailable };
    }

    /**
     * SLS-1-198: quota 초과 시 실제 상황에 맞는 안내.
     * 클라우드는 백업으로 세지 않는다 — 로컬에 써진 접수만 올라간다 (SLS-1-339).
     */
    _notifyQuotaExceeded() {
        if (this._getBackupAvailability().fileBackupAvailable) {
            // 파일 자동저장은 3초 지연 기록이므로 미래형으로 쓴다
            this.showToast(
                `브라우저 저장 공간이 가득 찼습니다. 데이터는 자동저장 파일에 기록됩니다. 설정에서 오래된 연도의 데이터를 정리해 주세요.`,
                'warning'
            );
        } else {
            this.showToast(
                '저장 공간이 부족하여 데이터가 저장되지 않습니다. 즉시 JSON 저장으로 백업한 뒤 오래된 연도의 데이터를 정리해 주세요.',
                'error'
            );
        }
    }

    /**
     * SLS-1-198: 임계 도달 전 사전 경고 (세션당 1회).
     * 기존 헬퍼(SampleUtils.getLocalStorageUsage — safeSetJSON도 사용 중)를 재사용한다.
     * 옵셔널 체이닝: 유닛 테스트 환경(utils.js 미로드)에서는 자연히 스킵되어
     * setup.js의 localStorage 목(for-in 열거 불가)과 충돌하지 않는다.
     */
    _warnIfStorageNearFull() {
        try {
            // 스로틀을 사용량 계산 앞에 둔다 — 경고가 발동한 뒤에는 전체 localStorage 순회를
            // 생략한다. 80% 미만 구간에서는 매 저장마다 순회가 그대로 일어나므로,
            // 이 재배치가 없애는 것은 "80%+에서 계속 저장하는" 최악 구간의 비용이다.
            // (대상 사용자가 정확히 "저장소가 큰 사람"이라 체감 비용이 가장 큰 곳)
            if (sessionStorage.getItem('storageQuotaWarned')) return;
            const usage = window.SampleUtils?.getLocalStorageUsage?.();
            // 코드리뷰 MINOR-2: NaN < 80은 false라 계산이 깨지면 경고가 새어 나온다("NaN%").
            // fail-open 대신 유한값일 때만 판정한다.
            if (!Number.isFinite(usage?.percent) || usage.percent < 80) return;
            sessionStorage.setItem('storageQuotaWarned', '1');
            this.showToast(
                `저장 공간의 ${usage.percent}%를 사용 중입니다. 설정에서 오래된 연도의 데이터를 정리해 주세요.`,
                'warning'
            );
        } catch (_) { /* 사전 경고는 실패해도 저장 흐름에 영향 없음 */ }
    }

    /**
     * L2: 클라우드 동기화 실패 처리 — 사용자 알림 + 온라인 복귀 시 1회 자동 재시도
     */
    _handleCloudSyncFailure() {
        if (this._cloudSyncFailed) return;
        this._cloudSyncFailed = true;
        this.showToast(
            '클라우드 동기화 실패 — 데이터는 이 컴퓨터에 저장되어 있습니다. 온라인 연결 시 자동 재시도합니다.',
            'error'
        );
        if (!this._retryCloudSyncHandler) {
            this._retryCloudSyncHandler = () => {
                this._retryCloudSyncHandler = null;
                this._cloudSyncFailed = false;
                this.log('🔁 온라인 복귀 — 클라우드 동기화 재시도');
                this._flushCloud();
            };
            window.addEventListener('online', this._retryCloudSyncHandler, { once: true });
        }
    }

    /**
     * L2: 동기화 성공 시 실패 상태 해제 — 플래그 리셋 + 대기 중 재시도 리스너 정리
     */
    _clearCloudSyncFailure() {
        this._cloudSyncFailed = false;
        if (this._retryCloudSyncHandler) {
            window.removeEventListener('online', this._retryCloudSyncHandler);
            this._retryCloudSyncHandler = null;
        }
    }

    /**
     * 년도별 데이터 로드
     * @param {string} year - 연도
     */
    async loadYearData(year) {
        this.listViewStale = true;  // PER-5
        this.log(`📅 ${year}년 데이터 로드 시작`);
        // 연도를 빠르게 바꾸면 앞 연도 읽기가 늦게 끝나 화면을 덮는다 — 그 자료를 고친 뒤 저장하면 다른 연도 키에 쓴다
        const token = this._yearLoadToken = (this._yearLoadToken || 0) + 1;
        const superseded = () => token !== this._yearLoadToken;
        this._cloudListYear = null;   // 서버 목록을 온전히 받은 연도 — 그때만 「서버에서 지워졌다」를 믿는다

        try {
            const yearStorageKey = this.getStorageKey(year);
            this.log(` loadYearData - storageKey:`, yearStorageKey);

            // Firebase가 활성화되어 있으면 Firebase에서 먼저 데이터 로드
            if (window.firebaseConfig?.isEnabled()) {
                try {
                    // PER-9: TTL 기반 Firebase 캐시 확인
                    const cacheEntry = this._firebaseCache.get(year);
                    const cacheValid = cacheEntry && (Date.now() - cacheEntry.timestamp < this._firebaseCacheTTL);
                    this.log(cacheValid ? ` Firebase 캐시 사용 (${year}년)` : ` Firebase에서 데이터 로드 시작`);
                    // SLS-1-121 (SAMPL-1-80 백포트): firebaseLogs와 함께 fromCache(읽기 신뢰도)도 확보
                    let firebaseLogs, fromCache;
                    const start = cacheValid ? cacheEntry.start : snapshotBeforeRead(this.moduleKey, yearStorageKey, year);
                    if (cacheValid) {
                        firebaseLogs = cacheEntry.data;
                        fromCache = cacheEntry.fromCache === true;  // 캐시된 응답의 원래 신뢰도 보존
                    } else {
                        const res = await this.loadFromFirebase(year);
                        if (superseded()) return;
                        firebaseLogs = res.data;
                        fromCache = res.fromCache === true;
                    }

                    if (firebaseLogs && firebaseLogs.length > 0) {
                        this.log(` Firebase 데이터:`, firebaseLogs.length, '건', `(fromCache=${fromCache})`);

                        // PER-9: TTL 포함 캐시 저장 (Firebase 원본 기준 — 다음 로드에서 재병합)
                        if (!cacheValid) {
                            // 메모리 누수 방지: 상한 초과 시 가장 오래된 항목 제거(LRU 근사)
                            if (this._firebaseCache.size >= this._firebaseCacheMax && !this._firebaseCache.has(year)) {
                                this._firebaseCache.delete(this._firebaseCache.keys().next().value);
                            }
                            this._firebaseCache.set(year, { data: JSON.parse(JSON.stringify(firebaseLogs)), fromCache, start, timestamp: Date.now() });
                        }

                        // 통째 교체 대신 로컬과 스마트 병합(동기화 경로 단일화):
                        //  - 오프라인에서 로컬에만 추가된(syncedAt 없는) 레코드 → 보존(유실 방지)
                        //  - 클라우드에서 삭제된(과거 동기화되어 syncedAt 있는) 레코드 → 로컬에서도 제거
                        //  - 양쪽 존재 시 updatedAt 최신 우선
                        // SLS-1-121: fromCache(불완전 가능) 읽기에서는 cross-device 삭제를 보류하고,
                        //            클라우드에 없는 localOnly 레코드는 재업로드 대상으로 분리
                        const localRaw = localStorage.getItem(yearStorageKey);
                        const localLogs = this._parseStoredLogs(localRaw) || [];
                        const memoryIds = this._giveMemoryIds(localLogs);
                        const { local, cloud, dirty } = applyOutbox(this.moduleKey, year, localLogs, firebaseLogs, start);
                        const merged = window.SyncUtils?.mergeCloudData
                            ? window.SyncUtils.mergeCloudData(local, cloud, { fromCache })
                            : { data: this.smartMerge(local, cloud, { allowDeletions: !fromCache }), localOnly: [] };
                        const mergedLogs = merged.data;
                        this.sampleLogs = mergedLogs;
                        if (!fromCache) this._cloudListYear = String(year);

                        this._cacheMergedLogs(yearStorageKey, localRaw, mergedLogs, memoryIds);
                        this.log(` Firebase+로컬 병합 결과 저장 (${mergedLogs.length}건, 로컬 ${localLogs.length}건, 로컬전용 ${merged.localOnly.length}건)`);

                        // 클라우드에 없는 접수와 못 올린 수정만 올린다. 올린 적 있는 접수가 캐시 읽기에서
                        // 안 보이는 것은 다른 PC 가 지운 것일 수 있다 — 올리지 않는다
                        this._enqueueCloud(year, [...dirty, ...merged.localOnly.filter(l => !l.syncedAt)]);
                    } else {
                        this.log(` Firebase에 데이터 없음, localStorage 확인`);
                        // Firebase에 데이터가 없으면 localStorage 확인
                        this.sampleLogs = this._readStoredLogs(yearStorageKey);
                    }
                } catch (error) {
                    if (superseded()) return;
                    (window.logger?.error || console.error)('Firebase 로드 실패:', error);
                    // Firebase 로드 실패 시 localStorage 폴백
                    this.sampleLogs = this._readStoredLogs(yearStorageKey);
                }
            } else {
                this.log(` Firebase 비활성화, localStorage에서 로드`);
                // Firebase가 비활성화되어 있으면 localStorage에서 로드
                this.sampleLogs = this._readStoredLogs(yearStorageKey);
            }

            this.log(` 최종 sampleLogs 설정:`, this.sampleLogs.length, '건');
            // 공통 마이그레이션 적용
            this.sampleLogs = this.migrateCompletedField(this.sampleLogs);

            // 추가 마이그레이션 (서브클래스 hook)
            const migrations = this.getAdditionalMigrations();
            for (const migrate of migrations) {
                const result = migrate(this.sampleLogs);
                if (result) this.sampleLogs = result;
            }

            // 후처리 hook (예: water의 smartMerge)
            const processed = this.onAfterLoad(this.sampleLogs, year);
            if (processed) this.sampleLogs = processed;

            // UI 업데이트 (기본 필터 적용)
            this.filterAndRenderLogs();
            this.updateRecordCount();

            this._flushCloud();

            // 다음 접수번호 설정 (서브클래스에서 구현된 경우)
            if (typeof this.generateNextReceptionNumber === 'function') {
                const nextNumber = this.generateNextReceptionNumber();
                const receptionNumberInput = document.getElementById('receptionNumber');
                if (receptionNumberInput && nextNumber) {
                    receptionNumberInput.value = nextNumber;
                }
            }

            // FileAPI 경로 업데이트
            if (this.FileAPI) {
                await this.FileAPI.updateAutoSavePath(year);
                if (superseded()) return;
                if (window.isElectron) await this._checkAutoSaveFile();
                if (superseded()) return;
            }

            // 자동 저장 트리거
            this.triggerAutoSave();

            this.log(`✅ ${year}년 데이터 로드 완료:`, this.sampleLogs.length, '건');
        } catch (error) {
            (window.logger?.error || console.error)('데이터 로드 실패:', error);
            this.showToast('데이터 로드 실패', 'error');
        }
    }

    /**
     * 클라우드 병합 결과를 localStorage에 저장 (Quota 보호). 기준값은 실제로 저장소에 남은 쪽이다 (SLS-1-325).
     * 메모리에서만 붙인 id(memoryIds)는 빼고 쓴다 — 옛 접수는 저장소에 ID 없는 그대로 남고, id는 이 창의 다음 저장이 쓴다.
     * ⚠️ 옛 접수가 있다고 캐시를 건너뛰지 않는다: 서버 삭제를 확인한 접수가 저장소에 남아,
     *    다음 오프라인 읽기(삭제 보류)에서 되살아나 다시 올라간다.
     */
    _cacheMergedLogs(key, localRaw, mergedLogs, memoryIds = null) {
        this._rememberStoredLogs(key, localRaw, memoryIds);
        try {
            const mergedRaw = JSON.stringify(memoryIds?.size
                ? mergedLogs.map(l => (memoryIds.has(String(l?.id)) ? { ...l, id: undefined } : l))
                : mergedLogs);
            localStorage.setItem(key, mergedRaw);
            this._rememberStoredLogs(key, mergedRaw, memoryIds);
        } catch (e) {
            if (!BaseSampleManager._isQuotaError(e)) throw e;
            (window.logger?.warn || console.warn)('데이터 캐싱 중 localStorage 용량 초과:', e);
        }
    }

    /**
     * Firebase에서 데이터 로드
     * @param {string} year - 연도
     */
    async loadFromFirebase(year) {
        try {
            this.log(` Firebase getAll 호출 - moduleKey: ${this.moduleKey}, year: ${year}`);
            this.log(` Firebase 상태:`, {
                isEnabled: window.firestoreDb?.isEnabled ? window.firestoreDb.isEnabled() : 'isEnabled 메서드 없음',
                getAll: typeof window.firestoreDb?.getAll,
                firestoreDb: !!window.firestoreDb
            });

            // SLS-1-121 (SAMPL-1-80 백포트): fromCache 메타 포함 조회 (있으면) —
            // 불완전 캐시 읽기 시 cross-device 삭제 보류 판단용
            let data, fromCache = false;
            if (typeof window.firestoreDb?.getAllWithMeta === 'function') {
                const res = await window.firestoreDb.getAllWithMeta(this.moduleKey, parseInt(year, 10));
                data = res.documents;
                fromCache = res.fromCache === true;
            } else {
                data = await window.firestoreDb.getAll(this.moduleKey, parseInt(year, 10));
            }
            this.log(` Firebase 응답:`, data ? `${data.length}건 (fromCache=${fromCache})` : 'null/undefined');
            this.log(` Firebase 데이터 샘플:`, data && data.length > 0 ? data[0] : 'No data');
            return { data: data || [], fromCache };
        } catch (error) {
            console.error(`[${this.moduleName}] Firebase 로드 오류 상세:`, error);
            (window.logger?.error || console.error)('Firebase 로드 실패:', error);
            return { data: [], fromCache: false };
        }
    }

    /**
     * 스마트 병합 - utils.js의 함수 사용
     */
    smartMerge(localData, firebaseData, options = {}) {
        if (window.SyncUtils?.smartMerge) {
            // SyncUtils.smartMerge는 { data, hasChanges, ... } 객체를 반환하므로
            // 배열 계약을 유지하기 위해 data를 언래핑한다 (객체를 그대로 쓰면 데이터 손상)
            // SLS-1-121: options(allowDeletions 등)를 그대로 전달해 캐시 읽기 시 삭제 보류 가능
            const result = window.SyncUtils.smartMerge(localData, firebaseData, options);
            return Array.isArray(result) ? result : (result?.data || []);
        }
        // 폴백: id 기준 union merge (로컬 우선 — Firebase만 반환하면 로컬 변경 유실)
        // ⚠️ 삭제 의미론 미지원: 이 폴백은 로컬+Firebase의 합집합만 만든다.
        //    SyncUtils.smartMerge와 달리 "클라우드에서 삭제된(syncedAt 있는) 레코드를
        //    로컬에서도 제거"하지 못한다. 또한 양쪽 존재 시 updatedAt 비교 없이 무조건
        //    로컬을 우선하므로 클라우드 최신본이 무시될 수 있다. SyncUtils 로드 실패라는
        //    예외 경로에서만 동작하는 안전망이며, 결과는 [...firebase, ...local] 순서에 의존한다.
        const map = new Map();
        const noId = [];
        [...(firebaseData || []), ...(localData || [])].forEach(item => {
            if (item?.id) map.set(String(item.id), item);
            else if (item) noId.push(item);
        });
        return [...Array.from(map.values()), ...noId];
    }

    // ========================================
    // 자동 저장
    // ========================================

    /**
     * 자동 저장 초기화
     */
    async initAutoSave() {
        if (!this.FileAPI || !window.isElectron) {
            return;
        }

        await window.SampleUtils?.initAutoSave?.({
            moduleKey: this.moduleKey,
            moduleName: this.moduleName,
            FileAPI: this.FileAPI,
            currentYear: this.selectedYear,
            log: (...args) => this.log(...args),
            showToast: window.showToast
        });
    }

    _isAutoSaveEnabled() {
        return localStorage.getItem(`${this.moduleKey}AutoSaveEnabled`) === 'true';
    }

    /**
     * 자동 저장 파일에 쓰기 전 판정. 모든 저장 경로가 autoSaveToFile 로 여기를 거친다 (SLS-1-335).
     * @returns {Promise<'write'|'skip'|'blocked'>} skip = 쓸 것이 없거나 연도를 여는 중, blocked = 파일의 접수를 지키려고 쓰지 않는다
     */
    async _checkAutoSaveFile() {
        let decision = 'blocked';
        try {
            decision = await this._decideAutoSave();
        } catch (error) {
            (window.logger?.error || console.error)('자동 저장 파일 확인 실패:', error);
        }
        this._autoSaveBlocked = decision === 'blocked';
        if (this._isAutoSaveEnabled()) window.SampleUtils?.updateAutoSaveStatus?.(decision === 'blocked' ? 'error' : 'active');
        return decision;
    }

    async _decideAutoSave() {
        const year = String(this.selectedYear);
        const key = this.getStorageKey(year);
        const forYear = () => !!this.FileAPI.autoSavePath?.endsWith(`-${year}.json`);
        if (this._lastLogsKey !== key) return 'skip';   // 메모리가 아직 다른 연도 목록이다
        if (!forYear()) await this.FileAPI.updateAutoSavePath(year);
        const path = this.FileAPI.autoSavePath;
        if (!path) return 'blocked';
        const enabled = this._isAutoSaveEnabled();
        // 키가 없거나 깨졌으면 빈 목록은 「전부 지웠다」가 아니다
        const emptyByLoss = () => this.sampleLogs.length === 0
            && !(localStorage.getItem(key) && this._parseStoredLogs(localStorage.getItem(key)));

        if (this._autoSaveCheckedPath !== path) {
            const saved = await this.FileAPI.loadAutoSave();
            const cloud = !!window.firebaseConfig?.isEnabled() || await hasCloudConfig();
            // 기다리는 사이 연도·폴더가 바뀌었으면 읽은 파일은 이 목록의 것이 아니다
            if (String(this.selectedYear) !== year || this._lastLogsKey !== key || this.FileAPI.autoSavePath !== path || !forYear()) return 'skip';
            if (saved === false) {
                return enabled ? this._blockAutoSave('unreadable', '자동 저장 파일을 읽지 못해 덮어쓰지 않았습니다. 파일을 확인하거나 자동 저장 폴더를 바꿔 주세요.') : 'skip';
            }
            const missing = this._missingFromMemory(saved || []);
            if (missing.length > 0) {
                if (cloud || !emptyByLoss()) {
                    if (!enabled) return 'skip';
                    const found = `${year}년 자동 저장 파일에 지금 목록에 없는 접수 ${missing.length}건이 있`;
                    // 클라우드 PC 에서 되살리면 다른 PC 에서 지운 접수가 다시 올라간다
                    if (cloud) {
                        return this._blockAutoSave('missing', `${found}어 덮어쓰지 않았습니다. 필요한 접수면 「JSON 불러오기」로 그 파일을 추가하고, 아니면 자동 저장 폴더를 바꿔 주세요.`);
                    }
                    if (this._autoSaveNotice === `missing|${path}` || !confirm(
                        `${found}습니다.\n목록에 합치시겠습니까?\n\n확인: 합친 뒤 자동 저장을 계속합니다. 필요 없는 접수는 목록에서 지우면 됩니다.\n취소: 파일을 그대로 두고 자동 저장을 멈춥니다.`)) {
                        return this._blockAutoSave('missing', `${found}어 자동 저장을 멈췄습니다. 자동 저장을 껐다 켜면 다시 합칠 수 있습니다.`);
                    }
                }
                if (!this._restoreFromAutoSave(missing)) return 'blocked';
            }
            // 파일이 없을 때는 확인한 것으로 치지 않는다 — 빠진 USB 를 다시 꽂으면 파일이 있다
            if (saved) this._autoSaveCheckedPath = path;
        }
        return emptyByLoss() ? 'skip' : 'write';
    }

    /** 파일·이유마다 한 번만 알린다. 막힌 동안에는 저장할 때마다 파일을 다시 확인한다 */
    _blockAutoSave(reason, message) {
        const notice = `${reason}|${this.FileAPI.autoSavePath}`;
        if (this._autoSaveNotice !== notice) window.showToast?.(`${message}\n${this.FileAPI.autoSavePath}`, 'error', 10000);
        this._autoSaveNotice = notice;
        return 'blocked';
    }

    /** 파일에만 있는 접수. ID 없던 옛 대장은 열 때마다 id 가 새로 붙으므로 내용으로도 견준다 */
    _missingFromMemory(saved) {
        const ids = new Set(this.sampleLogs.map(l => String(l?.id)));
        const bodies = new Set(this.sampleLogs.map(BaseSampleManager._body));
        const deletedInCloud = (l) => l.syncedAt && this._cloudListYear === String(this.selectedYear);
        return this._normalizeStoredLogs(saved.filter(l => l && typeof l === 'object'))
            .filter(l => !ids.has(String(l.id)) && !bodies.has(BaseSampleManager._body(l)) && !deletedInCloud(l));
    }

    /** @returns {boolean} 목록에 들였는지. 저장 공간이 모자라도 메모리·화면은 복원본을 쓴다 (SLS-1-198) */
    _restoreFromAutoSave(missing) {
        this.sampleLogs = [...this.sampleLogs, ...missing];
        const written = this._writeStoredLogs();
        if (!written.ok && written.reason !== 'quota') return false;
        this.listViewStale = true;
        this.filterAndRenderLogs();
        this.updateRecordCount();
        const numberInput = document.getElementById('receptionNumber');
        if (numberInput && !this.editingId && !this._isEditing?.()) numberInput.value = this.generateNextReceptionNumber();
        this.showToast(`자동 저장 파일에서 접수 ${missing.length}건을 되살렸습니다.`, 'success');
        return true;
    }

    /** @returns {Promise<boolean|null>} 파일에 썼는지. null = 쓸 것이 없다 */
    async autoSaveToFile() {
        if (!this._isAutoSaveEnabled()) return false;
        if (window.isElectron) {
            const decision = await this._checkAutoSaveFile();
            if (decision !== 'write') return decision === 'skip' ? null : false;
        }
        const path = this.FileAPI.autoSavePath;
        const saved = await window.SampleUtils.performAutoSave({
            FileAPI: this.FileAPI,
            moduleKey: this.moduleKey,
            data: this.sampleLogs,
            webFileHandle: this.autoSaveFileHandle,
            log: (...args) => this.log(...args)
        });
        // 방금 쓴 파일은 다시 확인하지 않는다 — 그 사이 지운 접수를 되살리게 된다
        if (saved && window.isElectron) this._autoSaveCheckedPath = path;
        return saved;
    }

    /** 토글·폴더 버튼 — 앞서 취소했어도 다시 묻는다 */
    async startAutoSave() {
        this._autoSaveNotice = null;
        this._autoSaveCheckedPath = null;   // 꺼 둔 사이 파일이 바뀌었을 수 있다
        return await this.autoSaveToFile();
    }

    /**
     * 자동 저장 트리거
     */
    triggerAutoSave() {
        if (!this.FileAPI || !window.isElectron) {
            return;
        }

        // 기존 타이머 클리어
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
        }

        // 3초 후 저장
        this.autoSaveTimer = setTimeout(() => {
            this.performAutoSave();
        }, 3000);
    }

    /**
     * 자동 저장 수행
     */
    async performAutoSave() {
        try {
            // 데이터가 변경된 경우만 저장. 경로를 넣지 않으면 두 연도의 같은 목록(빈 목록 등)을 구분하지 못한다
            const hash = `${this.FileAPI.autoSavePath}|${this.hashData(this.sampleLogs)}`;
            if (hash !== this.lastSavedDataHash && await this.autoSaveToFile()) this.lastSavedDataHash = hash;
        } catch (error) {
            this.log('자동 저장 실패:', error);
            window.SampleUtils?.updateAutoSaveStatus?.('error');
        }
    }

    /**
     * 데이터 해시 생성
     */
    hashData(data) {
        const str = JSON.stringify(data);
        let hash = 5381;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) + hash) + str.charCodeAt(i);
            hash = hash & hash; // Convert to 32bit integer
        }
        return hash.toString();
    }

    // ========================================
    // UI 관리
    // ========================================

    /**
     * UI 초기화
     */
    initUI() {
        // DOM 요소 캐싱
        this.cacheElements();

        // 뷰 초기화
        this.initViews();

        // 페이지네이션 초기화
        this.initPagination();

        // 이벤트 위임 설정
        this.setupTableEventDelegation();
    }

    /**
     * 테이블 이벤트 위임 설정 (메모리 효율적인 이벤트 처리)
     */
    setupTableEventDelegation() {
        if (!this.tableBody || !window.EventDelegator) return;

        this.tableDelegator = new window.EventDelegator(this.tableBody);

        // 수정 버튼
        this.tableDelegator.on('click', '.btn-edit', (e, target) => {
            const id = target.dataset.id;
            if (id) this.editSample(id);
        });

        // 삭제 버튼
        this.tableDelegator.on('click', '.btn-delete', (e, target) => {
            const id = target.dataset.id;
            if (id && confirm('이 항목을 삭제하시겠습니까?')) {
                this.deleteSample(id);
            }
        });

        // 완료 토글 버튼
        this.tableDelegator.on('click', '.btn-complete', (e, target) => {
            const id = target.dataset.id;
            if (id && typeof this.toggleComplete === 'function') {
                this.toggleComplete(id);
            }
        });

        // 판정 토글 버튼
        this.tableDelegator.on('click', '.btn-result', (e, target) => {
            const id = target.dataset.id;
            if (id && typeof this.toggleResult === 'function') {
                this.toggleResult(id);
            }
        });

        // 접수번호 클릭 (편집)
        this.tableDelegator.on('click', '.btn-link.edit-btn', (e, target) => {
            e.preventDefault();
            const row = target.closest('tr');
            const editBtn = row?.querySelector('.btn-edit');
            const id = editBtn?.dataset.id;
            if (id) this.editSample(id);
        });
    }

    /**
     * 리소스 정리 (메모리 누수 방지)
     */
    destroy() {
        // 이벤트 위임 정리
        if (this.tableDelegator) {
            this.tableDelegator.destroy();
            this.tableDelegator = null;
        }

        // 자동 저장 타이머 정리
        if (this.autoSaveTimer) {
            clearTimeout(this.autoSaveTimer);
            this.autoSaveTimer = null;
        }

        // hashchange 리스너 해제 (익명 핸들러 누수 방지)
        if (this._hashChangeHandler) {
            window.removeEventListener('hashchange', this._hashChangeHandler);
            this._hashChangeHandler = null;
        }

        // L2: online 재시도 리스너 정리
        if (this._retryCloudSyncHandler) {
            window.removeEventListener('online', this._retryCloudSyncHandler);
            this._retryCloudSyncHandler = null;
        }
        if (this._onlineStartHandler) {
            window.removeEventListener('online', this._onlineStartHandler);
            this._onlineStartHandler = null;
        }

        // Firebase 캐시/페이지네이션 정리
        this._firebaseCache.clear();
        this.pagination = null;

        // 참조 정리
        this.form = null;
        this.tableBody = null;
        this.emptyState = null;
        this.recordCountEl = null;
    }

    /**
     * DOM 요소 캐싱
     */
    cacheElements() {
        this.form = document.getElementById('sampleForm');
        this.tableBody = document.getElementById('sampleTableBody');
        this.emptyState = document.querySelector('.empty-state');
        this.recordCountEl = document.getElementById('recordCount');
    }

    /**
     * 뷰 전환
     * @param {string} viewName - 뷰 이름
     */
    switchView(viewName) {
        const views = document.querySelectorAll('.view');
        const navItems = document.querySelectorAll('.nav-btn');

        views.forEach(view => view.classList.remove('active'));
        navItems.forEach(nav => nav.classList.remove('active'));

        const targetView = document.getElementById(`${viewName}View`);
        const targetNav = document.querySelector(`.nav-btn[data-view="${viewName}"]`);

        if (targetView) targetView.classList.add('active');
        if (targetNav) targetNav.classList.add('active');

        // 목록 뷰로 전환 시 변경된 경우에만 테이블 새로고침 (PER-5)
        if (viewName === 'list' && this.listViewStale) {
            this.filterAndRenderLogs();
            this.listViewStale = false;
        }
    }

    /**
     * 레코드 수 업데이트
     */
    updateRecordCount() {
        if (!this.recordCountEl) return;
        const total = this.sampleLogs.length;
        const incomplete = this.sampleLogs.filter(log => !log.isComplete).length;
        if (incomplete > 0) {
            this.recordCountEl.textContent = `${total}건 (미완료 ${incomplete}건)`;
        } else {
            this.recordCountEl.textContent = `총 ${total}건`;
        }
    }

    /**
     * 토스트 메시지 표시
     */
    showToast(message, type = 'info') {
        if (window.showToast) {
            window.showToast(message, type);
        }
    }

    // ========================================
    // 이벤트 리스너
    // ========================================

    /**
     * 이벤트 리스너 설정
     */
    setupEventListeners() {
        // 네비게이션
        this.setupNavigation();

        // 폼 이벤트
        this.setupFormEvents();

        // 연도 선택
        this.setupYearSelection();

        // 전화번호 포맷팅
        this.setupPhoneFormatting();

        // 수령 방법 선택
        this.setupReceptionMethod();
    }

    /**
     * 네비게이션 이벤트 설정
     */
    setupNavigation() {
        const navItems = document.querySelectorAll('.nav-btn');
        navItems.forEach(item => {
            item.addEventListener('click', () => {
                const viewName = item.dataset.view;
                this.switchView(viewName);
            });
        });
    }

    /**
     * 폼 이벤트 설정
     */
    setupFormEvents() {
        if (this.form) {
            this.form.addEventListener('submit', (e) => {
                e.preventDefault();
                this.submitForm();
            });

            // 취소 버튼
            const cancelBtn = document.getElementById('cancelBtn');
            if (cancelBtn) {
                cancelBtn.addEventListener('click', () => {
                    this.resetForm();
                    this.editingId = null;
                    this.switchView('register');
                });
            }
        }
    }

    /**
     * 연도 선택 이벤트 설정
     */
    setupYearSelection() {
        const yearSelect = document.getElementById('yearSelect');
        const listYearSelect = document.getElementById('listYearSelect');

        if (yearSelect) {
            yearSelect.addEventListener('change', (e) => {
                this.syncYearSelects(e.target.value);
                this.loadYearData(e.target.value);
            });
        }

        if (listYearSelect) {
            listYearSelect.addEventListener('change', (e) => {
                this.syncYearSelects(e.target.value);
                this.loadYearData(e.target.value);
            });
        }
    }

    /**
     * 전화번호 포맷팅 설정
     */
    setupPhoneFormatting() {
        const phoneInput = document.getElementById('phoneNumber');
        if (phoneInput && window.formatPhoneNumber) {
            phoneInput.addEventListener('input', (e) => {
                e.target.value = window.formatPhoneNumber(e.target.value);
            });
        }
    }

    /**
     * 수령 방법 버튼 설정
     */
    setupReceptionMethod() {
        const methodBtns = document.querySelectorAll('.method-btn');
        const methodInput = document.getElementById('receptionMethod');

        methodBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                methodBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                if (methodInput) {
                    methodInput.value = btn.dataset.value;
                }
            });
        });
    }

    // ========================================
    // 유틸리티 메서드
    // ========================================

    /**
     * 고유 ID 생성
     */
    generateId() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }
        return (typeof SampleUtils !== 'undefined' && SampleUtils.generateUUID) ? SampleUtils.generateUUID() : crypto.randomUUID();
    }

    /**
     * 디버그 로그
     */
    log(...args) {
        if (this.debug) {
            (window.logger?.debug || console.log)(`[${this.moduleName}]`, ...args);
        }
    }

    // ========================================
    // 추상 메서드 (서브클래스에서 구현 필요)
    // ========================================

    /**
     * 필터를 적용한 렌더링 — 공통 4조건(성명/접수번호 범위/날짜 범위/완료 상태)
     * + 타입 고유 필터 훅(matchesTypeSpecificFilters)
     * SLS-1-192 백포트: 기존 구현은 필터 없이 전건 렌더였음
     */
    filterAndRenderLogs() {
        const filtered = this.sampleLogs.filter(log =>
            this.matchesNameFilter(log) &&
            this.matchesReceptionFilter(log) &&
            this.matchesDateFilter(log) &&
            this.matchesCompletedFilter(log) &&
            this.matchesTypeSpecificFilters(log)
        );
        this.renderLogs(filtered);
        this.updateSearchButtonState();
        // SLS-1-264: 고정 열 좌표를 화면에서 재서 맞춘다.
        // 토양은 이 메서드를 오버라이드하므로 거기서 따로 부른다(중복 호출 아님).
        window.scheduleStickyColumns?.(this.logTable || document.getElementById('logTable'));
    }

    /**
     * 성명 검색 필터
     * 검색어 소문자 정규화를 매처에서 수행한다 — 호출부(검색 모달 배선)가 정규화를
     * 빠뜨리면 대문자 입력 시 조용히 결과 0건이 되고, 크래시가 없어 탐지되지 않는다.
     */
    matchesNameFilter(log) {
        const needle = (this.currentSearchFilter.name || '').toLowerCase();
        return !needle || (log.name || '').toLowerCase().includes(needle);
    }

    /** 접수번호 범위 필터 */
    matchesReceptionFilter(log) {
        if (!this.currentSearchFilter.receptionFrom && !this.currentSearchFilter.receptionTo) return true;
        const logNum = this.extractReceptionNumber(log.receptionNumber || '');
        const fromNum = this.currentSearchFilter.receptionFrom ? parseInt(this.currentSearchFilter.receptionFrom, 10) : 0;
        const toNum = this.currentSearchFilter.receptionTo ? parseInt(this.currentSearchFilter.receptionTo, 10) : Infinity;
        if (fromNum && logNum < fromNum) return false;
        if (toNum !== Infinity && logNum > toNum) return false;
        return true;
    }

    /** 날짜 범위 필터 */
    matchesDateFilter(log) {
        if (!this.currentSearchFilter.dateFrom && !this.currentSearchFilter.dateTo) return true;
        const logDate = log.date;
        if (this.currentSearchFilter.dateFrom && logDate < this.currentSearchFilter.dateFrom) return false;
        if (this.currentSearchFilter.dateTo && logDate > this.currentSearchFilter.dateTo) return false;
        return true;
    }

    /** 완료 상태 필터 */
    matchesCompletedFilter(log) {
        if (this.currentSearchFilter.completed === 'completed') return log.isComplete === true;
        if (this.currentSearchFilter.completed === 'incomplete') return !log.isComplete;
        return true;
    }

    /** 타입 고유 필터 훅 — soil이 필지(lot)/목적(purpose) 조건으로 오버라이드 */
    matchesTypeSpecificFilters(log) {
        return true;
    }

    /**
     * 접수번호 문자열 끝의 숫자 추출 (필터 비교용)
     * @param {string} receptionNumber
     * @returns {number}
     */
    extractReceptionNumber(receptionNumber) {
        const match = (receptionNumber || '').match(/(\d+)$/);
        return match ? parseInt(match[1], 10) : 0;
    }

    /**
     * 검색 버튼 상태 갱신 — 활성 필터 존재 시 has-filter 표시
     * 검사할 필터 키 목록은 getFilterKeys() 훅으로 결정
     */
    updateSearchButtonState() {
        const f = this.currentSearchFilter;
        const hasFilter = this.getFilterKeys().some(key => f[key]) ||
            (f.completed && f.completed !== 'incomplete');
        const openSearchModalBtn = document.getElementById('openSearchModalBtn');
        if (openSearchModalBtn) {
            if (hasFilter) {
                openSearchModalBtn.classList.add('has-filter');
                openSearchModalBtn.innerHTML = window.sanitizeHTML('🔍 검색 중');
            } else {
                openSearchModalBtn.classList.remove('has-filter');
                openSearchModalBtn.innerHTML = window.sanitizeHTML('🔍 검색');
            }
        }
    }

    /** 검색 버튼 상태 판정에 쓰는 필터 키 목록 훅 (completed는 별도 판정) */
    getFilterKeys() {
        return ['dateFrom', 'dateTo', 'name', 'receptionFrom', 'receptionTo'];
    }

    /**
     * 레거시 address 문자열을 주소 입력 필드(addressPostcode/addressRoad)에 반영
     * addressRoad가 이미 있으면 건드리지 않음
     * @param {Object} log - 시료 레코드
     */
    applyLegacyAddress(log) {
        if (log.addressRoad || !log.address) return;
        // 이 파일의 컨벤션(:561 window.SampleUtils?.initAutoSave)에 맞춘 방어.
        // utils.js가 뒤에 로드되는 진입점에서도 편집 진입이 죽지 않도록 한다.
        const { postcode, road } = window.SampleUtils?.splitLegacyAddress?.(log.address)
            ?? { postcode: null, road: log.address };
        const postcodeEl = this.addressPostcode || document.getElementById('addressPostcode');
        const roadEl = this.addressRoad || document.getElementById('addressRoad');
        if (postcode && postcodeEl) postcodeEl.value = postcodeEl.value || postcode;
        if (roadEl) roadEl.value = road;
    }

    /**
     * 로그 렌더링 (테이블 그리기)
     * @abstract
     */
    renderLogs(logs) {
        // 서브클래스의 prepareDataForRender hook (soil/pesticide: flattenLogsForTable)
        const preparedData = this.prepareDataForRender(logs);

        if (this.pagination) {
            this.pagination.setData(preparedData);
        } else {
            // PaginationManager 없이 직접 렌더링 (폴백)
            if (this.tableBody) {
                this.tableBody.innerHTML = '';
                preparedData.forEach((item, index) => {
                    const row = this.buildTableRow(item, index);
                    if (row) this.tableBody.appendChild(row);
                });
            }
        }
    }

    /**
     * 폼 제출 처리
     * @abstract
     */
    submitForm() {
        throw new Error('submitForm must be implemented by subclass');
    }

    /**
     * 폼 공통 입력 필드 수집 — submitForm/updateSample의 commonData 리터럴 중복 흡수
     * 반환: 10개 교집합(date/name/phoneNumber/주소4/purpose/receptionMethod/note) + 법인3(조건부).
     * createdAt/updatedAt/isComplete/타입고유필드는 호출부 책임(신규/수정 정책이 다름).
     * soil은 applicantType 요소가 없으므로 법인3 자동 스킵.
     * @param {FormData} formData
     * @returns {Object}
     */
    collectCommonFormData(formData) {
        const data = {
            date: formData.get('date'),
            name: formData.get('name'),
            phoneNumber: formData.get('phoneNumber'),
            address: formData.get('address'),
            addressPostcode: formData.get('addressPostcode'),
            addressRoad: formData.get('addressRoad'),
            addressDetail: formData.get('addressDetail'),
            purpose: formData.get('purpose'),
            receptionMethod: formData.get('receptionMethod'),
            note: formData.get('note')
        };
        // 법인/개인 구분 — applicantType 요소가 있는 타입만 (soil 자동 스킵)
        if (this.applicantTypeSelect || document.getElementById('applicantType')) {
            const applicantType = formData.get('applicantType') || '개인';
            data.applicantType = applicantType;
            data.birthDate = applicantType === '개인' ? formData.get('birthDate') : '';
            data.corpNumber = applicantType === '법인' ? formData.get('corpNumber') : '';
        }
        return data;
    }

    /**
     * 라벨 인쇄 페이지로 선택 레코드 전달
     * label-print 페이지는 [{name, address, postalCode}] 배열만 수용한다.
     * 주소 매핑 2변형(분리필드 vs address 재파싱)은 getLabelAddressParts 훅으로 흡수.
     * @param {Array} logs - 라벨로 인쇄할 레코드 배열
     */
    openLabelPrintWithData(logs) {
        const labelData = (logs || []).map(log => {
            const { address, postalCode } = this.getLabelAddressParts(log);
            return { name: log.name || '', address: address, postalCode: postalCode };
        });

        // 중복 제거 (주소 기준)
        const uniqueMap = new Map();
        labelData.forEach(item => {
            const key = `${item.address}|${item.postalCode}`;
            if (!uniqueMap.has(key)) uniqueMap.set(key, item);
        });
        const uniqueLabelData = Array.from(uniqueMap.values());

        const duplicateCount = labelData.length - uniqueLabelData.length;
        if (duplicateCount > 0) {
            this.showToast(`주소 중복 ${duplicateCount}건 제거됨 (총 ${uniqueLabelData.length}건)`, 'info');
        }

        // SLS-1-198: quota 상태에서 무가드 setItem이 throw하면 아래 이동이 실행되지 않아
        // 라벨 인쇄가 아무 반응 없이 죽는다. 실패를 알리고 이동을 중단한다.
        try {
            localStorage.setItem('labelPrintData', JSON.stringify(uniqueLabelData));
        } catch (e) {
            if (e.name === 'QuotaExceededError' || e.code === 22) {
                this.showToast('저장 공간 부족으로 라벨 데이터를 전달하지 못했습니다. 설정에서 오래된 연도의 데이터를 정리해 주세요.', 'error');
                return;
            }
            throw e;
        }
        window.location.href = '../label-print/index.html';
    }

    /**
     * 라벨용 주소/우편번호 추출 훅 — 기본: 분리 필드(addressRoad/addressDetail/addressPostcode) 사용
     * soil은 address 재파싱으로 오버라이드.
     * @param {Object} log
     * @returns {{address: string, postalCode: string}}
     */
    getLabelAddressParts(log) {
        const addressParts = [];
        if (log.addressRoad) addressParts.push(log.addressRoad);
        if (log.addressDetail) addressParts.push(log.addressDetail);
        return { address: addressParts.join(' '), postalCode: log.addressPostcode || '' };
    }

    /**
     * 샘플 편집 — Template Method
     * find → 편집상태 세팅 → 공통 필드 → 타입 고유 필드(훅) → 편집모드 UI
     * SLS-1-192 백포트: 기존은 abstract thrower였음
     * @param {string} id
     */
    editSample(id) {
        const log = this.sampleLogs.find(l => String(l.id) === String(id));
        if (!log) return;
        this.editingId = log.id;
        this.editingGroupIds = [];
        this._rememberEditSnapshot([log]);
        this.populateCommonFields(log);
        this.populateTypeSpecificFields(log);
        this.enterEditModeUI();
    }

    /**
     * 편집 폼 공통 필드 채우기
     * 접수번호/날짜/성명/전화/주소4종(+레거시파싱)/법인토글/수령방법/비고
     * 그룹 편집의 접수번호 합치기 등은 populateTypeSpecificFields에서 덮어씀
     * @param {Object} log
     */
    populateCommonFields(log) {
        // this 캐시가 없는 타입은 getElementById로 폴백
        const recEl = this.receptionNumberInput || document.getElementById('receptionNumber');
        const dateEl = this.dateInput || document.getElementById('date');
        if (recEl) recEl.value = log.receptionNumber || '';
        if (dateEl) dateEl.value = log.date || '';

        const nameEl = document.getElementById('name');
        const phoneEl = document.getElementById('phoneNumber');
        if (nameEl) nameEl.value = log.name || '';
        if (phoneEl) phoneEl.value = log.phoneNumber || '';

        const postcodeEl = this.addressPostcode || document.getElementById('addressPostcode');
        const roadEl = this.addressRoad || document.getElementById('addressRoad');
        const detailEl = this.addressDetail || document.getElementById('addressDetail');
        const hiddenEl = this.addressHidden || document.getElementById('address');
        if (postcodeEl) postcodeEl.value = log.addressPostcode || '';
        if (roadEl) roadEl.value = log.addressRoad || '';
        if (detailEl) detailEl.value = log.addressDetail || '';
        if (hiddenEl) hiddenEl.value = log.address || '';
        this.applyLegacyAddress(log);

        this.populateApplicantType(log);
        this.populateReceptionMethod(log);

        const noteEl = document.getElementById('note');
        if (noteEl) noteEl.value = log.note || '';
    }

    /**
     * 법인/개인 신청자 구분 토글
     * soil은 applicantType 요소가 없으므로 스킵
     * @param {Object} log
     */
    populateApplicantType(log) {
        const select = this.applicantTypeSelect || document.getElementById('applicantType');
        if (!select) return;
        const applicantType = log.applicantType || '개인';
        select.value = applicantType;
        const birthDateField = this.birthDateField || document.getElementById('birthDateField');
        const corpNumberField = this.corpNumberField || document.getElementById('corpNumberField');
        const birthDateInput = this.birthDateInput || document.getElementById('birthDate');
        const corpNumberInput = this.corpNumberInput || document.getElementById('corpNumber');
        const isCorp = applicantType === '법인';
        if (birthDateField) birthDateField.classList.toggle('hidden', isCorp);
        if (corpNumberField) corpNumberField.classList.toggle('hidden', !isCorp);
        if (isCorp) {
            if (corpNumberInput) corpNumberInput.value = log.corpNumber || '';
            if (birthDateInput) birthDateInput.value = '';
        } else {
            if (birthDateInput) birthDateInput.value = log.birthDate || '';
            if (corpNumberInput) corpNumberInput.value = '';
        }
    }

    /**
     * 수령(통보)방법 버튼 active 토글 + hidden input 값 설정
     * @param {Object} log
     */
    populateReceptionMethod(log) {
        const btns = this.receptionMethodBtns || document.querySelectorAll('.reception-method-btn');
        if (btns) btns.forEach(btn => btn.classList.toggle('active', btn.dataset.method === log.receptionMethod));
        const input = this.receptionMethodInput || document.getElementById('receptionMethod');
        if (input) input.value = log.receptionMethod || '';
    }

    /**
     * 타입 고유 편집 필드 채우기 훅 (기본 no-op)
     * @param {Object} log
     */
    populateTypeSpecificFields(log) {}

    /**
     * 편집 모드 UI 진입: navSubmitBtn '수정 완료' 표시 + 폼 뷰 전환
     */
    enterEditModeUI() {
        const navSubmitBtn = this.navSubmitBtn || document.getElementById('navSubmitBtn');
        if (navSubmitBtn) {
            navSubmitBtn.title = '수정 완료';
            navSubmitBtn.classList.add('btn-edit-mode');
        }
        this.switchToEditFormView();
    }

    /**
     * 편집 시 폼 뷰 전환 훅 — 기본: switchView('form') + 안내 토스트
     * (soil은 직접 DOM 토글 + scrollIntoView로 오버라이드)
     */
    switchToEditFormView() {
        this.switchView('form');
        this.showToast('수정 모드입니다. 변경 후 등록 버튼을 클릭하세요.', 'warning');
    }

    /**
     * 폼 초기화 — Template Method
     * form.reset() → yearSelect 복원 → 편집상태 해제 → navSubmitBtn 복원
     * → 날짜(오늘/보존) → 접수번호 재생성 → onAfterFormReset() 훅
     *
     * ⚠️ 서브클래스 필수 구현 계약: generateNextReceptionNumber()
     *    base에는 정의가 없으므로 이 메서드를 상속받는 서브클래스는 반드시 구현해야 한다.
     *    실제 구현체는 인자를 받을 수 있다(soil-script.js:929는 landClass1 1-arg).
     *    base는 인자 없이 호출하므로 구현체는 인자 없는 호출에서도 동작해야 한다.
     * SLS-1-192 백포트: 기존은 abstract thrower였음
     */
    resetForm() {
        // 날짜 보존 정책: form.reset() 전에 현재 값을 저장
        const dateEl = this.dateInput || document.getElementById('date');
        const savedDate = (this.shouldPreserveDateOnReset() && dateEl) ? dateEl.value : null;

        if (this.form) this.form.reset();
        // yearSelect 복원: form.reset()이 yearSelect를 첫 옵션으로 되돌리므로 복원
        const yearSelect = document.getElementById('yearSelect');
        if (yearSelect && this.selectedYear) yearSelect.value = this.selectedYear;

        // 편집 상태 해제
        this.editingId = null;
        this.editingGroupIds = [];

        // navSubmitBtn 복원
        const navSubmitBtn = this.navSubmitBtn || document.getElementById('navSubmitBtn');
        if (navSubmitBtn) {
            navSubmitBtn.title = '접수 등록';
            navSubmitBtn.classList.remove('btn-edit-mode');
        }

        // 날짜: 보존값이 있으면 복원, 없으면 오늘
        if (dateEl) {
            if (savedDate) dateEl.value = savedDate;
            else dateEl.valueAsDate = new Date();
        }

        // 접수번호 재생성 — 미구현 시 조용한 오작동 대신 계약 위반을 즉시 드러낸다
        // (loadYearData:466은 typeof 가드로 스킵하지만, 여기서는 값이 반드시 필요하다)
        const recEl = this.receptionNumberInput || document.getElementById('receptionNumber');
        if (recEl) {
            if (typeof this.generateNextReceptionNumber !== 'function') {
                throw new Error('generateNextReceptionNumber must be implemented by subclass');
            }
            recEl.value = this.generateNextReceptionNumber();
        }

        this.onAfterFormReset();
    }

    /** 리셋 시 접수일자 보존 여부 훅 (compost: true → 현재 날짜 유지) */
    shouldPreserveDateOnReset() {
        return false;
    }

    /** 리셋 후 타입 고유 초기화 훅 (기본 no-op) */
    onAfterFormReset() {}

    /**
     * 테이블 행 빌드 (PaginationManager에서 호출)
     * @abstract
     * @param {Object} item - 데이터 항목
     * @param {number} index - 인덱스
     * @returns {HTMLElement} tr 요소
     */
    buildTableRow(item, index) {
        // 서브클래스에서 구현 필요
        // PaginationManager 미사용 시에는 구현하지 않아도 됨
        return null;
    }

    /**
     * 렌더링 전 데이터 가공 (soil/pesticide: flattenLogsForTable)
     * @param {Array} logs - 원본 데이터
     * @returns {Array} 가공된 데이터
     */
    prepareDataForRender(logs) {
        return logs;
    }

    /**
     * 추가 마이그레이션 함수 목록 (pesticide: migrateProducerAddress 등)
     * @returns {Array<Function>} 마이그레이션 함수 배열
     */
    getAdditionalMigrations() {
        return [];
    }

    /**
     * 공통 completed 필드 마이그레이션
     * @param {Array} logs - 데이터
     * @returns {Array} 마이그레이션된 데이터
     */
    migrateCompletedField(logs) {
        if (!Array.isArray(logs)) return logs;
        return logs.map(log => {
            if (log.completed === undefined) {
                return { ...log, completed: false };
            }
            return log;
        });
    }

    /**
     * hash 기반 뷰 전환
     */
    handleHashChange() {
        const hash = window.location.hash.replace('#', '');
        if (hash) {
            this.switchView(hash);
        }
    }

    /**
     * 타입별 추가 이벤트 설정 (서브클래스에서 override)
     */
    setupTypeSpecificEvents() {
        // 서브클래스에서 오버라이드
    }

    /**
     * 페이지 변경 시 콜백 (서브클래스에서 override)
     */
    onPageChange(page, pageData) {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 데이터 로드 후처리 hook
     */
    onAfterLoad(data, year) {
        return data;
    }

    // ========================================
    // Hook 메서드 (선택적 오버라이드)
    // ========================================

    /**
     * 뷰 초기화 시 호출
     */
    initViews() {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 페이지네이션 초기화
     */
    initPagination() {
        if (!window.PaginationManager) return;

        this.pagination = new window.PaginationManager({
            storageKey: `${this.moduleKey}ItemsPerPage`,
            defaultItemsPerPage: 100,
            onPageChange: (page, pageData) => {
                this.onPageChange(page, pageData);
            },
            renderRow: (item, index) => {
                return this.buildTableRow(item, index);
            }
        });

        this.pagination.setTableElements(
            this.tableBody,
            this.emptyState
        );
    }

    /**
     * 연도 변경 시 호출
     */
    onYearChange(newYear) {
        // 서브클래스에서 오버라이드 가능
    }

    /**
     * 데이터 저장 전 처리
     */
    onBeforeSave(data) {
        return data;
    }

    /**
     * 데이터 저장 후 처리
     */
    onAfterSave(data) {
        // 서브클래스에서 오버라이드 가능
    }

    // ========================================
    // 정적 유틸리티 메서드
    // ========================================

    /**
     * 등록 결과 테이블 빌드 (DOM 직접 조작으로 XSS 방지)
     * @param {HTMLElement} tableBody - tbody 요소
     * @param {Array<{label: string, value: string, isMultiline?: boolean}>} rows - 테이블 행 데이터
     */
    static buildResultTable(tableBody, rows) {
        if (!tableBody) return;

        tableBody.innerHTML = '';

        rows.forEach(({ label, value, isMultiline }) => {
            const tr = document.createElement('tr');
            const th = document.createElement('th');
            const td = document.createElement('td');

            th.textContent = label;

            if (isMultiline && value && value !== '-') {
                // 줄바꿈을 <br>로 변환 (의뢰물품명 등)
                const div = document.createElement('div');
                div.className = 'request-content';
                String(value).split('\n').forEach((line, idx, arr) => {
                    div.appendChild(document.createTextNode(line));
                    if (idx < arr.length - 1) {
                        div.appendChild(document.createElement('br'));
                    }
                });
                td.appendChild(div);
            } else {
                td.textContent = value || '-';
            }

            tr.appendChild(th);
            tr.appendChild(td);
            tableBody.appendChild(tr);
        });
    }
}

// 전역으로 내보내기 (Vite 번들 환경에서도 window에 노출)
window.BaseSampleManager = BaseSampleManager;