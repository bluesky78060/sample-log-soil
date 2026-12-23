/**
 * 흙토람 「신청인 휴대전화번호」 칸 규칙 — 토양(AU)·퇴비(M) 내보내기가 같이 쓴다 (SLS-1-309).
 * 두 곳이 사본을 들면 한쪽만 고쳐져 같은 번호가 시료 종마다 다르게 나간다.
 */

/** 전화번호 입력이 있는지(값 검증 아님) */
export function hasPhone(value) {
    return (typeof value === 'string' && value.trim() !== '') || typeof value === 'number';
}

/**
 * 010으로 시작하는 11자리만, 아니면 '' (SLS-1-304).
 * 정규화(하이픈·공백·+82·0082·전각)는 sample-log-electron의 farmer-id.js normalizePhone과 같은 규칙이다.
 */
export function heuktoramMobile(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return '';
    const raw = String(value).normalize('NFKC').trim();
    let digits = raw.replace(/\D/g, '');
    if (/^\+\s*82/.test(raw)) digits = digits.slice(2);
    else if (digits.startsWith('0082')) digits = digits.slice(4);
    else return /^010\d{8}$/.test(digits) ? digits : '';
    if (!digits.startsWith('0')) digits = `0${digits}`;
    return /^010\d{8}$/.test(digits) ? digits : '';
}
