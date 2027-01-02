// 실제 브라우저에서 처음부터 끝까지 조작해 본다. 사용: npm run e2e [-- 이름 일부] (Playwright 필요)
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { STARTING_PARTS, UNLOCK_ORDER } from '../src/data/parts.ts'

const TOTAL = STARTING_PARTS.length + UNLOCK_ORDER.length

const load = () => { for (const from of [import.meta.url, 'file:///']) try { return createRequire(from)('playwright') } catch { /* 다음 위치 */ } throw new Error('playwright를 찾을 수 없어요. npm i -D playwright') }
const { chromium } = load()
const PORT = Number(process.env.PORT) || 5199, URL_ = `http://127.0.0.1:${PORT}/`
mkdirSync('shots', { recursive: true })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'], { stdio: 'ignore' })
for (let i = 0; ; i++) { try { await fetch(URL_); break } catch { if (i > 40) { server.kill(); throw new Error('개발 서버가 뜨지 않아요') }; await new Promise(r => setTimeout(r, 200)) } }
const browser = await chromium.launch()
const opener = opened => async (query = '', init) => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }), page = await ctx.newPage(), errors = []
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()))
  if (init) await page.addInitScript(init)
  await page.goto(URL_ + query); await page.waitForSelector('.home')
  opened.push(ctx)
  return { page, errors }
}
const sim = (page, f) => page.evaluate(`(() => { const { w, scene, selected } = window.__battle; return (${f})(w, scene, selected) })()`)
const until = (page, f) => page.waitForFunction(`(() => { const b = window.__battle; return b && (${f})(b.w, b.scene, b.selected) })()`, null, { timeout: 90000 }) // 여섯이 싸우는 맵은 느린 컴퓨터에서 1분쯤 걸린다

/** 부품을 골라 단다 */
const equip = async (page, ...ids) => { for (const id of ids) { await page.click(`[data-part=${id}]`); await page.click('[data-act=wear]') } }

const flows = {
  async '전체화면'(open) {
    const { page, errors } = await open(), full = () => page.evaluate(() => !!document.fullscreenElement), label = t => page.waitForFunction(t => document.querySelector('.full')?.textContent === t, t, { timeout: 5000 })
    await label('전체화면'); await page.click('.full')
    await label('전체화면 끄기'); assert.equal(await full(), true)
    await page.screenshot({ path: 'shots/full-lab.png' })
    // 전투로 넘어가도 그대로이고, 전투가 멈추지 않는다
    await page.click('.start .go'); await page.click('[data-act=resume]'); await page.click('.pausebtn')
    await label('전체화면 끄기'); assert.equal(await full(), true)
    await page.screenshot({ path: 'shots/full-battle.png' })
    await page.click('.full'); await label('전체화면'); assert.equal(await full(), false)
    // 버튼이 아니라 브라우저가 전체화면을 바꿔도 글자가 맞는다
    await page.click('.full'); await label('전체화면 끄기')
    await page.evaluate(() => document.exitFullscreen()); await label('전체화면')
    assert.deepEqual(errors, [])
  },
  async '전체화면을 막은 곳에서는 안내'(open) {
    const { page, errors } = await open('', () => { Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('막힘')) })
    await page.click('.full'); await page.waitForFunction(() => document.querySelector('.full').disabled)
    assert.match(await page.textContent('.full'), /쓸 수 없어요/)
    assert.deepEqual(errors, [])
  },
  async '조립 → 승리 → 크레딧 → 새로고침'(open) {
    const { page, errors } = await open('?speed=4&foeHp=150')
    await page.click('[data-slot="3"]')
    await page.waitForSelector('.lab'); assert.match(await page.textContent('.stats'), /골라 주세요/)
    assert.equal(await page.isDisabled('[data-act=wear]'), true)
    await page.click('[data-part=hopper]'); assert.match(await page.textContent('.stats'), /뛰어넘어요/)
    await page.click('[data-kind=body]'); await page.click('[data-part=watchtower]'); assert.match(await page.textContent('.stats'), /포탑/); await page.click('[data-kind=leg]')
    await equip(page, 'crab'); await page.click('[data-kind=body]'); await equip(page, 'sentry')
    await page.click('[data-kind=weapon]')
    await page.click('[data-part=drill]'); assert.match(await page.textContent('.stats'), /붙잡고/)
    await page.click('[data-part=mortar]'); assert.match(await page.textContent('.stats'), /맞지 않아요/)
    await equip(page, 'rapid')
    assert.match(await page.textContent('h1'), /4번 칸.*꽃게 보초/); assert.match(await page.textContent('[data-part=rapid]'), /장착 중/)
    await page.click('[data-act=fire]')
    await page.waitForSelector('.dmg', { state: 'attached' })
    await page.waitForFunction(() => /초당 \d+.*셋 합쳐 초당 \d+/.test(document.querySelector('.stats').textContent), null, { timeout: 40000 })
    assert.equal(await page.locator('.dmg').count(), 0)
    await page.screenshot({ path: 'shots/lab.png' })
    await page.click('[data-act=home]'); assert.match(await page.textContent('[data-slot="3"]'), /꽃게 보초/); await page.screenshot({ path: 'shots/home.png' })
    await page.click('[data-act=match]'); await page.click('[data-level=hard]'); await page.click('[data-act=done]'); assert.match(await page.textContent('.foecard'), /어려움/); await page.click('.start .go')
    assert.match(await page.textContent('.veil'), /어려움/)
    await page.waitForSelector('.veil'); await page.screenshot({ path: 'shots/start.png' })
    await page.click('[data-act=resume]')
    await sim(page, 'w => { w.players[0].baseHp = 1e6; w.players[1].flyReady = Infinity }') // 상대 기지는 도망가지 않고, 느린 컴퓨터에서 조작이 늦어도 지지 않게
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
    // 첫 부대가 전멸해도 끝나도록 유닛을 보태 계속 보낸다
    for (let i = 0; i < 20 && !(await page.locator('.result').count()); i++) {
      await page.waitForTimeout(3000)
      if (await sim(page, 'w => w.winner !== null').catch(() => true)) break
      await page.keyboard.press('Digit2'); await page.keyboard.press('Space'); await page.mouse.click(base.x, base.y + 20, { button: 'right' })
      await sim(page, 'w => { for (const u of w.units) if (u.side === 0) u.hp = 1e5 }').catch(() => {}) // 이기고 난 뒤를 보는 검사라, 어려운 상대에게 한 기씩 잃어 끝나지 않는 일을 막는다
    }
    await page.waitForSelector('.result', { timeout: 10000 })
    await page.screenshot({ path: 'shots/result.png' })
    const text = await page.textContent('.result')
    assert.match(text, /이겼어요/); assert.match(text, /크레딧 \+250/)
    await page.keyboard.press('Space')
    assert.equal(await page.locator('.result').count(), 1) // 전투 중 누르던 Space가 결과를 넘기지 않는다
    await page.click('.result .go'); await page.waitForTimeout(300)
    assert.equal(await page.locator('.home').count(), 1)
    assert.equal(await page.locator('.battle').count(), 0)
    await page.reload(); await page.waitForSelector('.home')
    assert.match(await page.textContent('.wins'), /보통 ☆.*어려움 ★/)
    assert.equal(await page.getAttribute('[data-level=hard]', 'aria-pressed'), 'true')
    assert.match(await page.textContent('header'), new RegExp(`12 / ${TOTAL}`)); assert.match(await page.textContent('header'), /크레딧 250/)
    assert.match(await page.textContent('[data-slot="3"]'), /꽃게 보초/)
    assert.deepEqual(errors, [])
  },
  async '상점에서 부품 사기'(open) {
    const { page, errors } = await open('', () => { if (!localStorage.getItem('mech-lab')) localStorage.setItem('mech-lab', JSON.stringify({ v: 1, owned: [], coins: 260, deck: [{ leg: 'biped', body: 'porter', weapon: 'twin' }] })) })
    await page.click('[data-slot="0"]'); await page.click('[data-part=wheel]')
    assert.match(await page.textContent('.stats'), /지금 · 두발이.*바꾸면 · 외바퀴/); await page.click('.act [data-act=shop]') // 잠긴 부품도 달아 보고 상점으로
    await page.waitForSelector('.shop'); assert.match(await page.textContent('.detail h2'), /외바퀴/); assert.match(await page.textContent('.title'), /외바퀴 장사/)
    assert.match(await page.textContent('.stats'), /조립하던 유닛에 달면/)
    await page.screenshot({ path: 'shots/shop.png' })
    await page.click('.detail [data-act=fire]'); await page.waitForSelector('.dmg', { state: 'attached' }) // 사기 전에 쏴 본다
    const price = Number((await page.textContent('[data-act=buy]')).match(/\d+/)[0])
    await page.click('[data-act=buy]'); await page.click('[data-act=no]'); assert.match(await page.textContent('.coins'), /260/)
    await page.click('[data-act=buy]'); await page.click('[data-act=yes]')
    assert.match(await page.textContent('.coins'), new RegExp(`크레딧 ${260 - price}$`)); assert.match(await page.textContent('[data-part=wheel]'), /보유/)
    await page.click('[data-kind=weapon]'); await page.click('[data-part=siege]'); assert.equal(await page.isDisabled('[data-act=buy]'), true); assert.match(await page.textContent('.act'), /모자라요/)
    await page.click('[data-kind=leg]'); await page.click('[data-part=wheel]'); await page.click('[data-act=wear]')
    await page.waitForSelector('.lab'); await equip(page, 'wheel'); await page.click('[data-act=home]'); assert.match(await page.textContent('[data-slot="0"]'), /외바퀴 장사/)
    await page.reload(); await page.waitForSelector('.home')
    assert.match(await page.textContent('header'), new RegExp(`크레딧 ${260 - price}`)); assert.match(await page.textContent('[data-slot="0"]'), /외바퀴 장사/)
    await page.click('[data-act=shop]'); await page.setViewportSize({ width: 1024, height: 680 })
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.screen header > *')].filter(b => b.getBoundingClientRect().right > innerWidth + 1 || b.getBoundingClientRect().height > 48).map(b => b.className)), [])
    await page.click('[data-act=back]'); await page.waitForSelector('.home')
    assert.deepEqual(errors, [])
  },
  async '기지 조립하고 싸우기'(open) {
    const { page, errors } = await open('', () => { if (!localStorage.getItem('mech-lab')) localStorage.setItem('mech-lab', JSON.stringify({ v: 1, owned: [], coins: 330, deck: [{ leg: 'biped', body: 'porter', weapon: 'twin' }] })) })
    await page.click('[data-act=lab]'); await page.click('[data-tab=base]')
    assert.match(await page.textContent('h1'), /내 기지/); assert.match(await page.textContent('[data-part=fort]'), /장착 중/)
    await page.click('[data-part=bastion]'); assert.match(await page.textContent('.stats'), /지금 · 요새.*4500.*바꾸면 · 방패 성채.*5625/)
    await page.screenshot({ path: 'shots/base-lab.png' })
    await page.click('[data-act=buy]'); await page.click('[data-act=no]'); assert.match(await page.textContent('.coins'), /330/)
    await page.click('[data-act=buy]'); await page.click('[data-act=yes]'); assert.match(await page.textContent('.coins'), /150/); await page.click('[data-act=wear]')
    await page.click('[data-kind=gear]'); await page.click('[data-part=barrier]'); assert.equal(await page.isDisabled('[data-act=buy]'), true); assert.match(await page.textContent('.act'), /모자라요/)
    await page.click('[data-kind=engine]'); await page.click('[data-part=anchor]'); assert.equal(await page.isDisabled('[data-act=fly]'), true)
    await page.click('[data-act=buy]'); await page.click('[data-act=yes]'); await page.click('[data-act=wear]')
    await page.click('[data-act=fire]'); assert.match(await page.textContent('.stats'), /쏘고 있어요/)
    await page.click('[data-tab=unit]'); assert.match(await page.textContent('h1'), /1번 칸/); await page.click('[data-act=home]')
    await page.reload(); await page.waitForSelector('.home'); await page.click('[data-act=shop]'); await page.click('[data-act=base]')
    assert.match(await page.textContent('[data-part=bastion]'), /장착 중/); await page.click('[data-act=home]')
    await page.click('.home .start .go'); await page.waitForSelector('.battle')
    assert.match(await page.textContent('.myhpn'), /^646\d/); assert.match(await page.textContent('.signal.move'), /이동 불가/)
    assert.deepEqual(errors, [])
  },
  async '능력치 비교와 시험 사격 멈춤'(open) {
    const { page, errors } = await open()
    await page.click('[data-slot="1"]'); await page.click('[data-part=crab]')
    assert.match(await page.textContent('.stats'), /지금 · 두발이.*체력460.*바꾸면 · 꽃게.*체력530 좋아져요/)
    assert.equal(await page.locator('[data-stat=watt] b.down').count(), 1)
    await page.click('[data-part=biped]'); assert.equal(await page.locator('.versus').count(), 0) // 지금 단 부품을 누르면 비교를 거둔다
    await page.click('[data-act=fire]'); await page.waitForSelector('.dmg', { state: 'attached' })
    await page.click('[data-part=crab]') // 쏘는 중에 부품을 고르면 바로 멈춘다
    assert.equal(await page.locator('.dmg').count(), 0)
    assert.doesNotMatch(await page.textContent('.stats'), /쏘고 있어요|초당/)
    await page.click('[data-act=fire]'); await page.waitForSelector('.dmg', { state: 'attached' })
    for (let i = 0; i < 3; i++) await page.click('[data-act=next]') // 빈 칸: 덜 고른 조합도 괜찮다
    assert.equal(await page.locator('.dmg').count(), 0); assert.match(await page.textContent('h1'), /5번 칸/)
    await page.click('[data-part=hopper]')
    assert.match(await page.textContent('.stats'), /골라 주세요/)
    await page.click('[data-act=home]'); assert.match(await page.textContent('[data-slot="1"]'), /두발이/) // 장착하지 않은 부품은 저장되지 않는다
    await page.click('[data-slot="0"]'); await page.click('[data-act=fire]'); await page.click('[data-act=home]'); await page.click('.start .go') // 쏘는 중에 나와서 전투로
    await page.waitForSelector('.battle'); await page.click('[data-act=quit]'); await page.waitForSelector('.home')
    await page.click('.volume button')
    await page.reload(); await page.waitForSelector('.home')
    assert.equal(await page.textContent('.volume button'), '소리 꺼짐')
    assert.deepEqual(errors, [])
  },
  async '저장이 깨져도 시작'(open) {
    const { page, errors } = await open('', () => localStorage.setItem('mech-lab', '{broken'))
    assert.match(await page.textContent('header'), new RegExp(`12 / ${TOTAL}`))
    assert.equal(await page.locator('.slot:has(.num)').count(), 3)
    await page.setViewportSize({ width: 1024, height: 680 })
    // 작은 창에서도 단추가 화면과 패널을 넘지 않는다
    const spill = () => page.evaluate(() => [...document.querySelectorAll('.screen button')].filter(b => { const r = b.getBoundingClientRect(), list = b.closest('.plist'), p = b.closest('.rail, .start, .act, .sheet, .deck')?.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || (!list && r.bottom > innerHeight + 1) || (p && (r.right > p.right + 1 || r.bottom > p.bottom + 1)) || b.scrollWidth > b.clientWidth + 1) }).map(b => b.textContent))
    assert.deepEqual(await spill(), [])
    for (const mode of ['siege', 'team', 'ffa', 'survival', 'special']) { await page.click('[data-act=match]'); await page.click(`[data-mode=${mode}]`); assert.deepEqual(await spill(), []); await page.keyboard.press('Escape') }
    assert.equal(await page.isVisible('.sheet'), false); await page.click('[data-act=match]'); await page.click('[data-mode=siege]'); await page.click('[data-act=done]')
    for (const i of [0, 1, 2]) {
      await page.click(`[data-slot="${i}"]`)
      for (const k of ['leg', 'body', 'weapon', 'support']) { await page.click(`[data-kind=${k}]`); assert.equal(await page.locator('.part img').count(), await page.locator('.part').count()); assert.deepEqual(await spill(), []) }
      await page.click('[data-act=clear]'); await page.click('[data-act=home]')
    }
    assert.equal(await page.isDisabled('.start .go'), true)
    assert.match(await page.textContent('.start'), /하나 이상/)
    assert.deepEqual(errors, [])
  },
  async '선택·이동·스킬·일시정지'(open) {
    const { page, errors } = await open()
    await page.click('.start .go'); await page.click('[data-act=resume]')
    await page.keyboard.press('Digit1'); await until(page, 'w => w.units.some(u => u.side === 0)')
    await page.keyboard.press('Digit3'); await page.waitForFunction(() => /예약했어요/.test(document.querySelector('.toast').textContent))
    await page.click('.make[data-slot="2"]', { button: 'right' }) // 예약이 소환에 쓸 와트를 먼저 가져가지 않게 취소한다
    const p = await sim(page, '(w, s) => s.screenOf(w.units.find(u => u.side === 0))')
    await page.mouse.move(p.x - 40, p.y - 40); await page.mouse.down(); await page.mouse.move(p.x + 40, p.y + 40, { steps: 3 }); await page.mouse.up()
    await until(page, '(w, s, sel) => sel.size === 1')
    const to = await sim(page, '(w, s) => s.project(13, 0, 19)')
    await page.mouse.click(to.x, to.y, { button: 'right' })
    await until(page, 'w => { const u = w.units.find(u => u.side === 0); return Math.hypot(u.pos.x - 13, u.pos.y - 19) < 0.6 }')
    await page.keyboard.press('KeyE')
    const at = await sim(page, '(w, s) => s.project(13, 0, 19)')
    await page.mouse.click(at.x, at.y)
    await until(page, 'w => w.players[0].sp === 15 && w.units.find(u => u.side === 0).pos.x < 10')
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
    const t = await sim(page, 'w => w.time')
    await page.waitForTimeout(500)
    assert.equal(await sim(page, 'w => w.time'), t)
    assert.match(await page.textContent('.veil'), /일시정지/)
    await page.keyboard.press('Escape'); await until(page, `w => w.time > ${t}`)
    await page.keyboard.press('Escape'); await page.click('[data-act=quit]'); await page.waitForSelector('.home')
    assert.deepEqual(errors, [])
  },
  async '팀전: 신호 → 승리 → 보상'(open) {
    const { page, errors } = await open('?speed=6&foeHp=60')
    await page.click('[data-act=match]'); await page.click('[data-mode=team]'); assert.equal(await page.locator('.seat').count(), 4)
    const mate = '동료'; assert.equal(await page.locator('.seat').nth(1).textContent(), mate)
    await page.screenshot({ path: 'shots/team-lab.png' }); await page.click('[data-act=done]'); assert.match(await page.textContent('.foecard'), /팀전 · 쉬움.*2 대 2/)
    await page.screenshot({ path: 'shots/team-home.png' })
    await page.click('.start .go'); assert.match(await page.textContent('.veil'), /팀전 · 쉬움/); assert.equal(await page.locator('.cmd').count(), 4)
    await page.click('[data-act=resume]'); await page.keyboard.press('Digit1'); await page.keyboard.press('Digit1')
    await page.click('.cmd[data-who="1"]'); await until(page, '(w, s) => s.focus.x > 55 && s.focus.z > 55') // 막대를 누르면 그 기지를 본다
    await page.keyboard.press('KeyF'); const m = await page.locator('.map canvas').boundingBox()
    await page.mouse.click(m.x + m.width * 0.86, m.y + m.height * 0.14) // 미니맵에 신호를 찍는다
    await until(page, 'w => w.signals.length === 1 && w.signals[0].at.x > 55 && w.signals[0].at.y < 15')
    await page.waitForFunction(n => [...document.querySelectorAll('.news')].some(x => x.textContent.startsWith(`${n}: `)), mate, { timeout: 5000 })
    await page.keyboard.press('KeyG'); await page.waitForFunction(() => /10초에 한 번/.test(document.querySelector('.toast').textContent)); assert.equal(await page.locator('.battle.aiming').count(), 0)
    await page.screenshot({ path: 'shots/team.png' })
    await until(page, 'w => w.units.filter(u => u.owner === 0).length >= 2')
    for (const i of [2, 3]) { // 동료가 걸어갈 때까지 기다리지 않고 내 유닛을 적 기지 앞에 세운다
      await sim(page, `w => { const b = w.map.bases[${i}]; for (const u of w.units) if (u.owner === 0) { u.hp = 1e6; u.pos = { x: b.x + b.face.x * 5, y: b.y + b.face.y * 5 }; u.order = { t: 'attack', target: ${-1 - i} } } }`)
      if (i === 2) await until(page, 'w => w.players[2].out')
    }
    await page.waitForSelector('.result', { timeout: 30000 }); await page.screenshot({ path: 'shots/team-result.png' })
    const text = await page.textContent('.result'); assert.match(text, /우리 팀이 이겼어요/); assert.match(text, /크레딧 \+190/); assert.equal(await page.locator('.crewlist .row').count(), 4)
    await page.click('.result .go'); await page.reload(); await page.waitForSelector('.home'); await page.click('[data-act=match]')
    assert.match(await page.textContent('.mapcard .stars'), /★☆☆☆/)
    assert.deepEqual(errors, [])
  },
  async '각개전투: 탈락 → 지켜보기 → 순위'(open) {
    const { page, errors } = await open('?speed=8')
    await page.click('[data-act=match]'); await page.click('[data-mode=ffa]'); await page.screenshot({ path: 'shots/ffa-lab.png' }); await page.click('[data-act=done]'); await page.click('.start .go'); await page.click('[data-act=resume]')
    assert.equal(await page.locator('[data-signal]').count(), 0) // 동료가 없으니 신호도 없다
    await sim(page, 'w => { w.players[0].baseHp = 1; w.players[0].hitBy[2] = 5; w.players[2].watt = 100 }'); await sim(page, 'w => { w.players[0].baseHp = 0; w.fires.push({ until: w.time + 1, from: 2, slot: 0, pos: { ...w.map.bases[0] } }) }')
    await page.waitForFunction(() => /4등으로 끝났어요/.test(document.querySelector('.veil')?.textContent ?? ''), null, { timeout: 20000 })
    await page.click('.veil [data-act=resume]'); assert.equal(await sim(page, '(w, s) => s.all'), true)
    assert.match(await page.textContent('.cmd[data-who="0"]'), /4등/)
    await page.keyboard.press('Digit1'); await page.waitForFunction(() => /기지가 없어서/.test(document.querySelector('.toast').textContent))
    await page.waitForTimeout(6000); await page.screenshot({ path: 'shots/ffa-watch.png' })
    await page.keyboard.press('Escape'); assert.match(await page.textContent('.veil'), /여기서 끝내기/); await page.click('[data-act=quit]')
    await page.waitForSelector('.result'); await page.screenshot({ path: 'shots/ffa-result.png' })
    assert.match(await page.textContent('.result'), /4등으로 끝났어요/)
    assert.deepEqual(errors, [])
  },
  async '발전소: 차지하기 → 빼앗기기'(open) {
    const { page, errors } = await open('?speed=4')
    await page.click('[data-act=match]'); await page.click('[data-mode=team]'); await page.click('[data-map=front]')
    assert.equal(await page.locator('.seat').count(), 6); assert.equal(await page.locator('.mapcard').count(), 3); await page.screenshot({ path: 'shots/front-lab.png' })
    assert.deepEqual(await page.evaluate(() => { const r = document.querySelector('.sheet.match').getBoundingClientRect(); return [...document.querySelectorAll('.sheet.match button, .seat')].filter(b => b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > r.right).map(b => b.textContent) }), [])
    await page.click('[data-act=done]'); await page.click('.start .go'); assert.match(await page.textContent('.veil'), /발전소에 지상 유닛을 5초/); await page.click('[data-act=resume]')
    assert.equal(await page.locator('.cmd').count(), 6); assert.equal(await page.locator('[data-plant]').count(), 3)
    await page.keyboard.press('Digit1'); await until(page, 'w => w.units.some(u => u.owner === 0)')
    await page.click('[data-plant="1"]'); await until(page, '(w, s) => Math.abs(s.focus.x - 52) < 2')
    await sim(page, 'w => { const u = w.units.find(u => u.owner === 0); u.hp = 1e6; u.pos = { x: 50, y: 28 }; u.path = []; u.order = { t: "hold" } }')
    await page.waitForFunction(() => [...document.querySelectorAll('.news')].some(x => /가운데 발전소를 차지했어요/.test(x.textContent)), null, { timeout: 20000 })
    await page.screenshot({ path: 'shots/front.png' }); assert.equal(await page.evaluate(() => document.querySelector('.feed').getBoundingClientRect().right <= document.querySelector('.top').getBoundingClientRect().left), true)
    await sim(page, 'w => { const u = w.units.find(u => u.owner === 0); u.owner = 3; u.side = 1 }')
    await page.waitForFunction(() => [...document.querySelectorAll('.news')].some(x => /가운데 발전소를 상대 팀에게 빼앗겼어요/.test(x.textContent)), null, { timeout: 20000 })
    assert.deepEqual(errors, [])
  },
  async '여섯이 싸우는 각개전투'(open) {
    const { page, errors } = await open('?speed=8')
    await page.click('[data-act=match]'); await page.click('[data-mode=ffa]'); await page.click('[data-map=factory]'); assert.equal(await page.locator('.seat').count(), 6); await page.screenshot({ path: 'shots/six-lab.png' })
    await page.click('[data-act=done]'); await page.screenshot({ path: 'shots/six-home.png' }); await page.click('.start .go'); await page.click('[data-act=resume]'); assert.equal(await page.locator('.cmd').count(), 6)
    await until(page, 'w => w.time > 60'); await page.click('[data-plant="0"]'); await page.waitForTimeout(300)
    await sim(page, '(w, s) => { s.all = true; s.distance = 34; w.players[0].baseHp = 1e6 }'); await until(page, 'w => w.time > 100'); await page.screenshot({ path: 'shots/six.png' })
    await sim(page, 'w => { w.players[0].baseHp = 0; w.fires.push({ until: w.time + 1, from: 2, slot: 0, pos: { ...w.map.bases[0] } }) }')
    await page.waitForFunction(() => /[1-6]등으로 끝났어요/.test(document.querySelector('.veil')?.textContent ?? ''), null, { timeout: 20000 }); await page.click('.veil [data-act=quit]')
    await page.waitForSelector('.result'); assert.equal(await page.locator('.crewlist .row').count(), 6); await page.screenshot({ path: 'shots/six-result.png' })
    assert.deepEqual(errors, [])
  },
  async '기지를 띄워 옮기기'(open) {
    const { page, errors } = await open()
    await page.click('.start .go'); await page.click('[data-act=resume]')
    const at = (x, y) => page.evaluate(([x, y]) => { const s = window.__battle.scene.project(x, 0, y); return [s.x, s.y] }, [x, y])
    // 기지를 눌러도, B를 눌러도 자리를 고르기 시작한다
    const base = await page.evaluate(() => { const { w, scene } = window.__battle, b = w.map.bases[0], s = scene.project(b.x, 1, b.y); return [s.x, s.y] })
    await page.mouse.click(...base); assert.equal(await page.locator('.battle.aiming').count(), 1)
    await page.keyboard.press('Escape'); await page.keyboard.press('KeyB'); assert.equal(await page.locator('.battle.aiming').count(), 1)
    await page.mouse.click(...await at(6, 17)); assert.match(await page.textContent('.toast'), /너무 가까워요/)
    assert.equal(await sim(page, 'w => w.players[0].flight === null'), true)
    await page.mouse.move(...await at(12, 18)); await page.waitForTimeout(300); await page.screenshot({ path: 'shots/fly-aim.png' })
    await page.mouse.click(...await at(12, 18)); await until(page, 'w => w.players[0].flight?.phase === "rise"')
    await page.keyboard.press('Digit1'); assert.match(await page.textContent('.toast'), /이동하는 동안/)
    await until(page, 'w => w.players[0].flight?.phase === "fly" && w.map.bases[0].x > 7'); assert.match(await page.textContent('.signal.move'), /비행 중/)
    assert.ok(await page.evaluate(() => window.__battle.scene.baseLift(0)) > 1.5); await page.screenshot({ path: 'shots/fly-air.png' })
    await until(page, 'w => !w.players[0].flight && w.map.bases[0].x === 12'); await page.waitForTimeout(400)
    assert.match(await page.textContent('.signal.move'), /기지 이동 · 4\d초/); assert.ok(await page.evaluate(() => window.__battle.scene.baseLift(0)) < 0.05)
    await page.keyboard.press('KeyB'); assert.match(await page.textContent('.toast'), /뒤에 다시 날 수 있어요/)
    await page.keyboard.press('Digit1'); await until(page, 'w => w.units.some(u => u.side === 0)'); await page.screenshot({ path: 'shots/fly-land.png' })
    assert.deepEqual(errors, [])
  },
  async '무한궤도로 구르고 도약하기'(open) {
    const { page, errors } = await open(), base = { hull: 'fort', gun: 'cannons', gear: 'minelayer' }
    const start = async engine => {
      await page.evaluate(b => localStorage.setItem('mech-lab', JSON.stringify({ v: 1, owned: [], baseOwned: ['tracks', 'leaper', 'minelayer'], base: b, coins: 0, deck: [{ leg: 'biped', body: 'porter', weapon: 'twin' }] })), { ...base, engine })
      await page.reload(); await page.click('.start .go'); await page.click('[data-act=resume]'); await page.keyboard.press('KeyB')
    }
    const at = (x, y) => page.evaluate(([x, y]) => { const s = window.__battle.scene.project(x, 0, y); return [s.x, s.y] }, [x, y])
    await start('tracks'); assert.match(await page.textContent('.toast'), /굴러갈 곳/)
    await page.mouse.click(...await at(12, 18)); await until(page, 'w => w.players[0].flight?.phase === "roll" && w.map.bases[0].x > 5'); assert.match(await page.textContent('.signal.move'), /굴러가는 중/)
    await sim(page, 'w => { w.players[0].watt = 1000 }'); await page.keyboard.press('Digit1'); await until(page, 'w => w.players[0].flight && w.units.some(u => u.side === 0)') // 구르는 동안에도 만든다
    await page.screenshot({ path: 'shots/roll.png' }); await until(page, 'w => !w.players[0].flight && w.map.bases[0].x === 12')
    await page.keyboard.press('KeyB'); assert.match(await page.textContent('.toast'), /뒤에 다시 굴러갈 수/); await until(page, 'w => w.mines.length > 0')
    await start('leaper'); assert.match(await page.textContent('.toast'), /9칸까지/)
    await page.mouse.click(...await at(12, 18)); await until(page, 'w => w.players[0].flight?.phase === "fly"'); await until(page, 'w => !w.players[0].flight && w.map.bases[0].x === 12')
    assert.deepEqual(errors, [])
  },
  async '첫 전투 연습과 새 조작'(open) {
    const { page, errors } = await open()
    assert.match(await page.textContent('.foecard'), /기지전 · 쉬움/)
    await page.click('.start .go'); await page.screenshot({ path: 'shots/first-brief.png' }); await page.click('[data-act=resume]')
    const step = n => page.waitForFunction(n => document.querySelector('.coach b')?.textContent === `연습 ${n} / 5`, n, { timeout: 20000 })
    const m = await page.locator('.map canvas').boundingBox(), onMap = (x, button = 'left') => page.mouse.click(m.x + m.width * x, m.y + m.height / 2, { button })
    await step(1); await page.keyboard.press('Digit1'); await step(2)
    await page.keyboard.press('Space'); await step(3)
    // 미니맵에 A로 명령하면 화면은 그대로 있다
    const at = await sim(page, '(w, s) => s.focus.x')
    await page.keyboard.press('KeyA'); await onMap(0.3); await step(4); assert.equal(await sim(page, '(w, s) => s.focus.x'), at)
    // 예약: 와트가 모자라면 쌓이고, 오른쪽 클릭으로 하나 지우고, 와트가 차면 차례로 나온다
    await sim(page, 'w => { w.players[0].watt = 0 }')
    for (const d of [2, 1, 1, 1, 1, 1]) await page.keyboard.press(`Digit${d}`)
    assert.match(await page.textContent('.toast'), /예약은 5기까지/)
    await page.waitForFunction(() => document.querySelector('.make[data-slot="0"] .booked').textContent === '4')
    await page.screenshot({ path: 'shots/booked.png' })
    await page.click('.make[data-slot="0"]', { button: 'right' }); await page.waitForFunction(() => document.querySelector('.make[data-slot="0"] .booked').textContent === '3')
    await sim(page, 'w => { w.players[0].watt = 1000 }'); await step(5)
    assert.equal(await sim(page, 'w => w.units.filter(u => u.owner === 0).length'), 5)
    assert.equal(await page.locator('.booked:visible').count(), 0)
    // 부대 번호
    await page.keyboard.press('Space'); await page.keyboard.press('Control+Digit2'); await page.waitForSelector('[data-group="2"]')
    await page.mouse.click(700, 250); assert.equal(await sim(page, '(w, s, sel) => sel.size'), 0)
    await page.keyboard.press('Shift+Digit2'); assert.equal(await sim(page, '(w, s, sel) => sel.size'), 5)
    await page.mouse.click(700, 250); await page.click('[data-group="2"]'); assert.equal(await sim(page, '(w, s, sel) => sel.size'), 5)
    await page.screenshot({ path: 'shots/squad.png' })
    // 미니맵 오른쪽 클릭: 땅이면 이동, 적 기지면 공격
    await onMap(0.5, 'right'); await until(page, 'w => w.units.filter(u => u.owner === 0).every(u => u.order.t === "move")')
    await onMap(44 / 48, 'right'); await until(page, 'w => w.units.filter(u => u.owner === 0).every(u => u.order.t === "attack" && u.order.target === -2)')
    await page.waitForFunction(() => document.querySelector('.coach').hidden)
    // 마친 연습은 다시 나오지 않는다
    await page.keyboard.press('Escape'); await page.click('[data-act=quit]'); await page.reload(); await page.click('.start .go'); await page.click('[data-act=resume]')
    await until(page, 'w => w.time > 0.3'); assert.equal(await page.isVisible('.coach'), false)
    assert.deepEqual(errors, [])
  },
  async '전투 화면 크기와 메뉴'(open) {
    const { page, errors } = await open()
    await page.click('.start .go'); await page.click('[data-act=resume]')
    // 소리와 전체화면은 일시정지 메뉴에만 있다
    assert.equal(await page.locator('.battle .volume').count(), 0)
    // 생산 카드는 그림으로 보이고, 올리면 설명이 나온다
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.make[data-slot] img')].filter(i => i.complete && i.naturalWidth > 0).length), await page.locator('.make[data-slot]').count())
    await sim(page, 'w => { w.players[0].watt = 1000 }'); await page.waitForSelector('.make.ready')
    assert.equal(await page.isVisible('.tip'), false); await page.hover('.make[data-slot="2"]')
    assert.match(await page.textContent('.tip:visible'), /체력 \d+ · 공격 \d+ · 사거리/); await page.screenshot({ path: 'shots/card-tip.png' })
    await page.mouse.move(640, 250); assert.equal(await page.isVisible('.tip'), false)
    // 와트가 모자란 만큼 위쪽이 가려진다
    await page.evaluate(() => { const { w } = window.__battle; setInterval(() => { w.players[0].watt = 0 }, 5) })
    await page.waitForFunction(() => parseFloat(document.querySelector('.make .fill').style.height) > 90)
    await page.click('.pausebtn'); assert.equal(await page.locator('.veil .volume input').count(), 1); assert.equal(await page.locator('.veil .full').count(), 1)
    // 어느 크기, 어느 화면에서도 칸이 화면을 넘거나 서로 겹치지 않는다
    const wide = () => page.evaluate(() => document.querySelector('.build').getBoundingClientRect().height)
    const bad = () => page.evaluate(() => {
      const box = [...document.querySelectorAll('.top, .pausebtn, .hud > *, .signal, .make, .skill')].map(e => [e, e.getBoundingClientRect()]), hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1
      const out = box.filter(([, r]) => r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1).map(([e]) => `넘침 ${e.className}`)
      const cut = [...document.querySelectorAll('.skill > *, .signal, .make > span')].filter(e => e.scrollWidth > e.clientWidth + 1 || (e.matches('.signal') && e.getBoundingClientRect().right > document.querySelector('.map').getBoundingClientRect().right + 1)).map(e => `잘림 ${e.textContent}`)
      for (const [i, [a, r]] of box.entries()) for (const [b, q] of box.slice(i + 1)) if (!a.contains(b) && !b.contains(a) && hit(r, q)) out.push(`겹침 ${a.className} / ${b.className}`)
      return [...out, ...cut]
    })
    for (const [w, h] of [[1280, 720], [1070, 700], [844, 390], [667, 375], [1920, 1080]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(300)
      for (const s of ['small', 'large']) { await page.click(`[data-size=${s}]`); await page.waitForTimeout(60); assert.deepEqual(await bad(), [], `${w}x${h} ${s}`) }
      const big = await wide(); await page.click('[data-size=small]'); assert.ok(await wide() < big, `${w}x${h}: 작게가 더 작아야 한다`)
      const sheet = await page.evaluate(() => { const r = document.querySelector('.veil .sheet').getBoundingClientRect(); return [r.left >= 0, r.top >= 0, r.right <= innerWidth, r.bottom <= innerHeight] }); assert.deepEqual(sheet, [true, true, true, true])
    }
    // 메뉴가 연습 안내보다 위에 있다
    assert.equal(await page.evaluate(() => { const r = document.querySelector('.coach').getBoundingClientRect(); return !!document.elementFromPoint(r.left + 20, r.top + 20).closest('.veil') }), true)
    await page.setViewportSize({ width: 1280, height: 720 }); await page.click('[data-size=large]'); await page.screenshot({ path: 'shots/pause-menu.png' })
    // 커진 화면에서도 미니맵을 누른 자리로 간다
    await page.click('[data-act=resume]'); const m = await page.locator('.map canvas').boundingBox(); await page.mouse.click(m.x + m.width * 0.75, m.y + m.height / 2)
    const f = await sim(page, '(w, s) => s.focus.x / w.map.width'); assert.ok(Math.abs(f - 0.75) < 0.03, `미니맵 ${f}`)
    // 고른 크기는 다음에도 남는다. 신호 단추가 더 있는 팀전도 작은 화면에 들어간다
    await page.reload(); await page.click('[data-act=match]'); await page.click('[data-mode=team]'); await page.click('[data-act=done]'); await page.setViewportSize({ width: 844, height: 390 }); await page.click('.start .go'); await page.click('[data-act=resume]'); await page.click('.pausebtn')
    assert.equal(await page.getAttribute('[data-size=large]', 'aria-pressed'), 'true')
    await page.waitForTimeout(300); assert.deepEqual(await bad(), []); assert.ok(await page.evaluate(() => { const s = document.querySelector('.veil .sheet'); return s.scrollHeight <= s.clientHeight + 1 }), '일시정지 메뉴가 한 화면에 들어가야 한다'); await page.screenshot({ path: 'shots/phone-team.png' })
    assert.deepEqual(errors, [])
  },
  async '잘못된 조작에 안내'(open) {
    const { page, errors } = await open()
    await page.click('.start .go'); await page.click('[data-act=resume]')
    await page.keyboard.press('KeyR'); await page.mouse.click(640, 300)
    assert.match(await page.textContent('.toast'), /적이 없어요/)
    assert.equal(await page.locator('.battle.aiming').count(), 1) // 다시 찍을 수 있게 조준을 유지한다
    await page.keyboard.press('Escape'); assert.equal(await page.locator('.battle.aiming').count(), 0)
    // 끌다가 오른쪽 버튼을 함께 눌러도 왼쪽을 떼면 선택이 끝난다
    await page.keyboard.press('Digit1'); await until(page, 'w => w.units.length > 0')
    await page.mouse.move(150, 120); await page.mouse.down(); await page.mouse.move(700, 560, { steps: 3 })
    await page.mouse.down({ button: 'right' }); await page.mouse.up(); await page.waitForTimeout(100)
    assert.equal(await sim(page, '(w, s, sel) => sel.size'), 1)
    await page.mouse.up({ button: 'right' })
    // Esc를 누르고 있어도 한 번만 멈춘다
    for (let i = 0; i < 6; i++) { await page.keyboard.down('Escape'); assert.equal(await page.locator('.veil').count(), 1) }
    await page.keyboard.up('Escape')
    assert.deepEqual(errors, [])
  },
  async '저장할 수 없으면 알림'(open) {
    const { page, errors } = await open('?speed=4&foeHp=1', () => { Storage.prototype.setItem = () => { throw new Error('full') } })
    assert.match(await page.textContent('header'), /저장할 수 없어/)
    await page.click('.start .go'); await page.click('[data-act=resume]')
    await page.evaluate(() => { window.__battle.w.players[1].baseHp = 0 })
    await page.keyboard.press('Digit1')
    await page.evaluate(() => { const { w } = window.__battle; w.winner = 0 })
    await page.waitForSelector('.result'); assert.match(await page.textContent('.result'), /저장할 수 없어/)
    assert.deepEqual(errors, [])
  },
  async '화면을 오가도 메모리가 쌓이지 않음'(open) {
    const { page, errors } = await open(), cdp = await page.context().newCDPSession(page)
    const measure = async () => {
      await cdp.send('HeapProfiler.collectGarbage')
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]))
      return { nodes: m.Nodes, listeners: m.JSEventListeners, heapMB: m.JSHeapUsedSize / 1e6 }
    }
    // 검사 도구가 요소를 붙잡아 결과를 흐리지 않도록 페이지 안에서 누른다
    const trip = () => cdp.send('Runtime.evaluate', { awaitPromise: true, expression: `(async () => {
      const click = q => document.querySelector(q).click(), wait = ms => new Promise(r => setTimeout(r, ms)), key = code => dispatchEvent(new KeyboardEvent('keydown', { code }))
      click('[data-slot]'); await wait(80); click('[data-act=home]'); await wait(50); click('.start .go'); await wait(100); click('[data-act=resume]'); await wait(50); key('Digit1'); await wait(300)
      key('Escape'); await wait(50); click('[data-act=quit]'); await wait(150)
    })()` })
    await cdp.send('Performance.enable')
    for (let i = 0; i < 2; i++) await trip()
    const a = await measure()
    for (let i = 0; i < 5; i++) await trip()
    const b = await measure()
    console.log('  왕복 2회 뒤', a, '7회 뒤', b)
    assert.ok(b.nodes - a.nodes < 100 && b.listeners - a.listeners < 10, '화면 요소가 계속 쌓여요')
    assert.deepEqual(errors, [])
  },
  async '버티기 기록이 남음'(open) {
    const { page, errors } = await open('?speed=4')
    await page.click('[data-act=match]'); await page.click('[data-mode=survival]'); await page.click('[data-level=easy]'); await page.click('[data-act=done]')
    await page.click('.start .go'); await page.waitForSelector('.veil'); assert.match(await page.textContent('.veil'), /버티기 · 쉬움/)
    await page.click('[data-act=resume]')
    assert.match(await page.textContent('.waves'), /다음 \d+초 뒤/)
    await page.keyboard.press('Digit1'); await page.keyboard.press('Digit1')
    await until(page, 'w => w.survival.cleared >= 1')
    await page.keyboard.press('Escape'); await page.click('[data-act=quit]') // 그만둬도 기록된다
    await page.waitForSelector('.result'); assert.match(await page.textContent('.result'), /막아 냈어요.*새 최고 기록/s)
    await page.click('.result .go'); await page.reload(); await page.waitForSelector('.home')
    assert.match(await page.textContent('.bests'), /쉬움 [1-9]\d*번/)
    assert.deepEqual(errors, [])
  },
  async '특별 규칙'(open) {
    const { page, errors } = await open('?speed=4&foeHp=30')
    await page.click('[data-act=match]'); await page.click('[data-mode=special]')
    assert.equal(await page.isDisabled('[data-rule=sky]'), true)
    await page.click('[data-rule=noskill]'); await page.click('[data-level=easy]'); await page.click('[data-act=done]')
    await page.click('.start .go'); assert.match(await page.textContent('.veil'), /스킬 없음/); await page.click('[data-act=resume]')
    await page.keyboard.press('KeyQ'); assert.match(await page.textContent('.toast'), /스킬을 쓸 수 없어요/)
    await page.keyboard.press('Digit1'); await page.keyboard.press('Digit1'); await until(page, 'w => w.units.filter(u => u.side === 0).length >= 2')
    await page.evaluate(() => { for (const u of window.__battle.w.units) if (u.side === 0) { u.pos = { x: 38, y: 16 }; u.order = { t: 'attack', target: -2 } } })
    await page.waitForSelector('.result', { timeout: 30000 }); assert.match(await page.textContent('.result'), /이겼어요.*이 규칙에서 처음/s)
    await page.click('.result .go'); assert.match(await page.textContent('[data-rule=noskill]'), /★/)
    assert.deepEqual(errors, [])
  },
}
let failed = 0
const todo = Object.entries(flows).filter(([n]) => n.includes(process.argv[2] ?? ''))
const one = async ([name, f]) => {
  const t = performance.now(), opened = []
  try { await f(opener(opened)); console.log(`통과 ${name} (${((performance.now() - t) / 1000).toFixed(1)}초)`) } catch (e) { failed++; console.log(`실패 ${name}\n${e.stack}`) }
  // 끝난 화면이 계속 그려지면 남은 검사가 굶는다
  for (const c of opened) await c.close()
}
// 동시에 많이 띄우면 화면이 느려져 결과가 흔들린다
await Promise.all([0, 1].map(async () => { while (todo.length) await one(todo.shift()) }))
await browser.close(); server.kill()
process.exit(failed ? 1 : 0)
