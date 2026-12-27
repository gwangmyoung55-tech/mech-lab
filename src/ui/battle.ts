import { ENEMIES } from '../data/enemies.ts'
import { LEVELS, MODES, RULES, type Match } from '../data/modes.ts'
import { TRAITS, WEAPONS } from '../data/parts.ts'
import { BattleScene } from '../render/battleScene.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { createMatch } from '../sim/match.ts'
import { costProblem, SKILLS, skillProblem } from '../sim/skills.ts'
import { commanded } from '../sim/bodies.ts'
import { isVisible, spotted, visibleEnemies } from '../sim/vision.ts'
import {
  baseId, hasBase, SP_LIMIT, step, WATT_MAX,
  type Command, type Order, type SkillId, type Unit, type Vec, type World , unitsUsed } from '../sim/world.ts'
import { hear, type Sound } from '../sound.ts'
import { playEvents } from './battleSound.ts'
import { roleOf } from './labels.ts'
import { advance } from './loop.ts'
import { mountFullscreen } from './fullscreen.ts'
import { mountVolume } from './volume.ts'

const SKILL_KEYS: [string, SkillId][] = [['Q', 'charge'], ['W', 'refund'], ['E', 'recall'], ['R', 'root']]
type Aim = 'attackMove' | 'recall' | 'root'
const ME = 0, FOE = 1
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export type BattleOptions = { speed: number; foeHp?: number }

export function mountBattle(root: HTMLElement, deck: (Build | null)[], match: Match, sound: Sound, onEnd: (w: World) => void, onQuit: () => void, opt: BattleOptions = { speed: 1 }): () => void {
  const foe = ENEMIES[match.enemy], level = LEVELS[match.level]
  const { w, foe: rival } = createMatch(match, deck.map(b => b && { ...b }), (Math.random() * 2 ** 31) | 0)
  const rule = match.mode === 'special' ? RULES[match.rule] : null
  const usable = (b: Build | null): b is Build => { const r = b && assemble(b); return !!r && r.ok && (!w.rules.airOnly || r.stats.air) }
  const decks = w.players.map(p => p.deck), cap = w.rules.unitCap
  if (opt.foeHp) w.players[FOE].baseHp = opt.foeHp
  const [myFull, foeFull] = w.players.map(p => p.baseHp)
  root.innerHTML = `<div class="battle"><canvas class="overlay"></canvas>
    <div class="top num"><div><div class="hp"><span>내 기지</span><b class="myhpn"></b></div><div class="bar"><i class="myhp"></i></div></div><div class="time"><span class="clock"></span><span class="lv">${level.name}${rule ? ` · ${rule.name}` : ''}</span></div>
      ${w.survival ? '<div class="foehp waves"><b></b><span></span></div>' : `<div class="foehp"><div class="hp"><b class="foehpn"></b><span>${foe.name} 기지</span></div><div class="bar"><i class="foehpi"></i></div></div>`}</div>
    <button class="pausebtn" data-act="pause">일시정지</button><div class="vol"></div><div class="toast" role="status"></div>
    <div class="hud num"><div class="map"><canvas width="384" height="256" aria-label="미니맵"></canvas></div>
      <div class="build"><div class="watt"><b>와트</b><div class="bar"><i></i></div><span></span></div><div class="deck"></div></div>
      <div class="skills"><div class="sp"><span></span><span class="sel"></span></div><div class="grid"></div></div></div></div>`
  const el = root.querySelector<HTMLElement>('.battle')!, $ = <T extends HTMLElement = HTMLElement>(q: string) => el.querySelector<T>(q)!
  let scene: BattleScene
  try { scene = new BattleScene(el, w, ME) } catch {
    el.innerHTML = '<div class="veil"><div class="sheet"><h2>전투 화면을 띄울 수 없어요</h2><p>이 브라우저에서 3D 그래픽(WebGL)을 쓸 수 없어요. 하드웨어 가속을 켠 뒤 다시 시도해 주세요.</p><div class="actions"><button class="go">격납고로</button></div></div></div>'
    $('.go').onclick = onQuit
    return () => { root.innerHTML = '' }
  }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))
  scene.onBlast = (weapon, p) => { if (isVisible(w, ME, p)) sound.play(weapon === 'frost' ? 'freeze' : weapon === 'siege' ? 'blast-big' : 'blast-small', hear(p, { x: scene.focus.x, y: scene.focus.z }, scene.distance)) }
  const overlay = $<HTMLCanvasElement>('.overlay'), og = overlay.getContext('2d')!, mini = $<HTMLCanvasElement>('.map canvas'), mg = mini.getContext('2d')!
  const costs = decks[0].map(b => { const r = b && assemble(b); return r?.ok ? r.stats.watt : 0 })
  $('.build .deck').innerHTML = decks[0].map((b, i) => b
    ? `<button class="make" data-slot="${i}"><span><kbd>${i + 1}</kbd>${roleOf(b)}</span><b>${WEAPONS[b.weapon].name}</b><span>와트 ${costs[i]}</span><i class="fill"></i></button>`
    : `<button class="make" disabled><span>${i + 1}</span><b>빈 칸</b><span>&nbsp;</span></button>`).join('')
  $('.skills .grid').innerHTML = SKILL_KEYS.map(([k, id]) => `<button class="skill" data-skill="${id}" title="${SKILLS[id].desc}"><span><kbd>${k}</kbd></span><b>${SKILLS[id].name}</b><span>${SKILLS[id].watt ? `와트 ${SKILLS[id].watt}` : '와트 0'}</span><span>SP ${SKILLS[id].sp}</span></button>`).join('')

  const selected = new Set<number>(), keys = new Set<string>()
  let queue: Command[] = [], paused = true, started = false, over = false, acc = 0, last = performance.now(), raf = 0
  let aim: Aim | null = null, mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false }, drag: { x: number; y: number } | null = null
  let toastTimer = 0, endTimer = 0, hudAt = 0, warnedAt = -99, waveSeen = 0, baseHpSeen = myFull, lastClick = { t: 0, slot: -1 }

  const mine = (): Unit[] => w.units.filter(u => u.side === ME && commanded(u))
  const used = (): number => Math.ceil(unitsUsed(w, ME))
  /** 고물상이 주운 와트. 머리 위로 떠오른다 */
  let gains: { text: string; at: Vec; since: number }[] = []
  const chosen = (): Unit[] => mine().filter(u => selected.has(u.id))
  const toast = (s: string) => {
    const t = $('.toast'); t.textContent = s; t.classList.add('on')
    clearTimeout(toastTimer); toastTimer = window.setTimeout(() => t.classList.remove('on'), 1800)
  }
  const deny = (s: string) => { toast(s); sound.play('denied') }
  const setAim = (a: Aim | null) => {
    aim = a; el.classList.toggle('aiming', !!a)
    for (const b of el.querySelectorAll<HTMLElement>('.skill')) b.setAttribute('aria-pressed', String(b.dataset.skill === a))
    if (!a) scene.setAim(null, 1, true)
  }
  const order = (o: Order) => { const us = chosen(); if (us.length) queue.push({ t: 'order', units: us.map(u => u.id), order: o }) }

  const produce = (slot: number) => {
    const b = decks[0][slot]
    if (!b) return
    if (!usable(b)) return deny('이번 규칙에서는 공중 유닛만 만들 수 있어요.')
    if (used() >= cap) return deny(`유닛은 ${cap}기까지 만들 수 있어요.`)
    if (w.players[ME].watt < costs[slot]) return deny('와트가 모자라요.')
    queue.push({ t: 'produce', slot }); sound.play('produce')
  }
  /** 쓸 수 없으면 이유를 보여 주고 false */
  const cast = (cmd: Extract<Command, { t: 'skill' }>): boolean => {
    const why = skillProblem(w, ME, cmd)
    if (why) deny(why); else queue.push(cmd)
    return !why
  }
  const skill = (id: SkillId) => {
    const why = costProblem(w, ME, id)
    if (why) deny(why)
    else if (id === 'recall' || id === 'root') setAim(aim === id ? null : id)
    else cast({ t: 'skill', skill: id, units: [...selected] })
  }

  const veil = (html: string) => { el.querySelector('.veil')?.remove(); el.insertAdjacentHTML('beforeend', `<div class="veil"><div class="sheet">${html}</div></div>`); $('.veil .go').focus() }
  const HELP = `<div class="keys"><span><kbd>1–6</kbd>유닛 생산</span><span><kbd>왼쪽 드래그</kbd>유닛 선택</span><span><kbd>오른쪽 클릭</kbd>이동 · 적 공격</span><span><kbd>A</kbd>누르고 클릭: 싸우며 전진</span>
    <span><kbd>H</kbd>멈춰서 쏘기</span><span><kbd>Space</kbd>모든 유닛 선택</span><span><kbd>Q W E R</kbd>스킬</span><span><kbd>방향키 · 휠</kbd>화면 이동 · 확대</span></div>`
  const pause = () => {
    if (paused || over) return
    paused = true; keys.clear(); drag = null; setAim(null)
    veil(`<h2>일시정지</h2>${HELP}<div class="actions"><button class="go" data-act="resume">계속하기</button><button data-act="quit">${w.survival ? '여기서 끝내기' : '포기하고 격납고로'}</button></div>`)
  }
  const resume = () => { paused = false; started = true; acc = 0; last = performance.now(); el.querySelector('.veil')?.remove(); (document.activeElement as HTMLElement | null)?.blur() }
  const brief = w.survival
    ? `<h2>버티기 · ${level.name}</h2><p>${MODES.survival.desc}</p><p>적은 동쪽, 북쪽, 남쪽에서 와요. 어디서 오는지는 화면 위에 미리 나와요. 하나 막을 때마다 와트 100을 받아요.</p>`
    : `<h2>상대: ${foe.name} · ${level.name}</h2>${rule ? `<p><b>특별 규칙: ${rule.name}.</b> ${rule.desc}</p>` : ''}<p>${foe.intro} ${foe.tip}</p><p>${level.desc}</p><p>상대 기지는 맵 오른쪽 끝에 있어요. 먼저 부수면 이깁니다.</p>`
  veil(`${brief}${HELP}<div class="actions"><button class="go" data-act="resume">시작</button><button data-act="quit">격납고로</button></div>`)

  // 마우스
  const at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const pick = (list: Unit[], p: { x: number; y: number }, r = 30): Unit | null => {
    let best: Unit | null = null, bd = r
    for (const u of list) { const s = scene.screenOf(u), d = Math.hypot(s.x - p.x, s.y - p.y); if (!s.behind && d < bd) { best = u; bd = d } }
    return best
  }
  const onFoeBase = (g: Vec | null): boolean => !!g && hasBase(w, FOE) && Math.hypot(g.x - w.map.bases[FOE].x, g.y - w.map.bases[FOE].y) < 2.6
  const down = (e: PointerEvent) => {
    if (paused || over) return
    const p = at(e), g = scene.groundAt(p.x, p.y)
    if (e.button === 0) {
      if (aim && g) {
        if (aim === 'attackMove') order({ t: 'attackMove', to: g })
        else if (!cast({ t: 'skill', skill: aim, at: g })) return // 조준을 유지해 다시 찍게 한다
        setAim(null)
      } else { drag = p; scene.canvas.setPointerCapture(e.pointerId) }
    } else if (e.button === 2) {
      if (aim) return setAim(null)
      const us = chosen()
      if (!us.length || !g) return
      const target = pick(visibleEnemies(w, ME), p)
      if (target) {
        if (!us.some(u => (target.stats.air ? u.stats.hitsAir : u.stats.hitsGround))) return toast(target.stats.air ? '선택한 유닛은 공중을 공격할 수 없어요.' : '선택한 유닛은 지상을 공격할 수 없어요.')
        order({ t: 'attack', target: target.id })
      } else if (onFoeBase(g)) {
        if (!us.some(u => u.stats.hitsGround)) return toast('선택한 유닛은 지상을 공격할 수 없어요.')
        order({ t: 'attack', target: baseId(FOE) })
      } else order({ t: 'move', to: g })
    }
  }
  // 다른 버튼도 눌린 채 왼쪽을 떼면 pointerup 대신 pointermove가 온다.
  const move = (e: PointerEvent) => { mouse = { ...at(e), inside: true }; if (drag && !(e.buttons & 1)) up(e) }
  const cancel = () => { drag = null }
  const up = (e: PointerEvent) => {
    if (!drag || e.buttons & 1) return
    const a = drag, b = at(e); drag = null
    if (!e.shiftKey) selected.clear()
    if (Math.hypot(a.x - b.x, a.y - b.y) < 6) {
      const u = pick(mine(), b), now = performance.now()
      if (!u) return
      if (now - lastClick.t < 350 && lastClick.slot === u.slot) for (const v of mine()) { if (v.slot === u.slot) selected.add(v.id) }
      else selected.add(u.id)
      lastClick = { t: now, slot: u.slot }
    } else {
      const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)], [y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)]
      for (const u of mine()) { const s = scene.screenOf(u); if (s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1) selected.add(u.id) }
    }
  }
  const wheel = (e: WheelEvent) => { e.preventDefault(); scene.distance = Math.max(11, Math.min(36, scene.distance * Math.exp(e.deltaY * 0.001))) }
  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    if (d.act === 'resume') return resume()
    // 버티기는 그만둬도 막아 낸 만큼 기록한다.
    if (d.act === 'quit') return w.survival && started ? onEnd(w) : onQuit()
    if (d.act === 'pause') return pause()
    b.blur()
    if (paused || over) return
    if (d.slot) produce(Number(d.slot)); else if (d.skill) skill(d.skill as SkillId)
  }
  const miniMove = (e: PointerEvent) => {
    if (!(e.buttons & 1)) return
    const r = mini.getBoundingClientRect()
    scene.focus.set(((e.clientX - r.left) / r.width) * w.map.width, 0, ((e.clientY - r.top) / r.height) * w.map.height)
  }
  // 한글 입력 상태에서도 되도록 글자가 아니라 키 위치(code)를 본다.
  const keydown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    if (e.code === 'Escape') {
      if (e.repeat) return
      if (aim) setAim(null); else if (paused) { if (started) resume() } else pause()
      return
    }
    if (paused || over) return
    if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault()
    keys.add(e.code)
    if (e.repeat) return
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code), sk = SKILL_KEYS.find(([k]) => e.code === `Key${k}`)
    if (digit) produce(Number(digit[1]) - 1)
    else if (sk) skill(sk[1])
    else if (e.code === 'KeyA') { if (chosen().length) setAim('attackMove'); else toast('유닛을 먼저 선택하세요.') }
    else if (e.code === 'KeyH') order({ t: 'hold' })
    else if (e.code === 'Space') for (const u of mine()) selected.add(u.id)
  }
  const keyup = (e: KeyboardEvent) => { keys.delete(e.code) }
  const blur = () => { keys.clear(); mouse.inside = false }
  const hidden = () => { if (document.hidden) pause() }
  const leave = () => { mouse.inside = false }
  const menu = (e: Event) => e.preventDefault()
  scene.canvas.addEventListener('pointerdown', down); scene.canvas.addEventListener('pointerup', up); scene.canvas.addEventListener('pointercancel', cancel); scene.canvas.addEventListener('wheel', wheel, { passive: false })
  mini.addEventListener('pointerdown', miniMove); mini.addEventListener('pointermove', miniMove)
  el.addEventListener('pointermove', move); el.addEventListener('click', click); el.addEventListener('contextmenu', menu)
  addEventListener('keydown', keydown); addEventListener('keyup', keyup); addEventListener('blur', blur)
  document.addEventListener('visibilitychange', hidden); document.documentElement.addEventListener('pointerleave', leave)
  const fit = new ResizeObserver(() => {
    scene.resize()
    const r = Math.min(2, devicePixelRatio)
    overlay.width = el.clientWidth * r; overlay.height = el.clientHeight * r; og.setTransform(r, 0, 0, r, 0, 0)
  })
  fit.observe(el)

  const scroll = (dt: number) => {
    const v = scene.distance * 0.85 * dt, edge = 10, m = mouse.inside && !drag
    const x = Number(keys.has('ArrowRight') || (m && mouse.x > el.clientWidth - edge)) - Number(keys.has('ArrowLeft') || (m && mouse.x < edge))
    const y = Number(keys.has('ArrowDown') || (m && mouse.y > el.clientHeight - edge)) - Number(keys.has('ArrowUp') || (m && mouse.y < edge))
    scene.focus.x += x * v; scene.focus.z += y * v
  }
  const drawOverlay = () => {
    og.clearRect(0, 0, el.clientWidth, el.clientHeight)
    for (const u of w.units) {
      if (u.side === FOE && !spotted(w, ME, u)) continue
      if (!u.boss && u.hp >= u.stats.hp && !u.ward && u.jar >= u.stats.shield && !selected.has(u.id)) continue
      const s = scene.screenOf(u, u.boss ? 2.2 : 1)
      if (s.behind) continue
      const width = u.boss ? 78 : u.hive === null ? 34 : 18, k = Math.max(0, u.hp / u.stats.hp)
      og.fillStyle = 'rgba(34,48,43,.75)'; og.fillRect(s.x - width / 2 - 1, s.y - 1, width + 2, 6)
      og.fillStyle = u.side === ME ? '#6fb0f2' : '#f0836d'; og.fillRect(s.x - width / 2, s.y, width * k, 4)
      if (u.stats.shield) { og.fillStyle = 'rgba(34,48,43,.75)'; og.fillRect(s.x - width / 2 - 1, s.y - 5, width + 2, 4); og.fillStyle = '#5fd4e8'; og.fillRect(s.x - width / 2, s.y - 4, width * (u.jar / u.stats.shield), 3) }
      if (u.ward) { og.fillStyle = '#a9f0ff'; og.fillRect(s.x - width / 2, s.y - (u.stats.shield ? 8 : 4), width * (u.ward / TRAITS.ward), 3) }
    }
    gains = gains.filter(g => w.time - g.since < 1.2)
    og.font = '800 17px system-ui, sans-serif'; og.textAlign = 'center'; og.lineWidth = 4; og.lineJoin = 'round'
    for (const g of gains) {
      const k = (w.time - g.since) / 1.2, s = scene.project(g.at.x, 1.7 + k * 0.9, g.at.y)
      if (s.behind) continue
      og.globalAlpha = Math.min(1, (1 - k) * 2.5); og.strokeStyle = 'rgba(20,26,32,.85)'; og.strokeText(g.text, s.x, s.y); og.fillStyle = '#ffc65c'; og.fillText(g.text, s.x, s.y); og.globalAlpha = 1
    }
    if (drag) {
      og.strokeStyle = '#fff'; og.lineWidth = 1.5; og.fillStyle = 'rgba(255,255,255,.14)'
      const r = [drag.x, drag.y, mouse.x - drag.x, mouse.y - drag.y] as const
      og.fillRect(...r); og.strokeRect(...r)
    }
  }
  const drawHud = () => {
    const p = w.players[ME], q = w.players[FOE], pct = (n: number) => `${Math.max(0, Math.min(100, n * 100))}%`
    $('.myhp').style.width = pct(p.baseHp / myFull)
    $('.myhpn').textContent = String(Math.max(0, Math.ceil(p.baseHp)))
    if (w.survival) {
      const { wave, cleared, next, nextAt } = w.survival
      $('.waves b').textContent = `${cleared}번 막음${wave > cleared ? ` · ${wave}번째 공격 중` : ''}`
      $('.waves span').textContent = `다음 ${Math.max(0, Math.ceil(nextAt - w.time))}초 뒤: ${next.from}, ${next.name}${next.boss ? ' + 큰 유닛' : ''}`
    } else { $('.foehpi').style.width = pct(q.baseHp / foeFull); $('.foehpn').textContent = String(Math.max(0, Math.ceil(q.baseHp))) }
    $('.clock').textContent = clock(w.time)
    $('.watt .bar i').style.width = pct(p.watt / WATT_MAX)
    const rest = p.wattPausedUntil - w.time
    $('.watt span').textContent = rest > 0 ? `${Math.floor(p.watt)} · 충전 멈춤 ${Math.ceil(rest)}초` : `${Math.floor(p.watt)} / ${WATT_MAX}`
    const count = used()
    for (const b of el.querySelectorAll<HTMLElement>('.make[data-slot]')) {
      const c = costs[Number(b.dataset.slot)]
      b.classList.toggle('ready', p.watt >= c && count < cap && usable(decks[0][Number(b.dataset.slot)]))
      b.querySelector<HTMLElement>('.fill')!.style.width = pct(p.watt / c)
    }
    for (const b of el.querySelectorAll<HTMLElement>('.skill')) { const s = SKILLS[b.dataset.skill as SkillId]; b.classList.toggle('no', !w.rules.skills || p.watt < s.watt || p.sp + s.sp > SP_LIMIT) }
    $('.sp span').textContent = w.rules.skills ? `남은 SP ${SP_LIMIT - p.sp}` : '스킬 없음'
    $('.sel').textContent = selected.size ? `${selected.size}기 선택 · 유닛 ${count}/${cap}` : `유닛 ${count}/${cap}`

    const { width: W, blocked, bases } = w.map, k = mini.width / W
    mg.fillStyle = '#2b353e'; mg.fillRect(0, 0, mini.width, mini.height)
    mg.fillStyle = '#66737f'
    for (let i = 0; i < blocked.length; i++) if (blocked[i]) mg.fillRect((i % W) * k, Math.floor(i / W) * k, k, k)
    bases.forEach((b, i) => { if (!hasBase(w, i as 0 | 1)) return; mg.fillStyle = i ? '#ec6245' : '#4b93e6'; mg.fillRect((b.x - 2) * k, (b.y - 2) * k, 4 * k, 4 * k) })
    for (const u of w.units) {
      if (u.side === FOE && !spotted(w, ME, u)) continue
      mg.fillStyle = selected.has(u.id) ? '#fff' : u.side ? '#ec6245' : '#4b93e6'
      mg.beginPath(); mg.arc(u.pos.x * k, u.pos.y * k, u.hive === null ? 5.5 : 3, 0, 7); mg.fill()
    }
    const c = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([x, y]) => scene.groundAt(x * el.clientWidth, y * el.clientHeight))
    if (c.every(v => v !== null)) {
      mg.strokeStyle = '#ffd9a0'; mg.lineWidth = 2.5; mg.beginPath()
      c.forEach((v, i) => (i ? mg.lineTo(v!.x * k, v!.y * k) : mg.moveTo(v!.x * k, v!.y * k))); mg.closePath(); mg.stroke()
    }
  }

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.1, (now - last) / 1000)
    if (!paused && !over) {
      const r = advance(acc, ((now - last) / 1000) * opt.speed)
      acc = r.acc
      for (let i = 0; i < r.ticks && w.winner === null; i++) {
        step(w, [queue, rival(w)]); queue = []; scene.afterTick(decks)
        for (const e of w.events) if (e.t === 'scrap' && e.side === ME) gains.push({ text: `+${Math.round(e.amount)}`, at: { ...e.pos }, since: w.time })
        playEvents(sound, w, ME, { x: scene.focus.x, y: scene.focus.z }, scene.distance)
      }
      scroll(dt)
      const alive = new Set(mine().map(u => u.id))
      for (const id of selected) if (!alive.has(id)) selected.delete(id)
      const hp = w.players[ME].baseHp
      if (hp < baseHpSeen && w.time - warnedAt > 10) { warnedAt = w.time; toast('기지가 공격받고 있어요!'); sound.play('alarm') }
      baseHpSeen = hp
      if (w.survival && w.survival.wave > waveSeen) { waveSeen = w.survival.wave; toast(`${waveSeen}번째 공격! ${w.survival.from}에서 ${w.survival.name}${waveSeen % 5 === 0 ? ', 큰 유닛도 함께' : ''} 와요.`); sound.play('alarm') }
      if (w.winner !== null) {
        over = true; sound.play('blast-big'); setAim(null); drag = null
        toast(w.winner === 'draw' ? '두 기지가 동시에 부서졌어요.' : w.winner === ME ? '상대 기지를 부쉈어요!' : '기지가 부서졌어요.')
        endTimer = window.setTimeout(() => onEnd(w), 1600)
      }
    }
    last = now
    if (aim) {
      const g = scene.groundAt(mouse.x, mouse.y), s = aim === 'attackMove' ? null : SKILLS[aim]
      scene.setAim(g, s ? s.radius : 0.5, !s || w.players[ME].watt >= s.watt)
    }
    scene.render(paused ? 0 : dt, Math.min(1, acc / 0.05), selected)
    drawOverlay()
    if (now - hudAt > 80) { hudAt = now; drawHud() }
  }
  raf = requestAnimationFrame(frame)
  if (import.meta.env.DEV) Object.assign(window, { __battle: { w, scene, selected } })

  return () => {
    cancelAnimationFrame(raf); clearTimeout(toastTimer); clearTimeout(endTimer); fit.disconnect()
    removeEventListener('keydown', keydown); removeEventListener('keyup', keyup); removeEventListener('blur', blur)
    document.removeEventListener('visibilitychange', hidden); document.documentElement.removeEventListener('pointerleave', leave)
    scene.dispose(); root.innerHTML = ''
  }
}
