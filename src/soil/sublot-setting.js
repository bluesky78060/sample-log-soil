/**
 * 설정 「하위필지 접수」 (SLS-1-315) — 기본 끔, PC별.
 *
 * 기관명·기본 시·도와 같은 `app_*` localStorage 키라 클라우드로 동기화하지 않는다.
 * 끄면 새 입력칸만 숨는다 — 이미 하위필지가 있는 필지는 칸을 계속 보이고, 목록·엑셀·흙토람도 그대로 낸다.
 *
 * @global window.SubLotSetting
 */
(function () {
    'use strict';

    const KEY = 'app_soil_sublots';

    function isEnabled(storage) {
        try { return !!storage && storage.getItem(KEY) === 'on'; } catch { return false; }
    }

    function setEnabled(storage, on) {
        if (on) storage.setItem(KEY, 'on');
        else storage.removeItem(KEY);
    }

    /** 필지 카드에 하위필지 입력칸을 보일지. 하위필지가 이미 있으면 설정과 무관하게 보인다 */
    function showInputFor(parcel, enabled) {
        return !!enabled || (!!parcel && Array.isArray(parcel.subLots) && parcel.subLots.length > 0);
    }

    window.SubLotSetting = { KEY, isEnabled, setEnabled, showInputFor };
})();
