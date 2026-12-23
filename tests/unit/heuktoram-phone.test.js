import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { hasPhone, heuktoramMobile } from '../../src/shared/heuktoram-phone.js'
import { PHONE_CASES } from './helpers/heuktoram-phone-cases.js'

// SLS-1-309: 토양 AU·퇴비 M이 한 함수를 쓴다. 사본이 생기면 한쪽만 고쳐진다.
const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8')

describe('heuktoramMobile 정규화 표', () => {
    it.each(PHONE_CASES)('%j → %j (%s)', (input, expected) => {
        expect(heuktoramMobile(input)).toBe(expected)
    })
})

describe('hasPhone — 입력 여부만 본다', () => {
    it.each([
        ['054-672-1234', true], ['010-1234-5678', true], [1012345678, true],
        ['', false], ['   ', false], [undefined, false], [null, false], [{}, false],
    ])('%j → %s', (v, expected) => {
        expect(hasPhone(v)).toBe(expected)
    })
})

describe('두 내보내기가 공유 모듈을 쓴다 (사본 금지)', () => {
    it.each([
        ['src/heuktoram/heuktoram-script.js'],
        ['src/compost-analysis/compost-heuktoram-export.js'],
    ])('%s', (file) => {
        const src = read(file)
        expect(src).toContain("import { hasPhone, heuktoramMobile } from '../shared/heuktoram-phone.js'")
        expect(src).not.toMatch(/function\s+heuktoramMobile\s*\(/)
        expect(src).not.toMatch(/function\s+hasPhone\s*\(/)
    })
})
