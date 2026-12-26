// 실제 브라우저에서 처음부터 끝까지 조작해 본다. 사용: npm run e2e (Playwright 필요)
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'

const load = () => { for (const from of [import.meta.url, 'file:///']) try { return createRequire(from)('playwright') } catch { /* 다음 위치 */ } throw new Error('playwright를 찾을 수 없어요. npm i -D playwright') }
const { chromium } = load()
const PORT = 5199, URL_ = `http://127.0.0.1:${PORT}/`
mkdirSync('shots', { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { stdio: 'ignore' })
for (let i = 0; ; i++) { try { await fetch(URL_); break } catch { if (i > 40) { server.kill(); throw new Error('개발 서버가 뜨지 않아요') }; await new Promise(r => setTimeout(r, 200)) } }
const browser = await chromium.launch()
const open = async (query = '', init) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }), page = await ctx.newPage(), errors = []
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  if (init) await page.addInitScript(init)
  await page.goto(URL_ + query); await page.waitForSelector('.lab')
  return { page, errors }
}
const sim = (page, f) => page.evaluate(`(() => { const { w, scene, selected } = window.__battle; return (${f})(w, scene, selected) })()`)
const until = (page, f) => page.waitForFunction(`(() => { const b = window.__battle; return b && (${f})(b.w, b.scene, b.selected) })()`, null, { timeout: 50000 })

const flows = {
  async '조립 → 승리 → 해금 → 새로고침'() {
    const { page, errors } = await open('?speed=4&foeHp=150')
    await page.click('[data-slot="3"]')
    assert.match(await page.textContent('.note'), /골라 주세요/)
    await page.click('[data-part=crab]'); await page.click('[data-kind=body]'); await page.click('[data-part=sentry]')
    await page.click('[data-kind=weapon]'); await page.click('[data-part=mortar]')
    assert.match(await page.textContent('.note'), /맞지 않아요/)
    await page.click('[data-part=rapid]')
    assert.match(await page.textContent('[data-slot="3"]'), /꽃게 보초/)
    await page.click('[data-act=fire]')
    await page.waitForSelector('.dmg', { state: 'attached' })
    await page.waitForFunction(() => /초당 \d+/.test(document.querySelector('.stats').textContent), null, { timeout: 40000 })
    assert.equal(await page.locator('.dmg').count(), 0)
    await page.screenshot({ path: 'shots/lab.png' })
    await page.click('[data-foe=air]'); await page.click('.start .go')
    await page.waitForSelector('.veil'); await page.screenshot({ path: 'shots/start.png' })
    await page.click('[data-act=resume]')
    await page.keyboard.press('Digit1'); await page.keyboard.press('KeyQ')
    await until(page, 'w => w.players[0].sp === 20')
    for (const d of [2, 2, 1]) await page.keyboard.press(`Digit${d}`)
    await until(page, 'w => w.units.filter(u => u.side === 0).length >= 4')
    await page.keyboard.press('Space')
    await until(page, '(w, s, sel) => sel.size >= 4')
    const m = await page.locator('.map canvas').boundingBox()
    await page.mouse.click(m.x + m.width * 0.9, m.y + m.height / 2)
    const base = await page.waitForFunction(() => { const s = window.__battle.scene; return s.focus.x > 40 && Math.abs(s.camera.position.x - s.focus.x) < 1 && s.project(44, 1, 16) }).then(h => h.jsonValue())
    await page.waitForTimeout(200)
    await page.mouse.click(base.x, base.y + 20, { button: 'right' })
    await until(page, 'w => w.units.some(u => u.side === 0 && u.order.t === "attack")')
    await page.waitForSelector('.result', { timeout: 60000 })
    await page.screenshot({ path: 'shots/result.png' })
    const text = await page.textContent('.result')
    assert.match(text, /이겼어요/); assert.match(text, /드릴주먹/); assert.match(text, /망원경/)
    await page.keyboard.press('Space')
    assert.equal(await page.locator('.result').count(), 1) // 전투 중 누르던 Space가 결과를 넘기지 않는다
    await page.click('.result .go'); await page.waitForTimeout(300)
    assert.equal(await page.locator('.lab').count(), 1)
    assert.equal(await page.locator('.battle').count(), 0)
    await page.reload(); await page.waitForSelector('.lab')
    assert.match(await page.textContent('header'), /14 \/ 22/)
    assert.match(await page.textContent('[data-slot="3"]'), /꽃게 보초/)
    assert.deepEqual(errors, [])
  },
  async '능력치 비교와 시험 사격 멈춤'() {
    const { page, errors } = await open()
    await page.click('[data-slot="1"]'); await page.click('[data-kind=leg]')
    await page.hover('[data-part=crab]')
    assert.match(await page.textContent('.stats'), /꽃게로 바꾸면/)
    assert.match(await page.textContent('[data-stat=hp]'), /460 → 500.*\+40 ▲/)
    assert.equal(await page.locator('[data-stat=watt] em.down').count(), 1)
    await page.hover('h1')
    assert.equal(await page.locator('.stats em').count(), 0)
    await page.click('[data-act=fire]'); await page.waitForSelector('.dmg', { state: 'attached' })
    await page.click('[data-part=crab]') // 쏘는 중에 부품을 바꾸면 바로 멈춘다
    assert.equal(await page.locator('.dmg').count(), 0)
    assert.doesNotMatch(await page.textContent('.stats'), /쏘고 있어요|초당/)
    await page.click('[data-act=fire]'); await page.waitForSelector('.dmg', { state: 'attached' })
    await page.click('[data-slot="4"]') // 빈 칸: 덜 고른 조합에 마우스를 올려도 괜찮다
    assert.equal(await page.locator('.dmg').count(), 0)
    await page.hover('[data-part=hopper]')
    assert.match(await page.textContent('.stats'), /골라 주세요/)
    await page.click('[data-slot="0"]'); await page.click('[data-act=fire]'); await page.click('.start .go') // 쏘는 중에 전투로
    await page.waitForSelector('.battle'); await page.click('[data-act=quit]'); await page.waitForSelector('.lab')
    await page.click('.volume button')
    await page.reload(); await page.waitForSelector('.lab')
    assert.equal(await page.textContent('.volume button'), '소리 꺼짐')
    assert.deepEqual(errors, [])
  },
  async '저장이 깨져도 시작'() {
    const { page, errors } = await open('', () => localStorage.setItem('mech-lab', '{broken'))
    assert.match(await page.textContent('header'), /12 \/ 22/)
    for (const i of [0, 1, 2]) { await page.click(`[data-slot="${i}"]`); await page.click('[data-act=clear]') }
    assert.equal(await page.isDisabled('.start .go'), true)
    assert.match(await page.textContent('.start'), /하나 이상/)
    assert.deepEqual(errors, [])
  },
  async '선택·이동·스킬·일시정지'() {
    const { page, errors } = await open()
    await page.click('.start .go'); await page.click('[data-act=resume]')
    await page.keyboard.press('Digit1'); await until(page, 'w => w.units.some(u => u.side === 0)')
    await page.keyboard.press('Digit3'); await page.waitForFunction(() => /모자라요/.test(document.querySelector('.toast').textContent))
    const p = await sim(page, '(w, s) => s.screenOf(w.units.find(u => u.side === 0))')
    await page.mouse.move(p.x - 40, p.y - 40); await page.mouse.down(); await page.mouse.move(p.x + 40, p.y + 40, { steps: 3 }); await page.mouse.up()
    await until(page, '(w, s, sel) => sel.size === 1')
    const to = await sim(page, '(w, s) => s.project(13, 0, 21)')
    await page.mouse.click(to.x, to.y, { button: 'right' })
    await until(page, 'w => { const u = w.units.find(u => u.side === 0); return Math.hypot(u.pos.x - 13, u.pos.y - 21) < 0.6 }')
    await page.keyboard.press('KeyE')
    const at = await sim(page, '(w, s) => s.project(13, 0, 21)')
    await page.mouse.click(at.x, at.y)
    await until(page, 'w => w.players[0].sp === 15 && w.units.find(u => u.side === 0).pos.x < 10')
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
    const t = await sim(page, 'w => w.time')
    await page.waitForTimeout(500)
    assert.equal(await sim(page, 'w => w.time'), t)
    assert.match(await page.textContent('.veil'), /일시정지/)
    await page.keyboard.press('Escape'); await until(page, `w => w.time > ${t}`)
    await page.keyboard.press('Escape'); await page.click('[data-act=quit]'); await page.waitForSelector('.lab')
    assert.deepEqual(errors, [])
  },
}
let failed = 0
const only = process.argv[2] // 이름 일부를 주면 그 흐름만 돌린다
await Promise.all(Object.entries(flows).filter(([name]) => !only || name.includes(only)).map(async ([name, f]) => {
  const t = performance.now()
  try { await f(); console.log(`통과 ${name} (${((performance.now() - t) / 1000).toFixed(1)}초)`) } catch (e) { failed++; console.log(`실패 ${name}\n${e.stack}`) }
}))
await browser.close(); server.kill()
process.exit(failed ? 1 : 0)
