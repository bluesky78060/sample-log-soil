import { describe, it, expect } from 'vitest'
import fs from 'node:fs'

// SLS-1-330: 두 번째로 켠 창은 localStorage 를 못 열어 입력이 사라졌다. E2E 는 메인 프로세스를 밟지 않아 소스로 묶는다.
const MAIN = fs.readFileSync('src/index.js', 'utf8').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('중복 실행 방지', () => {
    it('잠금을 못 얻으면 바로 끝낸다 — Squirrel 설치 이벤트 실행은 제외', () => {
        expect(MAIN).toMatch(/electron-squirrel-startup'\)\) \{\s*app\.quit\(\);\s*\} else if \(!app\.requestSingleInstanceLock\(\)\) \{\s*app\.exit\(0\);/)
    })
    it('다시 켜면 기존 창을 앞으로, 메인 창이 닫혔으면 새로 만든다', () => {
        const h = MAIN.slice(MAIN.indexOf("app.on('second-instance'"), MAIN.indexOf("app.on('second-instance'") + 400)
        expect(h).toMatch(/isDestroyed\(\)/)
        expect(h).toMatch(/createWindow\(\)/)
        expect(h).toMatch(/restore\(\)/)
        expect(h).toMatch(/focus\(\)/)
    })
})
