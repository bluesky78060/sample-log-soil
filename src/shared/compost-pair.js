/**
 * 퇴비 + 액비 한 번에 접수 (SLS-1-324) — 화면과 무관한 순수 규칙.
 *
 * 폼(compost-script.js)이 아니라 여기에 두는 이유: 번호 계산·중복 판정·액비 레코드 조립은
 * DOM 없이 단위 테스트할 수 있어야 하고, 흙토람 내보내기 테스트가 같은 레코드를 그대로 먹는다.
 *
 * 저장 모양: 레코드는 지금처럼 **시료 1점 = 1건**이다. 두 건은 `pairId`(같은 UUID)만 공유하고
 * 목록·수정·삭제·통계·동기화는 건별로 동작한다 — pairId를 읽는 코드는 없다(표시·추적용).
 * 토양의 `groupId`와 이름을 달리한 것은 토양 그룹 수정·삭제 경로가 groupId로 레코드를 묶기 때문이다.
 */
(function () {
    'use strict';

    const COMPOST = '가축분퇴비';
    const LIQUID = '가축분뇨발효액';

    /**
     * 액비 건이 퇴비 값을 따라가다가, 사용자가 고치면 따로 쓰는 칸.
     * 키는 레코드 필드명이자 폼 입력칸 id다(액비 칸 id는 `liquid` + 첫 글자 대문자).
     */
    const LIQUID_FIELDS = Object.freeze([
        'sampleCount', 'samplingDate', 'productionDate', 'rawMaterials', 'purpose', 'note',
    ]);

    /**
     * 흙토람 양식 A2 안내문: 「시료종류는 용도구분이 액비처방용인 경우는 가축분뇨발효액,
     * 축종은 돼지, 소·젖소, 기타만 입력 가능합니다」. 앱은 용도구분을 `검사결과통보용`으로 고정해 내보내므로
     * 이 규칙이 내보내기를 막지는 않는다 — 그래서 접수를 막지 않고 **알리기만** 한다.
     */
    const NOT_FOR_LIQUID_PRESCRIPTION = Object.freeze(['닭·오리 등', '닭', '오리', '닭/오리']);

    /**
     * 같은 것을 가리키는 옛 표기 (SLS-1-325). 저장된 값은 바꾸지 않고 집계·표시에서만 합친다 —
     * 통계가 `가축분액비`·`닭/오리`를 키로 세어 저장값 `가축분뇨발효액`·`닭·오리 등`이 0 막대와 별도 막대로 갈렸다.
     */
    const SAMPLE_TYPE_ALIASES = Object.freeze({ '가축분액비': LIQUID });
    const CHICKEN = '닭·오리 등';
    const ANIMAL_TYPE_ALIASES = Object.freeze({ '닭/오리': CHICKEN, '닭': CHICKEN, '오리': CHICKEN });

    const canonical = (aliases) => (value) => {
        const v = typeof value === 'string' ? value.trim() : value;
        return Object.prototype.hasOwnProperty.call(aliases, v) ? aliases[v] : v;
    };
    const canonicalSampleType = canonical(SAMPLE_TYPE_ALIASES);
    const canonicalAnimalType = canonical(ANIMAL_TYPE_ALIASES);

    /** 액비로 접수해도 되는 축종인지에 대한 안내문. 문제 없으면 빈 문자열 */
    function liquidAnimalNotice(animalType) {
        if (!NOT_FOR_LIQUID_PRESCRIPTION.includes(animalType)) return '';
        return `흙토람 양식은 액비처방용(전자인계 연계)일 때 축종을 돼지·소·기타만 받습니다. ` +
            `이 프로그램은 「검사결과통보용」으로 내보내므로 접수는 가능하지만, 액비처방용으로 쓸 계획이면 축종을 확인하세요.`;
    }

    /** 숫자로만 된 접수번호를 정수로. 아니면 null (`12-1`·`F12`·빈값은 한 쌍으로 이을 수 없다) */
    function parseReceptionNumber(raw) {
        const s = typeof raw === 'string' ? raw.trim() : '';
        return /^\d+$/.test(s) ? parseInt(s, 10) : null;
    }

    /**
     * 퇴비 번호 → 액비 번호. 앞자리 0이 있으면 자릿수를 맞춘다(`012` → `013`).
     * @returns {{first: string, second: string}|null} 숫자 번호가 아니면 null
     */
    function pairNumbers(raw) {
        const n = parseReceptionNumber(raw);
        if (n === null) return null;
        const first = raw.trim();
        return { first, second: String(n + 1).padStart(first.length, '0') };
    }

    /**
     * 이미 쓰이고 있는 번호만 골라 돌려준다. 숫자끼리는 값으로 비교한다(`012` = `12`) —
     * 번호 생성(generateNextReceptionNumber)이 parseInt로 최댓값을 잡기 때문이다.
     * @param {Array<{receptionNumber?: string}>} logs
     * @param {string[]} numbers
     */
    function findNumberConflicts(logs, numbers) {
        const used = new Set();
        for (const log of logs || []) {
            const raw = String(log?.receptionNumber ?? '').trim();   // 손으로 고친 JSON의 숫자형도 센다
            if (!raw) continue;
            const n = parseReceptionNumber(raw);
            used.add(n === null ? raw : `#${n}`);
        }
        return numbers.filter(num => {
            const n = parseReceptionNumber(num);
            return used.has(n === null ? String(num).trim() : `#${n}`);
        });
    }

    /**
     * 퇴비 레코드 하나와 액비 칸 값으로 두 건을 만든다.
     * 농가·연락처·주소·면적·축종·통보방법·접수일자·흙토람 동의 등은 퇴비 레코드에서 그대로 따라간다.
     *
     * @param {Object} o
     * @param {Object} o.base         폼에서 만든 퇴비 레코드(번호 포함)
     * @param {Object} o.liquidValues LIQUID_FIELDS 키 → 화면에 보이던 액비 칸 값
     * @param {string} o.liquidId     액비 레코드 id
     * @param {string} o.pairId       두 건이 공유하는 id
     * @returns {{compost: Object, liquid: Object}|null} 번호를 이을 수 없으면 null
     */
    function buildPair({ base, liquidValues, liquidId, pairId }) {
        const nums = pairNumbers(base.receptionNumber);
        if (!nums) return null;

        const own = {};
        for (const key of LIQUID_FIELDS) {
            if (key === 'sampleCount') own[key] = liquidValues?.[key] || '1';
            else own[key] = liquidValues?.[key] ?? '';
        }

        const compost = { ...base, sampleType: COMPOST, receptionNumber: nums.first, pairId };
        const liquid = {
            ...base,
            ...own,
            id: liquidId,
            sampleType: LIQUID,
            receptionNumber: nums.second,
            pairId,
        };
        return { compost, liquid };
    }

    window.CompostPair = {
        COMPOST, LIQUID, LIQUID_FIELDS, NOT_FOR_LIQUID_PRESCRIPTION,
        liquidAnimalNotice, parseReceptionNumber, pairNumbers, findNumberConflicts, buildPair,
        canonicalSampleType, canonicalAnimalType,
    };
})();
