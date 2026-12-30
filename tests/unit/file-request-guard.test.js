import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

// SLS-1-344: 화면 스크립트의 file: 요청은 앱의 docs/ 안으로만. Electron 을 띄우지 않고 판정과 연결만 본다.
const ROOT = process.cwd()
const { createFileAccess, isInside } = createRequire(import.meta.url)(path.join(ROOT, 'src/file-access.js'))
const MAIN = readFileSync(path.join(ROOT, 'src/index.js'), 'utf8')

const win = (url, root = 'C:\\Users\\kim\\AppData\\Local\\soil\\resources\\app.asar\\docs') =>
    isInside(url, root, path.win32, (u) => fileURLToPath(u, { windows: true }))

describe('앱 폴더 안의 요청만 (Windows 경로)', () => {
    const base = 'file:///C:/Users/kim/AppData/Local/soil/resources/app.asar/docs'
    it('앱 페이지와 자산은 허용한다 — 드라이브 문자 대소문자, 쿼리, 한글·공백', () => {
        expect(win(`${base}/index.html`)).toBe(true)
        expect(win(`${base}/soil/index.html?v=1#a`)).toBe(true)
        expect(win(`${base}/assets/%ED%95%9C%20%EA%B8%80.png`)).toBe(true)
        expect(win(base.replace('C:', 'c:') + '/index.html')).toBe(true)
    })
    it('바깥·옆 폴더·상위 이동·다른 드라이브·네트워크는 막는다', () => {
        for (const url of [
            'file:///C:/Windows/win.ini', `${base}-evil/x.js`, `${base}/../package.json`, `${base}/%2e%2e/package.json`,
            'file:///D:/x.txt', 'file://server/share/x.js', `${base}/a%5c..%5cb`, base, 'https://example.com/', 'not a url',
        ]) expect(win(url), url).toBe(false)
    })
    it('설치 경로에 짝 없는 % 가 있어도 앱 페이지는 뜬다 (loadFile 은 % 를 %25 로 바꾸지 않는다)', () => {
        expect(win('file:///C:/Users/50%%20off/docs/index.html', 'C:\\Users\\50% off\\docs')).toBe(true)
    })
    it('posix 경로', () => {
        const root = path.join(ROOT, 'docs')
        expect(isInside(pathToFileURL(path.join(root, 'index.html')).href, root)).toBe(true)
        expect(isInside(pathToFileURL(path.join(ROOT, 'package.json')).href, root)).toBe(false)
    })
})

describe('네트워크(UNC) 경로 — 거부할 것은 접속(realpath)도 하지 않는다', () => {
    function make(userData = 'C:\\ud', folder = 'E:\\') {
        const seen = []
        const access = createFileAccess({
            p: path.win32, sampleTypes: ['soil'], getUserData: () => userData, getAutoSaveFolder: () => folder,
            realpath: async (f) => { seen.push(f); return f },
        })
        return { access, touched: () => seen.filter(f => f.startsWith('\\\\')) }
    }
    it('승인도 없고 정한 폴더도 아니면 realpath 전에 거부한다', async () => {
        const { access, touched } = make()
        for (const f of ['\\\\evil\\s\\auto-save-soil-2026.json', '//evil/s/x', '\\/evil\\s\\x']) {
            expect((await access.check('read', f)).valid).toBe(false)
        }
        expect(touched()).toEqual([])
    })
    it('대화상자에서 고른 파일, 고른 자동저장 폴더, 리디렉션된 앱 폴더는 그대로 된다', async () => {
        const picked = make()
        picked.access.approve('write', '\\\\nas\\s\\a.xlsx')
        expect((await picked.access.check('write', '\\\\nas\\s\\a.xlsx')).valid).toBe(true)
        const share = make('C:\\ud', '\\\\nas\\s\\auto')
        expect((await share.access.check('write', '\\\\NAS\\s\\auto\\auto-save-soil-2026.json')).valid).toBe(true)
        const redirected = make('\\\\dc\\profile\\soil')
        expect((await redirected.access.check('write', '\\\\dc\\profile\\soil\\auto-save-soil-2026.json')).valid).toBe(true)
    })
})

describe('메인 프로세스 연결', () => {
    it('file: 요청을 docs/ 로 제한한다', () => {
        expect(MAIN).toMatch(/onBeforeRequest\(\s*\{ urls: \['file:\/\/\*\/\*', 'file:\/\/\/\*'\] \}/)
        expect(MAIN).toMatch(/isInside\(details\.url, APP_DOCS\)/)
    })
    it("워커의 file: 요청은 위 제한을 타지 않으므로 CSP 가 워커를 막는다", () => {
        expect(MAIN).toContain("\"worker-src 'none'; \"")
    })
})

it('화면 이동 판정은 렌더러가 준 경로를 파일시스템에 묻지 않는다 (네트워크 경로 접속 방지)', () => {
    expect(MAIN).not.toContain('realpathSync(normalizedPath)')
    expect(MAIN.match(/isInside\(url, APP_DOCS\)/g)).toHaveLength(2)
    expect(win('file:///%5C%5Cevil/share/x')).toBe(false)
})
