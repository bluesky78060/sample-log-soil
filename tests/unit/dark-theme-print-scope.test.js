import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

// 다크 모드 보정은 화면 전용이어야 한다 (SLS-1-323 코드 리뷰 MAJOR)
//
// 인쇄에서도 `[data-theme="dark"]`가 유지된다. 그래서 다크 보정을 `@media screen` 밖에 두면
// 브라우저 인쇄물(배경 그래픽을 켠 PDF)의 색이 바뀐다 — 완료 행 고정 칸 배경과 행 불투명도가
// 실제로 바뀌었다. 인쇄물·라벨·성적서 색은 건드리지 않는 것이 요구다.
//
// 표지: 이 티켓이 더한 CSS 블록은 주석에 `SLS-1-323`을 단다. 표지가 있는 자리는
//       (a) `@media screen { }` 안이거나 (b) 바로 뒤에 오는 첫 블록이 `@media screen`이어야 한다.
// ⚠️ 표지 없는 규칙은 못 잡는다. 새 다크 보정을 더하면 표지를 달고 @media screen 안에 둔다.
//    실제 값은 tests/e2e/dark-mode-contrast.spec.js 의 「인쇄물 색은 그대로다」가 잰다.

const ROOT = resolve(process.cwd(), 'src')

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p, out)
        else if (/\.(css|html)$/.test(name)) out.push(p)
    }
    return out
}

/** 파일의 스타일 영역들(.css 전체, .html은 <style> 안)을 [시작, 끝] 오프셋으로 */
function styleRegions(file, text) {
    if (file.endsWith('.css')) return [[0, text.length]]
    const regions = []
    const re = /<style[^>]*>([\s\S]*?)<\/style>/g
    let m
    while ((m = re.exec(text))) regions.push([m.index + m[0].indexOf('>') + 1, m.index + m[0].indexOf('>') + 1 + m[1].length])
    return regions
}

/** 표지(SLS-1-323)가 `@media screen` 밖에 있는 자리를 모은다 */
export function findUnscopedMarkers(css) {
    const markers = []
    const re = /\/\*[\s\S]*?\*\//g
    let m
    while ((m = re.exec(css))) if (m[0].includes('SLS-1-323')) markers.push(m.index)
    const bare = css.replace(re, (c) => ' '.repeat(c.length))   // 주석 속 중괄호가 구조를 흐리지 않게

    const stack = []   // 열린 블록의 머리글
    const screenAt = new Array(bare.length + 1).fill(false)
    let prelude = ''
    for (let i = 0; i < bare.length; i++) {
        const ch = bare[i]
        if (ch === '{') {
            stack.push(prelude.trim())
            prelude = ''
        } else if (ch === '}') {
            stack.pop()
            prelude = ''
        } else if (ch === ';') {
            prelude = ''
        } else {
            prelude += ch
        }
        screenAt[i] = stack.some((h) => /^@media\s+screen\b/.test(h))
    }

    const bad = []
    for (const at of markers) {
        if (screenAt[at]) continue
        // 바로 뒤에 오는 첫 `{`의 머리글이 @media screen이면 그 블록이 이 표지의 몫이다
        const open = bare.indexOf('{', at)
        const head = bare.slice(at, open).replace(/^[\s]+/, '').split(/[{};]/).pop().trim()
        if (open !== -1 && /^@media\s+screen\b/.test(head)) continue
        bad.push(css.slice(at, at + 60).replace(/\s+/g, ' '))
    }
    return bad
}

describe('다크 보정 CSS는 @media screen 안에 있다 (인쇄물 색 불변)', () => {
    const files = walk(ROOT).filter((f) => readFileSync(f, 'utf8').includes('SLS-1-323'))

    it('표지가 달린 파일을 찾는다(가드가 빈 목록으로 통과하지 않게)', () => {
        expect(files.length).toBeGreaterThanOrEqual(10)
    })

    for (const file of files) {
        it(relative(ROOT, file), () => {
            const text = readFileSync(file, 'utf8')
            const bad = []
            for (const [a, b] of styleRegions(file, text)) bad.push(...findUnscopedMarkers(text.slice(a, b)))
            expect(bad, `@media screen 밖의 SLS-1-323 블록: ${bad.join(' | ')}`).toEqual([])
        })
    }

    it('가드 자체: 밖에 둔 블록은 잡고, 안에 둔 블록은 통과시킨다', () => {
        expect(findUnscopedMarkers('/* SLS-1-323 */\n[data-theme="dark"] .a { color: red; }')).toHaveLength(1)
        expect(findUnscopedMarkers('/* 설명 SLS-1-323 */\n@media screen {\n  [data-theme="dark"] .a { color: red; }\n}')).toHaveLength(0)
        expect(findUnscopedMarkers('@media screen {\n  /* SLS-1-323 */\n  [data-theme="dark"] .a { color: red; }\n}')).toHaveLength(0)
        expect(findUnscopedMarkers('@media print {\n  /* SLS-1-323 */\n  .a { color: red; }\n}')).toHaveLength(1)
    })
})

/** 쉼표로 나누되 괄호·따옴표 안의 쉼표는 건드리지 않는다(`rgb(220, 38, 38)`) */
function splitSelectors(list) {
    const out = []
    let depth = 0
    let quote = ''
    let cur = ''
    for (const ch of list) {
        if (quote) { if (ch === quote) quote = ''; cur += ch; continue }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue }
        if (ch === '(' || ch === '[') depth++
        if (ch === ')' || ch === ']') depth--
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue }
        cur += ch
    }
    if (cur.trim()) out.push(cur.trim())
    return out
}

/** 글자색(color)만 바꾸는 다크 규칙 중 인라인 색 속성 선택자를 쓰는데 배경 제외가 없는 것 */
export function findUnguardedColorOnlyRules(css) {
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length))
    const bad = []
    let i = 0
    while (i < bare.length) {
        const open = bare.indexOf('{', i)
        if (open === -1) break
        const close = bare.indexOf('}', open)
        if (close === -1) break
        const head = bare.slice(i, open).split(/[};]/).pop()
        const body = bare.slice(open + 1, close)
        i = close + 1
        if (head.trim().startsWith('@')) { i = open + 1; continue }   // @media 같은 묶음 안으로 들어간다
        const props = body.split(';').map((d) => d.trim()).filter(Boolean).map((d) => d.split(':')[0].trim())
        if (props.length === 0 || props.some((p) => p !== 'color')) continue   // 바탕도 바꾸는 규칙은 대상이 아니다
        for (const sel of splitSelectors(head)) {
            if (!sel.includes('[data-theme="dark"]') || !sel.includes('[style*="color:')) continue
            if (!sel.includes(':not([style*="background"])')) bad.push(sel.replace(/\s+/g, ' '))
        }
    }
    return bad
}

describe('다크 보정의 글자색 속성 선택자는 자기 배경을 가진 요소를 건드리지 않는다', () => {
    // 코드 리뷰(PR #21) MAJOR: `[style*="color: rgb(146, 64, 14)"] { color: #fcd34d }`가 연노랑 배경(#fffbeb)을
    // 인라인으로 가진 점검 결과 상자까지 잡아 대비가 1.39:1이 됐다. 글자색만 바꾸는 규칙은 배경이
    // 인라인으로 박힌 요소를 빼야 한다(그런 요소는 클래스를 달아 바탕·글자를 같이 바꾼다).
    it('src 전체: 인라인 글자색 속성 선택자로 color만 바꾸는 다크 규칙에는 :not([style*="background"])가 붙어 있다', () => {
        const offenders = []
        for (const file of walk(ROOT)) {
            const text = readFileSync(file, 'utf8')
            if (!text.includes('[style*="color:')) continue
            for (const [a, b] of styleRegions(file, text)) {
                for (const sel of findUnguardedColorOnlyRules(text.slice(a, b))) offenders.push(`${relative(ROOT, file)}: ${sel}`)
            }
        }
        expect(offenders, offenders.join('\n')).toEqual([])
    })

    it('가드 자체: 배경 제외가 없으면 잡고, 있으면 통과시킨다', () => {
        const bare = '[data-theme="dark"] .card [style*="color: rgb(146, 64, 14)"] { color: #fcd34d !important; }'
        expect(findUnguardedColorOnlyRules(bare)).toHaveLength(1)
        expect(findUnguardedColorOnlyRules(bare.replace('"]', '"]:not([style*="background"])'))).toHaveLength(0)
        // 바탕도 함께 바꾸는 규칙은 대상이 아니다
        expect(findUnguardedColorOnlyRules('[data-theme="dark"] [style*="color: red"] { color: #fff; background: #000; }')).toHaveLength(0)
        // @media 안쪽도 본다
        expect(findUnguardedColorOnlyRules('@media screen { ' + bare + ' }')).toHaveLength(1)
    })
})
