import { describe, it, expect } from 'vitest'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

// SLS-1-336: 렌더러가 열 수 있는 파일은 앱이 정한 이름과 사용자가 대화상자에서 고른 그 파일뿐이다.
const ROOT = process.cwd()
const { createFileAccess } = createRequire(import.meta.url)(path.join(ROOT, 'src/file-access.js'))

const WIN = { p: path.win32, userData: 'C:\\Users\\kim\\AppData\\Roaming\\soil', folder: 'E:\\' }
const MAC = { p: path.posix, userData: '/Users/kim/Library/soil', folder: '/Volumes/USB' }

function make({ p, userData, folder }, links = {}, dangling = []) {
    return createFileAccess({
        p,
        realpath: async (f) => { if (dangling.includes(f)) throw new Error('ENOENT'); return links[f] ?? f },
        isLink: async (f) => dangling.includes(f),
        sampleTypes: ['soil', 'compost'],
        getUserData: () => userData,
        getAutoSaveFolder: () => folder
    })
}

describe.each([['win32', WIN], ['posix', MAC]])('파일 접근 판정 (%s)', (_, env) => {
    const { p, userData, folder } = env
    const outside = p.join(p.dirname(userData), 'other')

    it('자동저장 파일은 앱 폴더와 고른 폴더(드라이브 최상위 포함) 바로 아래에서 허용한다', async () => {
        const access = make(env)
        for (const dir of [userData, folder]) {
            for (const name of ['auto-save.json', 'auto-save-2026.json', 'auto-save-soil.json', 'auto-save-compost-2026.json']) {
                for (const mode of ['read', 'write']) expect((await access.check(mode, p.join(dir, name))).valid).toBe(true)
            }
        }
    })
    it('자동저장 폴더의 다른 파일·하위 폴더는 거부한다', async () => {
        const access = make(env)
        for (const rel of ['report.xlsx', 'auto-save-water-2026.json', 'auto-save-soil-2026.json.exe', p.join('sub', 'auto-save-soil-2026.json'), 'crop-data.json']) {
            expect((await access.check('write', p.join(folder, rel))).valid).toBe(false)
        }
        expect((await access.check('write', folder)).valid).toBe(false)
    })
    it('앱 폴더는 crop-data.json 만 더 허용한다 — 렌더러가 만드는 / 구분자도 받는다', async () => {
        const access = make(env)
        expect((await access.check('write', userData + '/crop-data.json')).valid).toBe(true)
        expect((await access.check('read', p.join(userData, 'Preferences'))).valid).toBe(false)
    })
    it('settings.json·firebase-auth.json 은 대화상자로 골라도, 대소문자를 바꿔도 거부한다', async () => {
        const access = make(env)
        for (const name of ['settings.json', 'SETTINGS.JSON', 'firebase-auth.json']) {
            const file = p.join(userData, name)
            for (const mode of ['read', 'write']) {
                expect((await access.check(mode, file)).valid).toBe(false)
                access.approve(mode, file)
                expect((await access.check(mode, file)).valid).toBe(false)
            }
        }
        expect((await access.check('write', p.join(userData, 'sub') + '/../settings.json')).valid).toBe(false)
    })
    it('고른 파일은 허용 폴더 밖이어도, 이름에 %20·.. 이 있어도 한 번만 허용한다', async () => {
        const access = make(env)
        for (const name of ['보고서%20.xlsx', '보고서..최종.xlsx']) {
            const file = p.join(outside, name)
            expect((await access.check('write', file)).valid).toBe(false)
            access.approve('write', file)
            expect(await access.check('write', file)).toEqual({ valid: true, resolvedPath: file })
            expect((await access.check('write', file)).valid).toBe(false)
        }
    })
    it('고른 파일의 옆 파일은 거부하고, 저장 승인으로 읽거나 열기 승인으로 쓸 수 없다', async () => {
        const access = make(env)
        const file = p.join(outside, 'a.json')
        access.approve('write', file)
        expect((await access.check('write', p.join(outside, 'b.json'))).valid).toBe(false)
        expect((await access.check('read', file)).valid).toBe(false)
        access.approve('read', p.join(outside, 'c.json'))
        expect((await access.check('write', p.join(outside, 'c.json'))).valid).toBe(false)
        expect((await access.check('read', p.join(outside, 'c.json'))).valid).toBe(true)
    })
    it('끊어진 링크는 거부한다', async () => {
        const file = p.join(folder, 'auto-save-soil-2026.json')
        const access = make(env, {}, [file])
        expect((await access.check('write', file)).valid).toBe(false)
    })

    it('이름만 맞는 심볼릭 링크로 밖이나 설정 파일을 가리키면 거부한다', async () => {
        const link = p.join(folder, 'auto-save-soil-2026.json')
        for (const target of [p.join(outside, 'x.json'), p.join(userData, 'settings.json')]) {
            expect((await make(env, { [link]: target }).check('write', link)).valid).toBe(false)
        }
    })
    it('폴더가 아직 없거나 자동저장 폴더를 안 정했으면 그 폴더만 빠진다', async () => {
        const access = make({ ...env, folder: undefined })
        expect((await access.check('write', p.join(folder, 'auto-save.json'))).valid).toBe(false)
        expect((await access.check('write', p.join(userData, 'auto-save.json'))).valid).toBe(true)
        for (const bad of ['', null, 3]) expect((await access.check('write', bad)).valid).toBe(false)
    })
})

it('새 파일은 실제 상위 폴더 기준으로 판정한다', async () => {
    const real = { '/link': '/Volumes/USB', '/Volumes/USB': '/Volumes/USB', [MAC.userData]: MAC.userData }
    const access = createFileAccess({
        p: path.posix,
        realpath: async (f) => { if (!real[f]) throw new Error('ENOENT'); return real[f] },
        sampleTypes: ['soil'],
        getUserData: () => MAC.userData,
        getAutoSaveFolder: () => '/link'
    })
    expect(await access.check('write', '/link/auto-save-soil.json')).toEqual({ valid: true, resolvedPath: '/Volumes/USB/auto-save-soil.json' })
})

it('Windows 는 폴더·파일 대소문자를 무시한다', async () => {
    expect((await make(WIN).check('write', 'e:\\AUTO-SAVE-SOIL-2026.json')).valid).toBe(true)
    expect((await make(WIN).check('write', WIN.userData.toUpperCase() + '\\crop-data.json')).valid).toBe(true)
})

// 메인 프로세스는 유닛에서 못 불러오므로 연결은 소스로 묶는다.
describe('메인 프로세스 연결', () => {
    const MAIN = fs.readFileSync('src/index.js', 'utf8')
    const handler = (name) => {
        const start = MAIN.indexOf(`ipcMain.handle('${name}'`)
        expect(start).toBeGreaterThan(-1)
        return MAIN.slice(start, MAIN.indexOf('\n});', start))
    }
    it('승인은 대화상자 두 곳에서만 등록한다', () => {
        expect(handler('save-file-dialog')).toContain("fileAccess.approve('write', result.filePath)")
        expect(handler('open-file-dialog')).toContain("fileAccess.approve('read', result.filePaths[0])")
        expect(MAIN.match(/fileAccess\.approve\(/g)).toHaveLength(2)
    })
    it('읽기·쓰기는 판정을 거친다', () => {
        expect(handler('write-file')).toContain("fileAccess.check('write', filePath)")
        expect(handler('read-file')).toContain("fileAccess.check('read', filePath)")
    })
    it('자동저장 폴더 설정을 못 쓰면 실패로 돌려준다', () => {
        expect(handler('select-auto-save-folder')).toMatch(/if \(!saveSettings\(settings\)\) \{\s*return \{ success: false/)
    })
})
