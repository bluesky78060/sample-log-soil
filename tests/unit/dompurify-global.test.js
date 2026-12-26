import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

/**
 * 모든 entry 가 window.DOMPurify 를 심는가 (SLS-1-320)
 *
 * sanitizeHTML 은 DOMPurify 가 없으면 마크업을 통째로 이스케이프해 화면에 태그가 글자로 나온다.
 * index·heuktoram·compost-analysis entry 에 import 가 없었다 — theme.js 가 sanitizeHTML 을 부르는데도.
 * ES import 는 호이스팅되므로 entry 본문의 대입은 다른 import 평가 뒤에 실행된다 →
 * 전용 모듈(shared/dompurify-global.js)을 frame-guard 바로 다음에 import 하는 방식으로 순서를 고정한다.
 */

const SRC = path.join(process.cwd(), 'src')

function entryFiles(dir) {
    const out = []
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name)
        if (e.isDirectory()) out.push(...entryFiles(p))
        else if (/-entry\.js$/.test(e.name)) out.push(p)
    }
    return out
}

/** 주석을 지운 import 문(한 줄짜리 side-effect·default·namespace)만 순서대로 */
function importsOf(file) {
    const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    return [...code.matchAll(/^\s*import\s+(?:[^'"]*?from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1])
}

const entries = entryFiles(SRC)

describe('DOMPurify 전역 — 모든 entry', () => {
    it('entry 를 하나 이상 찾는다 (glob 이 비면 검사가 공허해진다)', () => {
        expect(entries.length).toBeGreaterThanOrEqual(9)
    })

    for (const file of entries) {
        const rel = path.relative(SRC, file)
        it(`${rel}: window.DOMPurify 를 심는다`, () => {
            const code = fs.readFileSync(file, 'utf8')
            const imports = importsOf(file)
            const viaModule = imports.some(i => /shared\/dompurify-global\.js$/.test(i))
            const inline = imports.includes('dompurify') && /^\s*window\.DOMPurify\s*=\s*DOMPurify/m.test(code)
            expect(viaModule || inline).toBe(true)
        })
    }

    for (const file of entries) {
        const imports = importsOf(file)
        if (!imports.some(i => /shared\/dompurify-global\.js$/.test(i))) continue
        it(`${path.relative(SRC, file)}: dompurify-global 이 frame-guard 를 뺀 첫 import 다`, () => {
            const rest = imports.filter(i => !/shared\/frame-guard\.js$/.test(i))
            expect(rest[0]).toMatch(/shared\/dompurify-global\.js$/)
        })
    }
})

describe('shared/dompurify-global.js', () => {
    it('import 하면 진짜 DOMPurify 가 window 에 걸린다', async () => {
        delete window.DOMPurify
        await import('../../src/shared/dompurify-global.js')
        expect(typeof window.DOMPurify.sanitize).toBe('function')
        expect(window.DOMPurify.sanitize('<img src=x onerror=alert(1)>')).not.toContain('onerror')
    })
})
