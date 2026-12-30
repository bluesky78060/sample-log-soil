/**
 * 토양 시료 로그 레코드 빌더 (순수 팩토리 · 단위 테스트 대상)
 *
 * submitForm의 4개 분기(그룹수정/신규 × 작물분할/단일)에 거의 동일하게 중복되던
 * 레코드 객체 리터럴을 단일화한다. 모드별 차이는 opts로 흡수해 동작을 그대로 보존:
 *   - isGroupEdit=true  : 그룹 수정 — existingLog에서 id/createdAt/isComplete/
 *                         businessRegNo/gongikOrder/gongikBaseYear/basePnu/mailDate 보존
 *   - isGroupEdit=false : 신규 등록 — gongik/createdAt 등은 호출측 commonData에 포함
 *   - crop 지정         : 한 필지 다중작물 분할 모드(작물별 1건, subLots 미복제)
 *   - crop 미지정       : 필지 단위 1건(작물 전체 합산)
 *
 * @global window.SoilLogRecord
 */
(function () {
    'use strict';

    function newId(fallback) {
        return (typeof crypto !== 'undefined' && crypto.randomUUID)
            ? crypto.randomUUID()
            : fallback;
    }

    /**
     * 레코드 1건 생성.
     * @param {Object} parcel - 필지 { lotAddress, isMountain, subLots, crops, category, purpose, note }
     * @param {Object} opts
     * @param {string} opts.receptionNumber
     * @param {Object} opts.commonData     - 폼 공통 데이터(모드별 구성 다름, 그대로 spread)
     * @param {string} opts.groupId
     * @param {number} opts.index          - 0-based 필지 인덱스
     * @param {number} opts.totalParcels
     * @param {Object} [opts.crop]         - 분할 모드의 단일 작물 (없으면 필지 단위)
     * @param {number} [opts.cropIndex]    - 0-based 작물 인덱스 (분할 모드)
     * @param {boolean} [opts.isGroupEdit] - 그룹 수정 모드 여부
     * @param {Object} [opts.existingLog]  - 그룹 수정 시 보존할 기존 레코드(없을 수 있음)
     * @param {string} [opts.now]          - 생성 시각 ISO(미지정 시 호출 시점)
     * @param {string} [opts.sampleBundleId] - 한 시료 묶음 id ('' = 묶음 아님, 그룹 수정에서 undefined = 기존 값 유지)
     * @returns {Object} 시료 로그 레코드
     */
    /** 화면 상태(그룹 수정의 origLogId)를 뺀 작물 사본 */
    function plainCrop(crop) {
        const { origLogId, ...rest } = crop; // eslint-disable-line no-unused-vars
        return rest;
    }

    /** 작물 배정으로 하위 지번에 옮겨 간 작물도 화면 상태를 뺀다 (SLS-1-315). 문자열(옛 자료)은 그대로 */
    function plainSubLot(lot) {
        if (!lot || typeof lot !== 'object' || !Array.isArray(lot.crops)) return lot;
        return { ...lot, crops: lot.crops.map(plainCrop) };
    }

    function buildSoilLogRecord(parcel, opts) {
        const o = opts || {};
        const common = o.commonData || {};
        const crop = o.crop || null;
        const isSplit = crop != null;
        const existingLog = o.existingLog;
        const nowISO = o.now || new Date().toISOString();

        const rec = {
            id: (existingLog && existingLog.id) || newId(nowISO),
            receptionNumber: o.receptionNumber,
            ...common,
            subCategory: parcel.category || common.subCategory,
            purpose: parcel.purpose || common.purpose,
            groupId: o.groupId,
            // 한 시료 묶음 (SLS-1-312). 묶음이 아니어도 ''을 명시한다 —
            // Firestore merge:true라 필드를 빼면 클라우드의 옛 묶음이 남는다.
            sampleBundleId: (o.sampleBundleId === undefined && o.isGroupEdit && existingLog)
                ? (existingLog.sampleBundleId || '')
                : (o.sampleBundleId || ''),
            parcelIndex: o.index + 1,
            totalParcels: o.totalParcels,
            parcels: [{
                id: newId(nowISO),
                lotAddress: parcel.lotAddress,
                isMountain: parcel.isMountain || false,
                // 🚨 분할이어도 **주작물 레코드에는 하위 지번을 보존한다** (SLS-1-265).
                //    예전에는 분할이면 무조건 `[]`이라, 한 지번에 작물을 2개 넣고
                //    하위 지번도 넣으면 **입력한 지번이 경고 없이 사라졌다.**
                //    하위 지번은 접수대장 내보내기와 흙토람 업로드에도 행으로 나가므로
                //    흙토람에도 그 지번이 안 올라갔다.
                //    형제 레코드(503-1…)에는 붙이지 않는다 — 같은 지번이 두 번 나간다.
                subLots: (isSplit && o.cropIndex !== 0) ? [] : parcel.subLots.map(plainSubLot),
                crops: isSplit ? [plainCrop(crop)] : parcel.crops.map(plainCrop),
                category: parcel.category || '',
                purpose: parcel.purpose || '',
                note: parcel.note || '',
                // 작물 없는 대표 지번 행의 원래 결과 키 — 결과 이동 계산용, 저장 전에 stripTags가 뺀다
                ...(!isSplit && parcel._vacantResultKey && parcel.crops.length === 0 ? { _vacantResultKey: parcel._vacantResultKey } : {})
            }],
            lotAddress: parcel.lotAddress,
            area: (isSplit ? cropAreaM2(crop) : totalAreaM2(parcel.crops)).toString(),
            cropsDisplay: isSplit
                ? (crop.name || '-')
                : (parcel.crops.map(c => c.name).join(', ') || '-')
        };

        if (isSplit) {
            rec.cropIndex = o.cropIndex + 1;
            // 그 필지가 작물 몇 개로 나뉘었는지. 하위 지번 번호를 이만큼 밀어
            // 형제 레코드 번호와 겹치지 않게 한다 (SLS-1-265).
            rec.cropSplitCount = o.cropSplitCount;
        }

        // 그룹 수정 모드: 기존 레코드에서 보존해야 하는 필드 (없으면 기본값)
        if (o.isGroupEdit) {
            rec.createdAt = (existingLog && existingLog.createdAt) || nowISO;
            rec.isComplete = (existingLog && existingLog.isComplete) || false;
            rec.businessRegNo = (existingLog && existingLog.businessRegNo) || '';
            rec.gongikOrder = (existingLog && existingLog.gongikOrder) || '1';
            rec.gongikBaseYear = (existingLog && existingLog.gongikBaseYear) || '';
            rec.basePnu = (existingLog && existingLog.basePnu) || '';
            // 폼에 칸이 없는 값 — 목록 일괄 지정으로만 들어온다 (SLS-1-312 후속)
            if (existingLog && existingLog.mailDate) rec.mailDate = existingLog.mailDate;
        }

        return rec;
    }

    /**
     * 그 레코드의 작물 분할 수 (SLS-1-265).
     *
     * 하위 지번 번호는 이 수만큼 밀어야 형제 레코드와 안 겹친다.
     * 작물 2개로 나뉜 503이면 형제가 503-1을 쓰므로 하위 지번은 503-2부터다.
     *
     * ⚠️ **없거나 이상한 값은 1로 본다.** 이 필드가 없는 레코드가 대부분이다
     *    (이 티켓 이전에 만들어진 것 전부). 1이면 예전 계산과 완전히 같아진다.
     * @param {Object} log
     * @returns {number} 1 이상의 정수
     */
    function cropSplitCountOf(log) {
        const n = Number(log && log.cropSplitCount);
        return Number.isInteger(n) && n >= 1 ? n : 1;
    }

    /**
     * 하위 지번의 표시 번호 (SLS-1-265).
     *
     * 목록·접수대장 내보내기·흙토람이 **이 함수 하나를 공유한다.**
     * 세 곳에서 각각 계산하면 화면마다 번호가 달라진다 — 접수번호는 성적서와
     * 흙토람으로 나가는 대외 식별자라 그러면 안 된다.
     *
     * @param {Object} log - 하위 지번을 가진 레코드
     * @param {number} subLotIdx - 0-based 하위 지번 순번
     * @returns {string} 예: 작물 1개면 `503-1`, 작물 2개로 나뉘었으면 `503-2`
     */
    function subLotDisplayNumber(log, subLotIdx) {
        const idx = Number(subLotIdx);
        const safeIdx = Number.isInteger(idx) && idx >= 0 ? idx : 0;
        return `${log.receptionNumber}-${cropSplitCountOf(log) + safeIdx}`;
    }

    /**
     * 레코드의 pi번째 필지, si번째 하위 지번 번호 (SLS-1-315). 순번은 레코드 안의 모든 필지에 걸쳐 잇는다 —
     * 필지마다 1부터 세면 옛 다필지 레코드에서 번호가 겹친다. 필지가 하나면 `subLotDisplayNumber`와 같다.
     * 목록·대장 엑셀·등록결과·흙토람·삭제 확인창이 모두 이것을 쓴다.
     */
    function subLotNumberAt(log, parcelIdx, subLotIdx) {
        const before = ((log && log.parcels) || []).slice(0, Math.max(0, parcelIdx))
            .reduce((n, p) => n + ((p && Array.isArray(p.subLots)) ? p.subLots.length : 0), 0);
        return subLotDisplayNumber(log, before + (Number(subLotIdx) || 0));
    }

    /** 흙토람과 같은 환산값 (heuktoram-script.js PYEONG_TO_SQM) */
    const PYEONG_TO_SQM = 3.3058;

    /** 작물 면적의 ㎡ 값 — 평은 흙토람처럼 작물마다 환산 후 반올림한다. 환산 없이 더하면 100㎡ + 50평이 150이 됐다 */
    function cropAreaM2(crop) {
        const a = parseFloat(crop && crop.area) || 0;
        return (crop && crop.unit === 'pyeong') ? Math.round(a * PYEONG_TO_SQM) : a;
    }

    /** 작물 목록의 ㎡ 합 (레코드 `area`, 대장 엑셀 「면적(m²)」) */
    function totalAreaM2(crops) {
        return (Array.isArray(crops) ? crops : []).reduce((sum, c) => sum + cropAreaM2(c), 0);
    }

    const MOUNTAIN_SUFFIX = /\s*\(산\)\s*$/;

    /** 대장 엑셀이 붙인 ` (산)`을 떼어 `isMountain`으로 되돌린다 */
    function splitMountainSuffix(address) {
        const s = String(address || '');
        return MOUNTAIN_SUFFIX.test(s)
            ? { lotAddress: s.replace(MOUNTAIN_SUFFIX, ''), isMountain: true }
            : { lotAddress: s, isMountain: false };
    }

    /** 면적 열 머리글의 단위 — 'm2' | 'pyeong' | null(ha 등 다루지 않는 단위). 「평방미터」·「평균」은 평이 아니다 */
    function areaUnitOfHeader(header) {
        const h = String(header ?? '').normalize('NFKC').toLowerCase();
        const other = /(^|[^a-z])ha([^a-z]|$)|km2|헥타르|아르|마지기|단보|\((\d*a|정보?|반|천m2)\)/.test(h);
        const m2 = /m2|sqm|제곱미터|평방미터/.test(h);
        const pyeong = /평(수|단위)|(^|[^가-힣]|면적)평(?![가-힣])/.test(h);
        if (other || (m2 && pyeong)) return null;
        return pyeong ? 'pyeong' : 'm2';
    }

    /**
     * 가져온 면적 칸 해석 (토양·퇴비 공용). 셀에 적힌 단위가 머리글 단위보다 우선한다.
     * 읽을 수 없으면 추측하지 않고 `bad`로 알린다 — 부르는 쪽이 면적을 비우고 경고한다.
     * @param {*} raw
     * @param {'m2'|'pyeong'|null} [headerUnit]
     * @returns {{area: string, unit: 'm2'|'pyeong', bad: boolean}}
     */
    function parseImportArea(raw, headerUnit = 'm2') {
        const s = String(raw ?? '').normalize('NFKC').trim();
        if (!s || s === '-') return { area: '0', unit: 'm2', bad: false };
        const m = /^(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(평|m2|제곱미터|평방미터)?$/i.exec(s);
        const cellUnit = m && m[2] && (m[2] === '평' ? 'pyeong' : 'm2');
        const unit = m && (cellUnit || headerUnit);
        if (!unit) return { area: '', unit: 'm2', bad: true };
        return { area: String(parseFloat(m[1].replace(/,/g, ''))), unit, bad: false };
    }

    /** 대장 작물 칸(`고추, 배추`) + 면적 칸 → crops. 대장은 ㎡ 합 하나만 내므로 작물별 면적은 되살릴 수 없다 — 합은 첫 작물에 둔다 */
    function cropsFromImport(cropsDisplay, rawArea, headerUnit) {
        const { area, unit } = parseImportArea(rawArea, headerUnit);
        return cropsFromDisplay({ cropsDisplay, area }).map(c => ({ ...c, unit }));
    }

    /**
     * 등록결과(모달·엑셀)에 실을 필지 내용 — 하위필지도 번호·지번·작물·면적을 싣는다(전에는 주소만 이어 붙였다).
     * @param {Object} parcel
     * @param {Object} log 이 필지의 레코드 (receptionNumber, cropSplitCount)
     */
    function registrationParcelView(parcel, log) {
        const cropsOf = (list) => (Array.isArray(list) ? list : [])
            .filter(c => c && String(c.name || '').trim())
            .map(c => ({ name: c.name, area: c.area || '', unit: c.unit === 'pyeong' ? 'pyeong' : 'm2' }));
        const subLots = (parcel && Array.isArray(parcel.subLots) ? parcel.subLots : []).map((lot, si) => {
            const obj = (lot && typeof lot === 'object') ? lot : { lotAddress: lot, crops: [] };
            return { number: subLotDisplayNumber(log || {}, si), lotAddress: obj.lotAddress || '', crops: cropsOf(obj.crops) };
        });
        return { crops: cropsOf(parcel && parcel.crops), subLots };
    }

    /**
     * 필지 구분(category) 폴백 해석. 필지별 값 우선, 없으면 최상위 권위필드(subCategory).
     * 빌더 비대칭(parcels[0].category는 폼레벨 폴백이 없어 stub 가능)으로 생긴 빈 값을
     * 읽기측에서 복원한다. SLS-1-164의 검증된 1차 수정 대상.
     * @param {string} parcelCategory - parcels[0].category
     * @param {Object} log - 권위필드 보유 레코드(log.subCategory)
     * @returns {string}
     */
    function resolveParcelCategory(parcelCategory, log) {
        const v = (parcelCategory || '').trim();
        if (v) return v;
        const top = ((log && log.subCategory) || '').trim();
        return (top && top !== '-') ? top : '';
    }

    /**
     * 필지 용도(purpose) 폴백 해석. 필지별 값 우선, 없으면 최상위 권위필드(purpose).
     * @param {string} parcelPurpose - parcels[0].purpose
     * @param {Object} log - 권위필드 보유 레코드(log.purpose)
     * @returns {string}
     */
    function resolveParcelPurpose(parcelPurpose, log) {
        const v = (parcelPurpose || '').trim();
        if (v) return v;
        const top = ((log && log.purpose) || '').trim();
        return (top && top !== '-') ? top : '';
    }

    /**
     * 최상위 cropsDisplay/area로부터 작물 배열 복원(방어적 — 현재 정상 producer 없음).
     * 레거시/크로스프로젝트 on-disk stub(parcels[0].crops가 비었으나 최상위엔 값 존재)에서만
     * 발동. 면적은 합산값이라 단위 미보존·첫 작물 집중(best-effort).
     * @param {Object} log - log.cropsDisplay(쉼표구분 또는 '-'), log.area(숫자 문자열)
     * @returns {Array<{name:string, area:string}>}
     */
    function cropsFromDisplay(log) {
        const disp = ((log && log.cropsDisplay) || '').trim();
        if (!disp || disp === '-') return [];
        const names = disp.split(',').map(s => s.trim()).filter(Boolean);
        return names.map((name, i) => ({ name, area: i === 0 ? ((log && log.area) || '') : '' }));
    }

    window.SoilLogRecord = { buildSoilLogRecord, resolveParcelCategory, resolveParcelPurpose,
        cropsFromDisplay, cropSplitCountOf, subLotDisplayNumber, subLotNumberAt,
        PYEONG_TO_SQM, cropAreaM2, totalAreaM2, splitMountainSuffix, areaUnitOfHeader, parseImportArea,
        cropsFromImport, registrationParcelView };
})();
