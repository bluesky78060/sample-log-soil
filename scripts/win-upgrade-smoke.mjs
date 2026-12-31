// CI 전용(Windows): 공개된 설치본에 데이터를 만든 뒤 새 Setup 으로 덮어 설치해 남는지 본다 (SLS-1-297)
// node scripts/win-upgrade-smoke.mjs <old-setup.exe> <new-setup.exe>
import { spawn, execFileSync } from 'node:child_process'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'

if (!process.env.CI) throw new Error('실사용 PC 의 설치본과 데이터를 덮으므로 CI 에서만 돌린다')
const [oldSetup, newSetup] = process.argv.slice(2).map((p) => path.resolve(p))
const root = path.join(process.env.LOCALAPPDATA, 'soil-sample-log')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const installed = () => (existsSync(root) ? readdirSync(root).filter((d) => /^app-/.test(d)) : [])

async function install(setup) {
    execFileSync(setup, ['--silent'], { stdio: 'inherit', timeout: 300000 })
    for (let i = 0; i < 90; i++) {
        const dir = installed().sort().at(-1)
        const exe = dir && path.join(root, dir, 'soil-sample-log.exe')
        if (exe && existsSync(exe)) { await sleep(10000); return exe }
        await sleep(2000)
    }
    throw new Error('설치되지 않음: ' + setup)
}

async function run(exe, mode) {
    const child = spawn(exe, ['--remote-debugging-port=9555'], { stdio: 'ignore' })
    const exited = new Promise((r) => child.on('exit', r))
    let browser
    for (let i = 0; i < 90 && !browser; i++) {
        await sleep(1000)
        browser = await chromium.connectOverCDP('http://127.0.0.1:9555').catch(() => null)
    }
    assert.ok(browser, '앱이 뜨지 않음: ' + exe)
    await sleep(5000)
    const page = browser.contexts()[0].pages().find((p) => /docs\/index\.html/.test(p.url()))
    assert.ok(page, '메인 창이 없음')
    const out = await page.evaluate(async (mode) => {
        const open = () => new Promise((ok, no) => { const r = indexedDB.open('probe', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
        const db = await open()
        if (mode === 'seed') {
            localStorage.setItem('soilSampleLogs_2026', JSON.stringify(Array.from({ length: 2000 }, (_, i) => ({ id: 's' + i, name: '시험' + i, note: 'ㄱ'.repeat(200) }))))
            const t = db.transaction('s', 'readwrite'); t.objectStore('s').put('값', 'k')
            await new Promise((ok) => { t.oncomplete = ok })
        }
        const g = db.transaction('s').objectStore('s').get('k')
        const idb = await new Promise((ok) => { g.onsuccess = () => ok(g.result ?? null) })
        db.close()
        return { electron: navigator.userAgent.match(/Electron\/([\d.]+)/)?.[1], ls: localStorage.getItem('soilSampleLogs_2026'), idb }
    }, mode)
    await page.evaluate(() => window.close()).catch(() => {})
    const code = await Promise.race([exited, sleep(30000).then(() => '안 끝남')])
    if (code !== 0) child.kill()
    assert.equal(code, 0, '창을 닫은 뒤 앱이 정상 종료하지 않음')
    await browser.close().catch(() => {})
    await sleep(3000)
    return out
}

const before = await run(await install(oldSetup), 'seed')
assert.equal(before.idb, '값')
// 같은 버전 번호라도 새로 깔렸는지 알 수 있게 — Squirrel Setup 은 설치 폴더를 지우고 다시 깐다
const marker = path.join(root, 'smoke-marker')
writeFileSync(marker, '')
const exe = await install(newSetup)
assert.ok(!existsSync(marker), '새 Setup 이 설치 폴더를 갈아 끼우지 않음')
const after = await run(exe, 'read')
console.log('old', before.electron, 'new', after.electron, installed())
assert.equal(after.ls, before.ls, 'localStorage 가 달라짐')
assert.equal(after.idb, '값', 'IndexedDB 가 사라짐')
console.log('OK: 덮어 설치 후 데이터 유지')
