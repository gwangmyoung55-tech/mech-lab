import type { BaseBuild } from '../data/baseParts.ts'
import { fieldOf, LEVELS, MODES, RULES, type Match } from '../data/modes.ts'
import { TRAITS, WEAPONS } from '../data/parts.ts'
import { BattleScene } from '../render/battleScene.ts'
import { PAINTS, paintsOf } from '../render/paint.ts'
import { unitPhotos } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { BOUNTY, MELT_AT } from '../sim/bases.ts'
import { createMatch } from '../sim/match.ts'
import { signalProblem, SIGNALS, type Reply, type SignalKind } from '../sim/signals.ts'
import { aloft, flyProblem, landingSpot, landProblem } from '../sim/flight.ts'
import { costProblem, SKILLS, skillProblem } from '../sim/skills.ts'
import { commanded } from '../sim/bodies.ts'
import { isVisible, spotted, visibleEnemies } from '../sim/vision.ts'
import {
  baseId, foeBases, hasBase, SP_LIMIT, step, unitCap, wattMax,
  type Command, type Order, type SkillId, type Unit, type Vec, type Who, type World, unitsUsed } from '../sim/world.ts'
import { HOLD_TIME, PLANT_BOOST } from '../sim/power.ts'
import { hear, type Sound } from '../sound.ts'
import { playEvents } from './battleSound.ts'
import { hollow } from '../render/scenery.ts'
import { book, BOOK_LIMIT, bookReady, unbook } from './booking.ts'
import { COACH, coachStep } from './coach.ts'
import { buildName, callNames, cardTip, roleOf } from './labels.ts'
import { advance } from './loop.ts'
import { mountFullscreen } from './fullscreen.ts'
import { hudScale, loadSize, saveSize, SIZES, type Size } from './size.ts'
import { mountVolume } from './volume.ts'

const SKILL_KEYS: [string, SkillId][] = [['Q', 'charge'], ['W', 'refund'], ['E', 'recall'], ['R', 'root']]
type Aim = 'attackMove' | 'fly' | 'recall' | 'root' | SignalKind
const SIGNAL_KEYS: [string, SignalKind][] = [['F', 'attack'], ['G', 'guard']]
const isSignal = (a: Aim | null): a is SignalKind => a === 'attack' || a === 'guard'
const REPLIES: Record<Reply, string> = { go: '갈게요!', soon: '모이면 바로 갈게요.', busy: '우리 기지가 급해요.', none: '지금은 보낼 유닛이 없어요.' }
/** 내 번호. 언제나 0번 지휘관이고 0번 편이다. */
const ME = 0, FOE = 1
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export type BattleOptions = { speed: number; foeHp?: number; /** 있으면 첫 전투 연습을 보여 주고, 마치거나 그만 보면 부른다 */ onTaught?: () => void }

export function mountBattle(root: HTMLElement, deck: (Build | null)[], base: BaseBuild, match: Match, sound: Sound, onEnd: (w: World) => void, onQuit: () => void, opt: BattleOptions = { speed: 1 }): () => void {
  const level = LEVELS[match.level]
  const { w, others } = createMatch(match, deck.map(b => b && { ...b }), (Math.random() * 2 ** 31) | 0, undefined, { ...base })
  const rule = match.mode === 'special' ? RULES[match.rule] : null
  const usable = (b: Build | null): b is Build => { const r = b && assemble(b); return !!r && r.ok && (!w.rules.airOnly || r.stats.air) }
  const decks = w.players.map(p => p.deck), cap = unitCap(w, ME)
  if (opt.foeHp) for (const p of w.players) if (p.side !== ME) { p.baseHp = opt.foeHp; p.barrier = 0; p.kit = { ...p.kit, barrier: 0, repair: 0 } }
  const full = w.players.map(p => p.baseHp), myFull = full[ME]
  const field = fieldOf(match), names = callNames(match), ffa = w.rules.ffa, paints = paintsOf(w.players.map(p => p.side)), crew = w.players.map((_, i) => i)
  const mates = crew.filter(i => i !== ME && w.players[i].side === ME)
  const plantName = (i: number): string => (w.plants.length > 1 ? `${['위쪽', '가운데', '아래쪽'][i]} 발전소` : '발전소')
  /** 여럿이 싸울 때 위쪽에 서는 지휘관 한 명의 막대. 누르면 그 기지를 본다. */
  const bar = (i: Who) => `<button class="cmd" data-who="${i}" title="${names[i]} 기지 보기" style="--c:${PAINTS[paints[i]].ui}"><span class="hp"><span>${i === ME ? '내 기지' : names[i]}</span><b></b></span><span class="bar"><i></i></span></button>`
  const left = crew.filter(i => (ffa ? i < crew.length / 2 : w.players[i].side === ME)), time = `<div class="time"><span class="clock"></span><span class="lv">${level.name}${rule ? ` · ${rule.name}` : ''}</span>${w.plants.length ? `<span class="plants">${w.plants.map((_, i) => `<button data-plant="${i}" title="${plantName(i)} 보기"></button>`).join('')}</span>` : ''}</div>`
  root.innerHTML = `<div class="battle"><canvas class="overlay"></canvas>
    ${field ? `<div class="top num big${crew.length > 4 ? ' three' : ''}"><div class="crew">${left.map(bar).join('')}</div>${time}<div class="crew">${crew.filter(i => !left.includes(i)).map(bar).join('')}</div></div>` : `<div class="top num"><div><div class="hp"><span>내 기지</span><b class="myhpn"></b></div><div class="bar"><i class="myhp"></i></div></div>${time}
      ${w.survival ? '<div class="foehp waves"><b></b><span></span></div>' : `<div class="foehp"><div class="hp"><b class="foehpn"></b><span>컴퓨터 기지</span></div><div class="bar"><i class="foehpi"></i></div></div>`}</div>`}
    <button class="pausebtn" data-act="pause" aria-label="일시정지" title="일시정지 (Esc)"><i></i></button><div class="toast" role="status"></div><div class="feed" role="status"></div><div class="coach" role="status" hidden></div>
    <div class="hud num"><div class="map"><canvas width="384" height="${Math.round((384 * w.map.height) / w.map.width)}" aria-label="미니맵"></canvas><div class="signals"><button class="signal move" data-fly="1" title="기지를 띄워 다른 자리로 옮겨요. 옮기는 동안에는 유닛을 만들거나 쏠 수 없어요."><kbd>B</kbd><b>기지 이동</b></button>${mates.length ? SIGNAL_KEYS.map(([k, id]) => `<button class="signal" data-signal="${id}"><kbd>${k}</kbd>${SIGNALS[id].name}</button>`).join('') : ''}</div></div>
      <div class="build"><div class="groups" aria-label="부대 번호"></div><div class="watt"><b></b><div class="bar"><i></i></div><span></span></div><div class="deck"></div><div class="tip" hidden></div></div>
      <div class="skills"><div class="sp"><span></span><span class="sel"></span></div><div class="grid"></div></div></div></div>`
  const el = root.querySelector<HTMLElement>('.battle')!, $ = <T extends HTMLElement = HTMLElement>(q: string) => el.querySelector<T>(q)!
  let scene: BattleScene
  try { scene = new BattleScene(el, w, ME) } catch {
    el.innerHTML = '<div class="veil"><div class="sheet"><h2>전투 화면을 띄울 수 없어요</h2><p>이 브라우저에서 3D 그래픽(WebGL)을 쓸 수 없어요. 하드웨어 가속을 켠 뒤 다시 시도해 주세요.</p><div class="actions"><button class="go">격납고로</button></div></div></div>'
    $('.go').onclick = onQuit
    return () => { root.innerHTML = '' }
  }
  let size: Size = 'normal', z = 1
  try { size = loadSize(localStorage) } catch { /* 저장소가 막힌 곳 */ }
  const resize = () => {
    const now = hudScale(el.clientWidth, el.clientHeight, size); z = now.z
    el.style.setProperty('--z', String(z)); el.style.setProperty('--sheet', String(hudScale(el.clientWidth, el.clientHeight, 'normal').z)); el.classList.toggle('compact', now.compact)
  }
  resize()
  scene.onBlast = (weapon, p) => { if (scene.all || isVisible(w, ME, p)) sound.play(weapon === 'frost' ? 'freeze' : weapon === 'siege' ? 'blast-big' : 'blast-small', hear(p, { x: scene.focus.x, y: scene.focus.z }, scene.distance)) }
  const overlay = $<HTMLCanvasElement>('.overlay'), og = overlay.getContext('2d')!, mini = $<HTMLCanvasElement>('.map canvas'), mg = mini.getContext('2d')!
  const costs = decks[0].map(b => { const r = b && assemble(b); return r?.ok ? r.stats.watt : 0 })
  const pics = unitPhotos(decks[0])
  $('.build .deck').innerHTML = decks[0].map((b, i) => b
    ? `<button class="make" data-slot="${i}" aria-label="${i + 1}번 ${roleOf(b)}, ${buildName(b)}, ${WEAPONS[b.weapon].name}, 와트 ${costs[i]}">${pics[i] ? `<img src="${pics[i]}" alt="">` : ''}<i class="fill"></i><kbd>${i + 1}</kbd><span class="role">${roleOf(b)}</span><b>${costs[i]}</b><em class="booked" hidden></em></button>`
    : `<button class="make" disabled><kbd>${i + 1}</kbd><span class="role">빈 칸</span></button>`).join('')
  /** 마우스를 올린 생산 카드의 설명. 손가락으로 누를 때는 가리지 않게 띄우지 않는다 */
  const hint = (e: PointerEvent) => {
    const card = e.pointerType === 'mouse' && e.type === 'pointerover' ? (e.target as HTMLElement).closest<HTMLElement>('.make[data-slot]') : null, tip = $('.tip'), i = Number(card?.dataset.slot), b = card && decks[0][i]
    tip.hidden = !b
    if (!card || !b) return
    const { name, lines } = cardTip(b)
    tip.innerHTML = `<em>와트 ${costs[i]}</em><b>${name}</b><p>${lines.join('<br>')}<br>오른쪽 클릭: 예약 취소</p>`
    tip.style.left = `${Math.max(0, Math.min(card.offsetLeft, $('.build').clientWidth - tip.offsetWidth))}px`
  }
  $('.build .deck').addEventListener('pointerover', hint); $('.build .deck').addEventListener('pointerleave', hint)
  $('.skills .grid').innerHTML = SKILL_KEYS.map(([k, id]) => `<button class="skill" data-skill="${id}" title="${SKILLS[id].desc}"><span><kbd>${k}</kbd></span><b>${SKILLS[id].name}</b><span>${SKILLS[id].watt ? `와트 ${SKILLS[id].watt}` : '와트 0'}</span><span>SP ${SKILLS[id].sp}</span></button>`).join('')

  const selected = new Set<number>(), keys = new Set<string>()
  let queue: Command[] = [], paused = true, started = false, over = false, acc = 0, last = performance.now(), raf = 0
  let aim: Aim | null = null, mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false }, drag: { x: number; y: number } | null = null
  let padKey = '', padOk = false
  let booked: number[] = [], panning = false, coach = opt.onTaught ? 0 : COACH.length, coachShown = -1, groupKey = ''
  /** 번호로 묶은 부대. 값은 유닛 id */
  const groups = new Map<number, number[]>()
  let lastGroup = { t: 0, n: 0 }
  let toastTimer = 0, endTimer = 0, hudAt = 0, warnedAt = -99, waveSeen = 0, lastClick = { t: 0, slot: -1 }

  const mine = (): Unit[] => w.units.filter(u => u.owner === ME && commanded(u))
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
    for (const b of el.querySelectorAll<HTMLElement>('.signal')) b.setAttribute('aria-pressed', String(b.dataset.signal === a || (!!b.dataset.fly && a === 'fly')))
    for (const b of el.querySelectorAll<HTMLElement>('.skill')) b.setAttribute('aria-pressed', String(b.dataset.skill === a))
    if (!a || a === 'fly') scene.setAim(null, 1, true)
    if (a !== 'fly') scene.setPad(null, true)
  }
  /** 왼쪽 위에 쌓이는 소식. 자리가 있으면 눌러서 그곳을 본다. */
  const feed = (text: string, at?: Vec, who?: Who) => {
    const box = $('.feed'), b = document.createElement(at ? 'button' : 'div')
    b.textContent = text; b.className = 'news'
    if (who !== undefined) b.style.setProperty('--c', PAINTS[paints[who]].ui)
    if (at) b.onclick = () => { scene.focus.set(at.x, 0, at.y); b.blur() }
    box.append(b)
    while (box.children.length > 4) box.firstElementChild!.remove()
    setTimeout(() => b.remove(), 7000)
  }
  const signal = (kind: SignalKind, at: Vec) => { const why = signalProblem(w, ME); if (why) return deny(why); queue.push({ t: 'signal', kind, at }); setAim(null) }
  const startSignal = (kind: SignalKind) => { const why = signalProblem(w, ME); if (why) deny(why); else setAim(aim === kind ? null : kind) }
  /** 기지를 내릴 자리를 고르기 시작한다 */
  const startFly = () => {
    const why = flyProblem(w, ME)
    if (why) return deny(why)
    if (aim === 'fly') return setAim(null)
    setAim('fly'); toast({ fly: '기지를 내릴 곳을 누르세요.', roll: '기지가 굴러갈 곳을 누르세요. 바위와 구덩이는 넘지 못해요.', leap: `기지가 뛰어내릴 곳을 누르세요. ${w.players[ME].kit.far}칸까지 갈 수 있어요.` }[w.players[ME].kit.way])
  }
  const flyTo = (to: Vec) => { const why = flyProblem(w, ME) ?? landProblem(w, ME, to); if (why) return deny(why); queue.push({ t: 'fly', to: landingSpot(to) }); setAim(null) }
  /** 화면의 그 점이 기지 위인지. 떠 있으면 그 높이에서 본다. */
  const onBase = (i: Who, p: { x: number; y: number }): boolean => { const b = w.map.bases[i], s = scene.project(b.x, 1 + scene.baseLift(i), b.y); return !s.behind && Math.hypot(s.x - p.x, s.y - p.y) < 1150 / scene.distance }
  const order = (o: Order) => { const us = chosen(); if (us.length) queue.push({ t: 'order', units: us.map(u => u.id), order: o }) }

  const produce = (slot: number) => {
    const b = decks[0][slot]
    if (!b) return
    if (w.players[ME].out) return deny('기지가 없어서 유닛을 만들 수 없어요.')
    if (aloft(w.players[ME])) return deny('기지가 이동하는 동안에는 유닛을 만들 수 없어요.')
    if (!usable(b)) return deny('이번 규칙에서는 공중 유닛만 만들 수 있어요.')
    if (used() >= cap) return deny(`유닛은 ${cap}기까지 만들 수 있어요.`)
    // 아직 처리되지 않은 생산이 있으면 와트가 줄기 전이라, 차례를 기다리게 한다
    if (booked.length || w.players[ME].watt < costs[slot] || queue.some(c => c.t === 'produce')) {
      const next = book(booked, slot)
      if (!next) return deny(`예약은 ${BOOK_LIMIT}기까지 할 수 있어요.`)
      booked = next; sound.play('select'); toast('예약했어요. 와트가 차면 만들어요.')
      return
    }
    queue.push({ t: 'produce', slot }); sound.play('produce')
  }
  /** 차례가 된 예약 하나를 만든다 */
  const serve = () => {
    const p = w.players[ME]
    if (p.out) booked = []
    if (aloft(p) || queue.some(c => c.t === 'produce') || !bookReady(booked, p.watt, costs, used() < cap)) return
    queue.push({ t: 'produce', slot: booked[0] }); booked = booked.slice(1); sound.play('produce')
  }
  const squad = (n: number): Unit[] => mine().filter(u => groups.get(n)?.includes(u.id))
  const bind = (n: number) => {
    const us = chosen()
    if (!us.length) return toast('유닛을 먼저 선택하세요.')
    groups.set(n, us.map(u => u.id)); sound.play('select'); toast(`${n}번 부대로 묶었어요. Shift+${n}으로 다시 골라요.`)
  }
  /** 부대를 고른다. 빠르게 두 번이면 그 부대를 본다 */
  const recallGroup = (n: number) => {
    const us = squad(n), now = performance.now()
    if (!us.length) return toast(`${n}번 부대가 없어요. 유닛을 고르고 Ctrl+${n}을 누르세요.`)
    selected.clear(); for (const u of us) selected.add(u.id)
    if (lastGroup.n === n && now - lastGroup.t < 350) scene.focus.set(us.reduce((a, u) => a + u.pos.x, 0) / us.length, 0, us.reduce((a, u) => a + u.pos.y, 0) / us.length)
    lastGroup = { t: now, n }
  }
  /** 연습 안내를 지금 단계에 맞춘다 */
  const teach = (skip = false) => {
    if (!opt.onTaught || coachShown === COACH.length) return
    coach = skip ? COACH.length : coachStep(coach, { mine: mine(), selected: selected.size })
    if (coach === coachShown) return
    coachShown = coach
    const box = $('.coach'); box.hidden = coach === COACH.length
    if (!box.hidden) { box.innerHTML = `<b>연습 ${coach + 1} / ${COACH.length}</b><p>${COACH[coach].text}</p><button data-act="skip">연습 그만 보기</button>`; return }
    opt.onTaught()
    if (!skip) toast('잘했어요! 이제 상대 기지를 부수면 이겨요.')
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
    <span><kbd>H</kbd>멈춰서 쏘기</span><span><kbd>Space</kbd>모든 유닛 선택</span><span><kbd>Q W E R</kbd>스킬</span><span><kbd>B</kbd>누르고 클릭: 기지 이동</span><span><kbd>방향키 · 휠</kbd>화면 이동 · 확대</span><span><kbd>Ctrl+1–6</kbd>부대로 묶기</span><span><kbd>Shift+1–6</kbd>묶은 부대 선택</span><span><kbd>미니맵</kbd>오른쪽 클릭: 이동 · 적 기지 공격</span>${mates.length ? '<span><kbd>F</kbd>누르고 클릭: 동료에게 여기 공격</span><span><kbd>G</kbd>누르고 클릭: 동료에게 지켜 줘</span>' : ''}</div>`
  /** 소리, 전체화면, 단추와 글자 크기. 일시정지 메뉴에 들어간다 */
  const OPTIONS = `<div class="opts"><span>소리와 화면</span><div class="vol"></div><span>단추와 글자</span><div class="sizes">${SIZES.map(s => `<button data-size="${s.id}">${s.name}</button>`).join('')}</div></div>`
  const showSize = () => { for (const b of el.querySelectorAll<HTMLElement>('[data-size]')) b.setAttribute('aria-pressed', String(b.dataset.size === size)) }
  const early = () => !!w.survival || (ffa && w.players[ME].out)
  const pause = () => {
    if (paused || over) return
    paused = true; keys.clear(); drag = null; setAim(null)
    veil(`<h2>일시정지</h2>${OPTIONS}${HELP}<div class="actions"><button class="go" data-act="resume">계속하기</button><button data-act="quit">${early() ? '여기서 끝내기' : '포기하고 격납고로'}</button></div>`)
    mountVolume($('.vol'), sound); mountFullscreen($('.vol')); showSize()
  }
  const resume = () => { paused = false; started = true; acc = 0; last = performance.now(); el.querySelector('.veil')?.remove(); (document.activeElement as HTMLElement | null)?.blur(); teach() }
  const list = (side: boolean) => crew.filter(i => i !== ME && (w.players[i].side === ME) === side).map(i => `<b style="color:${PAINTS[paints[i]].ui}">${names[i]}</b>`).join(', ')
  const terrain = w.plants.length ? `발전소에 지상 유닛을 ${HOLD_TIME}초 세워 두면 차지해요. 하나마다 ${ffa ? '' : '팀 모두의 '}와트가 ${PLANT_BOOST * 100}% 빨리 차요.` : '구멍은 공중 유닛만 건널 수 있어요.'
  const brief = field && !ffa
    ? `<h2>팀전 · ${level.name}</h2><p>동료 ${list(true)}와 함께 ${list(false)}의 기지를 모두 부수면 이겨요. 내 기지가 무너져도 남은 유닛으로 계속 싸울 수 있어요.</p><p>${level.desc.replace('조건은 같지만, ', '')} 동료의 와트는 늘 나와 똑같이 차요.</p><p>동료는 스스로 싸우고, 신호를 보내면 그곳으로 와요. ${terrain}</p>`
    : field
    ? `<h2>각개전투 · ${level.name}</h2><p>${list(false)} 모두가 적이고, 서로도 적이에요. 마지막까지 기지가 남으면 1등이에요.</p><p>부서진 기지를 가장 많이 때린 쪽이 와트 ${BOUNTY}을 받아요. ${MELT_AT / 60}분이 지나면 모든 기지가 조금씩 녹아요.</p><p>${level.desc} ${terrain}</p>`
    : w.survival
    ? `<h2>버티기 · ${level.name}</h2><p>${MODES.survival.desc}</p><p>적은 동쪽, 북쪽, 남쪽에서 와요. 어디서 오는지는 화면 위에 미리 나와요. 하나 막을 때마다 와트 100을 받아요.</p>`
    : `<h2>상대: 컴퓨터 · ${level.name}</h2>${rule ? `<p><b>특별 규칙: ${rule.name}.</b> ${rule.desc}</p>` : ''}<p>컴퓨터의 부대와 작전은 싸울 때마다 달라져요. 정찰병으로 먼저 살펴보세요.</p><p>${level.desc}</p><p>상대 기지는 맵 오른쪽 끝에 있어요. 먼저 부수면 이깁니다.</p>`
  veil(`${brief}${HELP}<div class="actions"><button class="go" data-act="resume">시작</button><button data-act="quit">격납고로</button></div>`)

  // 마우스
  const at = (e: { clientX: number; clientY: number }) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top } }
  const pick = (list: Unit[], p: { x: number; y: number }, r = 30): Unit | null => {
    let best: Unit | null = null, bd = r
    for (const u of list) { const s = scene.screenOf(u), d = Math.hypot(s.x - p.x, s.y - p.y); if (!s.behind && d < bd) { best = u; bd = d } }
    return best
  }
  const foeBaseAt = (g: Vec): Who | undefined => foeBases(w, ME).find(i => Math.hypot(g.x - w.map.bases[i].x, g.y - w.map.bases[i].y) < 2.6)
  /** 겨눈 명령을 그 자리에 내린다 */
  const aimAt = (g: Vec) => {
    if (!aim) return
    if (isSignal(aim)) return signal(aim, g)
    if (aim === 'fly') return flyTo(g)
    if (aim === 'attackMove') order({ t: 'attackMove', to: g })
    else if (!cast({ t: 'skill', skill: aim, at: g })) return // 조준을 유지해 다시 찍게 한다
    setAim(null)
  }
  const strike = (home: Who, us: Unit[]) => {
    if (!aloft(w.players[home]) && !us.some(u => u.stats.hitsGround)) return toast('선택한 유닛은 지상을 공격할 수 없어요.')
    order({ t: 'attack', target: baseId(home) })
  }
  const down = (e: PointerEvent) => {
    if (paused || over) return
    const p = at(e), g = scene.groundAt(p.x, p.y)
    if (e.button === 0) {
      if (aim && g) aimAt(g)
      else { drag = p; scene.canvas.setPointerCapture(e.pointerId) }
    } else if (e.button === 2) {
      if (aim) return setAim(null)
      const us = chosen()
      if (!us.length || !g) return
      const target = pick(visibleEnemies(w, ME), p), home = foeBaseAt(g) ?? foeBases(w, ME).find(i => aloft(w.players[i]) && onBase(i, p))
      if (target) {
        if (!us.some(u => (target.stats.air ? u.stats.hitsAir : u.stats.hitsGround))) return toast(target.stats.air ? '선택한 유닛은 공중을 공격할 수 없어요.' : '선택한 유닛은 지상을 공격할 수 없어요.')
        order({ t: 'attack', target: target.id })
      } else if (home !== undefined) strike(home, us)
      else order({ t: 'move', to: g })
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
      if (!u) { if (!e.shiftKey && !w.players[ME].out && onBase(ME, b)) startFly(); return }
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
    if (d.act === 'quit') return early() && started ? onEnd(w) : onQuit()
    if (d.act === 'pause') return pause()
    if (d.act === 'skip') return teach(true)
    b.blur()
    if (d.size) { size = d.size as Size; try { saveSize(localStorage, size) } catch { /* 저장소가 막힌 곳 */ } resize(); showSize(); return }
    if (d.plant) { const { at } = w.plants[Number(d.plant)]; scene.focus.set(at.x, 0, at.y); return }
    if (d.who) { const h = w.map.bases[Number(d.who)]; scene.focus.set(h.x, 0, h.y); return }
    if (paused || over) return
    if (d.fly) return startFly()
    if (d.group) return recallGroup(Number(d.group))
    if (d.signal) return startSignal(d.signal as SignalKind)
    if (d.slot) produce(Number(d.slot)); else if (d.skill) skill(d.skill as SkillId)
  }
  const miniMove = (e: PointerEvent) => {
    const press = e.type === 'pointerdown'
    if (press) panning = false
    if (press ? e.button !== 0 && e.button !== 2 : !panning || !(e.buttons & 1)) return
    const r = mini.getBoundingClientRect()
    const x = ((e.clientX - r.left) / r.width) * w.map.width, y = ((e.clientY - r.top) / r.height) * w.map.height
    if (press && (aim || e.button === 2)) { // 명령. 명령을 내린 손길로는 화면을 옮기지 않는다
      if (paused || over) return
      if (e.button === 0) return aimAt({ x, y })
      if (aim) return setAim(null)
      const us = chosen(), home = foeBases(w, ME).find(i => Math.hypot(x - w.map.bases[i].x, y - w.map.bases[i].y) < 3)
      if (!us.length) return toast('유닛을 먼저 선택하세요.')
      return home !== undefined ? strike(home, us) : order({ t: 'move', to: { x, y } })
    }
    panning = true; scene.focus.set(x, 0, y)
  }
  // 한글 입력 상태에서도 되도록 글자가 아니라 키 위치(code)를 본다.
  const keydown = (e: KeyboardEvent) => {
    const digit = /^(?:Digit|Numpad)([1-6])$/.exec(e.code)
    if (e.ctrlKey && digit && !e.metaKey && !e.altKey) { e.preventDefault(); if (!paused && !over && !e.repeat) bind(Number(digit[1])); return }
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
    const sk = SKILL_KEYS.find(([k]) => e.code === `Key${k}`), sig = mates.length ? SIGNAL_KEYS.find(([k]) => e.code === `Key${k}`) : undefined
    if (digit && e.shiftKey) recallGroup(Number(digit[1]))
    else if (digit) produce(Number(digit[1]) - 1)
    else if (sk) skill(sk[1])
    else if (sig) startSignal(sig[1])
    else if (e.code === 'KeyB') startFly()
    else if (e.code === 'KeyA') { if (chosen().length) setAim('attackMove'); else toast('유닛을 먼저 선택하세요.') }
    else if (e.code === 'KeyH') order({ t: 'hold' })
    else if (e.code === 'Space') for (const u of mine()) selected.add(u.id)
  }
  const keyup = (e: KeyboardEvent) => { keys.delete(e.code) }
  const blur = () => { keys.clear(); mouse.inside = false }
  const hidden = () => { if (document.hidden) pause() }
  const leave = () => { mouse.inside = false }
  const menu = (e: Event) => {
    e.preventDefault()
    const slot = (e.target as HTMLElement).closest<HTMLElement>('.make[data-slot]')?.dataset.slot
    if (slot !== undefined && !paused && booked.includes(Number(slot))) { booked = unbook(booked, Number(slot)); toast('예약을 하나 취소했어요.') }
  }
  scene.canvas.addEventListener('pointerdown', down); scene.canvas.addEventListener('pointerup', up); scene.canvas.addEventListener('pointercancel', cancel); scene.canvas.addEventListener('wheel', wheel, { passive: false })
  mini.addEventListener('pointerdown', miniMove); mini.addEventListener('pointermove', miniMove)
  el.addEventListener('pointermove', move); el.addEventListener('click', click); el.addEventListener('contextmenu', menu)
  addEventListener('keydown', keydown); addEventListener('keyup', keyup); addEventListener('blur', blur)
  document.addEventListener('visibilitychange', hidden); document.documentElement.addEventListener('pointerleave', leave)
  const fit = new ResizeObserver(() => {
    scene.resize(); resize()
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
      if (u.side !== ME && !scene.all && !spotted(w, ME, u)) continue
      if (!u.boss && u.hp >= u.stats.hp && !u.ward && u.jar >= u.stats.shield && !selected.has(u.id)) continue
      const s = scene.screenOf(u, u.boss ? 2.2 : 1)
      if (s.behind) continue
      const width = u.boss ? 78 : u.hive === null ? 34 : 18, k = Math.max(0, u.hp / u.stats.hp)
      og.fillStyle = 'rgba(34,48,43,.75)'; og.fillRect(s.x - width / 2 - 1, s.y - 1, width + 2, 6)
      og.fillStyle = field ? PAINTS[paints[u.owner]].ui : u.side === ME ? '#6fb0f2' : '#f0836d'; og.fillRect(s.x - width / 2, s.y, width * k, 4)
      if (u.stats.shield) { og.fillStyle = 'rgba(34,48,43,.75)'; og.fillRect(s.x - width / 2 - 1, s.y - 5, width + 2, 4); og.fillStyle = '#5fd4e8'; og.fillRect(s.x - width / 2, s.y - 4, width * (u.jar / u.stats.shield), 3) }
      if (u.ward) { og.fillStyle = '#a9f0ff'; og.fillRect(s.x - width / 2, s.y - (u.stats.shield ? 8 : 4), width * (u.ward / TRAITS.ward), 3) }
    }
    gains = gains.filter(g => w.time - g.since < 1.2)
    og.font = `800 ${17 * z}px system-ui, sans-serif`; og.textAlign = 'center'; og.lineWidth = 4 * z; og.lineJoin = 'round'
    if (field) for (const i of crew) {
      if (!hasBase(w, i)) continue
      const b = w.map.bases[i], s = scene.project(b.x, 4.1 + scene.baseLift(i), b.y)
      if (s.behind) continue
      og.strokeStyle = 'rgba(20,26,32,.85)'; og.strokeText(names[i], s.x, s.y); og.fillStyle = PAINTS[paints[i]].ui; og.fillText(names[i], s.x, s.y)
    }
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
    if (field) for (const b of el.querySelectorAll<HTMLElement>('.cmd')) {
      const i = Number(b.dataset.who), c = w.players[i]
      b.classList.toggle('out', c.out); b.querySelector('b')!.textContent = c.out ? (c.place ? `${c.place}등` : '무너짐') : String(Math.ceil(c.baseHp))
      b.querySelector<HTMLElement>('.bar i')!.style.width = pct(c.out ? 0 : c.baseHp / full[i])
    } else {
      $('.myhp').style.width = pct(p.baseHp / myFull)
      $('.myhpn').textContent = `${Math.max(0, Math.ceil(p.baseHp))}${p.barrier > 0 ? ` +${Math.ceil(p.barrier)}` : ''}`
    }
    for (const b of el.querySelectorAll<HTMLElement>('[data-plant]')) { const { side } = w.plants[Number(b.dataset.plant)]; b.style.setProperty('--c', side === null ? '#8d99a3' : scene.sideTone(side)) }
    for (const b of el.querySelectorAll<HTMLElement>('.signal[data-signal]')) b.classList.toggle('no', signalProblem(w, ME) !== null)
    const move = $('.signal.move'), wait = Math.ceil(p.flyReady - w.time)
    move.classList.toggle('no', flyProblem(w, ME) !== null)
    move.querySelector('b')!.textContent = p.out ? '기지 이동' : !p.kit.fly ? '이동 불가' : p.flight ? (p.kit.way === 'leap' ? { rise: '도약 준비', fly: '도약 중', land: '내리찍는 중', roll: '' } : { rise: '이륙 중', fly: '비행 중', land: '착륙 중', roll: '굴러가는 중' })[p.flight.phase] : wait > 0 ? `기지 이동 · ${wait}초` : '기지 이동'
    if (field) { /* 위에서 그렸다 */ } else if (w.survival) {
      const { wave, cleared, next, nextAt } = w.survival
      $('.waves b').textContent = `${cleared}번 막음${wave > cleared ? ` · ${wave}번째 공격 중` : ''}`
      $('.waves span').textContent = `다음 ${Math.max(0, Math.ceil(nextAt - w.time))}초 뒤: ${next.from}, ${next.name}${next.boss ? ' + 큰 유닛' : ''}`
    } else { $('.foehpi').style.width = pct(q.baseHp / full[FOE]); $('.foehpn').textContent = String(Math.max(0, Math.ceil(q.baseHp))) }
    $('.clock').textContent = clock(w.time)
    $('.watt .bar i').style.width = pct(p.watt / wattMax(w, ME))
    const rest = p.wattPausedUntil - w.time
    $('.watt b').textContent = String(Math.floor(p.watt))
    $('.watt span').textContent = rest > 0 ? `충전 멈춤 ${Math.ceil(rest)}초` : `와트 / ${wattMax(w, ME)}`
    const count = used()
    for (const b of el.querySelectorAll<HTMLElement>('.make[data-slot]')) {
      const c = costs[Number(b.dataset.slot)]
      b.classList.toggle('ready', !p.out && !aloft(p) && p.watt >= c && count < cap && usable(decks[0][Number(b.dataset.slot)]))
      b.classList.toggle('full', p.watt >= c); b.querySelector<HTMLElement>('.fill')!.style.height = pct(1 - p.watt / c)
      const n = booked.filter(s => s === Number(b.dataset.slot)).length, mark = b.querySelector<HTMLElement>('.booked')!
      mark.hidden = !n; mark.textContent = String(n); mark.title = `예약 ${n}기`
    }
    const teams = [...groups.keys()].sort().map(n => [n, squad(n).length]).filter(([, k]) => k), key = teams.join()
    if (key !== groupKey) { groupKey = key; $('.groups').innerHTML = teams.map(([n, k]) => `<button data-group="${n}" title="Shift+${n}. 두 번 누르면 그 부대를 봐요."><kbd>${n}</kbd>부대 ${k}기</button>`).join('') }
    for (const b of el.querySelectorAll<HTMLElement>('.skill')) { const s = SKILLS[b.dataset.skill as SkillId]; b.classList.toggle('no', !w.rules.skills || p.watt < s.watt || p.sp + s.sp > SP_LIMIT) }
    $('.sp span').textContent = w.rules.skills ? `남은 SP ${SP_LIMIT - p.sp}` : '스킬 없음'
    $('.sel').textContent = selected.size ? `${selected.size}기 선택 · 유닛 ${count}/${cap}` : `유닛 ${count}/${cap}`

    const { width: W, blocked, bases } = w.map, k = mini.width / W
    mg.fillStyle = '#2b353e'; mg.fillRect(0, 0, mini.width, mini.height)
    mg.fillStyle = '#66737f'
    for (let i = 0; i < blocked.length; i++) if (blocked[i] && !hollow(w.map, i % W, Math.floor(i / W))) mg.fillRect((i % W) * k, Math.floor(i / W) * k, k, k)
    mg.fillStyle = '#0c1014'
    for (const [x0, y0, x1, y1] of w.map.pits) mg.fillRect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k)
    for (const p of w.plants) { // 마름모. 차지하는 중이면 둘레가 그 편의 색으로 찬다
      const x = p.at.x * k, y = p.at.y * k
      mg.fillStyle = p.side === null ? '#aeb9c2' : scene.sideTone(p.side); mg.beginPath(); mg.moveTo(x, y - 10); mg.lineTo(x + 10, y); mg.lineTo(x, y + 10); mg.lineTo(x - 10, y); mg.closePath(); mg.fill()
      if (p.by !== null) { mg.strokeStyle = scene.sideTone(p.by); mg.lineWidth = 4; mg.beginPath(); mg.arc(x, y, 15, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p.held / HOLD_TIME)); mg.stroke() }
    }
    crew.forEach(i => { if (!hasBase(w, i)) return; const b = bases[i]; mg.fillStyle = PAINTS[paints[i]].ui; mg.fillRect((b.x - 2) * k, (b.y - 2) * k, 4 * k, 4 * k) })
    for (const u of w.units) {
      if (u.side !== ME && !scene.all && !spotted(w, ME, u)) continue
      mg.fillStyle = selected.has(u.id) ? '#fff' : PAINTS[paints[u.owner]].ui
      mg.beginPath(); mg.arc(u.pos.x * k, u.pos.y * k, u.hive === null ? 5.5 : 3, 0, 7); mg.fill()
    }
    for (const s of w.signals) {
      const age = w.time - s.time
      if (age > SIGNALS[s.kind].time) continue
      mg.strokeStyle = s.kind === 'attack' ? '#ff9a6b' : '#8fe0ff'; mg.lineWidth = 3
      mg.beginPath(); mg.arc(s.at.x * k, s.at.y * k, 9 + (age % 1) * 9, 0, 7); mg.stroke()
    }
    const c = ([[0, 0], [1, 0], [1, 1], [0, 1]] as const).map(([x, y]) => scene.groundAt(x * el.clientWidth, y * el.clientHeight))
    if (c.every(v => v !== null)) {
      mg.strokeStyle = '#ffd9a0'; mg.lineWidth = 2.5; mg.beginPath()
      c.forEach((v, i) => (i ? mg.lineTo(v!.x * k, v!.y * k) : mg.moveTo(v!.x * k, v!.y * k))); mg.closePath(); mg.stroke()
    }
  }

  const alertAt = crew.map(() => -99)
  let melted = 0
  /** 여럿이 싸울 때 한 틱에 일어난 큰일을 알린다. */
  const tell = () => {
    for (const e of w.events) {
      if (e.t === 'reply' && e.side === ME) feed(`${names[e.who]}: ${REPLIES[e.say]}`, undefined, e.who)
      else if (e.t === 'plant') {
        const who = w.players.findIndex(p => p.side === e.side), name = plantName(e.plant), foe = ffa ? names[who] : '상대 팀'
        if (e.side === null) continue // 주인이 탈락했다는 소식이 따로 나온다
        feed(e.side === ME ? `${name}를 차지했어요. ${ffa ? '' : '우리 팀 '}와트가 ${PLANT_BOOST * 100}% 빨리 차요.` : e.was === ME ? `${name}를 ${foe}에게 빼앗겼어요.` : `${foe}: ${name} 차지`, e.at, who)
      }
      else if (e.t === 'fall') {
        const prize = e.bounty?.who === ME ? ` 와트 ${Math.round(e.bounty.amount)}을 받았어요.` : ''
        feed(e.who === ME ? '내 기지가 무너졌어요.' : `${names[e.who]} 기지가 무너졌어요.${prize}`, e.at, e.who)
        if (e.who !== ME || w.winner !== null) continue
        if (!ffa) toast('내 기지가 무너졌어요. 남은 유닛으로 계속 싸울 수 있어요.')
        else {
          scene.all = true; setAim(null); drag = null; paused = true
          veil(`<h2>${w.players[ME].place}등으로 끝났어요</h2><p>기지가 무너져 탈락했어요. 남은 지휘관의 싸움을 맵 전체에서 지켜볼 수 있어요.</p><div class="actions"><button class="go" data-act="quit">결과 보기</button><button data-act="resume">계속 지켜보기</button></div>`)
        }
      }
    }
    for (const i of mates) {
      const at = Math.max(...w.players[i].struckAt)
      if (w.time - at < 0.2 && at - alertAt[i] > 20 && !w.players[i].out) { alertAt[i] = at; feed(`${names[i]} 기지가 공격받고 있어요.`, w.map.bases[i], i); sound.play('alarm') }
    }
    if (ffa && melted === 0 && w.time >= MELT_AT - 60) { melted = 1; toast('1분 뒤부터 모든 기지가 조금씩 녹아요.'); sound.play('alarm') }
    if (ffa && melted === 1 && w.time >= MELT_AT) { melted = 2; toast('모든 기지가 녹기 시작했어요. 서둘러 끝내세요!'); sound.play('alarm') }
  }
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.1, (now - last) / 1000)
    if (!paused && !over) {
      serve()
      const r = advance(acc, ((now - last) / 1000) * opt.speed)
      acc = r.acc
      for (let i = 0; i < r.ticks && w.winner === null; i++) {
        step(w, [queue, ...others(w)]); queue = []; scene.afterTick(decks)
        for (const e of w.events) if (e.t === 'scrap' && e.who === ME) gains.push({ text: `+${Math.round(e.amount)}`, at: { ...e.pos }, since: w.time })
        playEvents(sound, w, ME, { x: scene.focus.x, y: scene.focus.z }, scene.distance, scene.all)
        if (field) tell()
        for (const e of w.events) if (e.t === 'base') {
          if (e.who === ME) { if (e.act === 'land') toast('기지가 내려앉았어요. 다시 유닛을 만들 수 있어요.'); else if (e.act === 'park') toast('기지가 자리를 잡았어요.') }
          else if (e.act === 'rise' || e.act === 'roll') feed(`${names[e.who]} 기지가 다른 곳으로 옮겨 가요.`, e.at, e.who)
        }
      }
      scroll(dt)
      const alive = new Set(mine().map(u => u.id))
      for (const id of selected) if (!alive.has(id)) selected.delete(id)
      teach()
      const me = w.players[ME]
      if (!me.out && w.time - Math.max(...me.struckAt) < 0.2 && w.time - warnedAt > 10) { warnedAt = w.time; toast('기지가 공격받고 있어요!'); sound.play('alarm') }
      if (w.survival && w.survival.wave > waveSeen) { waveSeen = w.survival.wave; toast(`${waveSeen}번째 공격! ${w.survival.from}에서 ${w.survival.name}${waveSeen % 5 === 0 ? ', 큰 유닛도 함께' : ''} 와요.`); sound.play('alarm') }
      if (w.winner !== null) {
        over = true; sound.play('blast-big'); setAim(null); drag = null
        toast(w.winner === 'draw' ? '마지막 기지들이 동시에 부서졌어요.' : ffa ? (w.winner === ME ? '마지막까지 남았어요. 1등이에요!' : `${names[w.players.findIndex(p => p.side === w.winner)]}: 1등`) : w.winner === ME ? (field ? '상대 기지를 모두 부쉈어요!' : '상대 기지를 부쉈어요!') : field ? '우리 팀 기지가 모두 무너졌어요.' : '기지가 부서졌어요.')
        endTimer = window.setTimeout(() => onEnd(w), 1600)
      }
    }
    last = now
    if (aim === 'fly') {
      const g = scene.groundAt(mouse.x, mouse.y), to = g && landingSpot(g), key = to ? `${to.x},${to.y},${Math.floor(w.time * 2)}` : ''
      if (key !== padKey) { padKey = key; padOk = !!to && !landProblem(w, ME, to) } // 길을 막는지 보는 셈이 커서 자리가 바뀔 때만 한다
      scene.setPad(to, padOk)
    } else if (aim) {
      const g = scene.groundAt(mouse.x, mouse.y), s = aim === 'recall' || aim === 'root' ? SKILLS[aim] : null
      scene.setAim(g, s ? s.radius : isSignal(aim) ? 3 : 0.5, !s || w.players[ME].watt >= s.watt)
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
