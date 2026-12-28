import { TRAITS } from '../data/parts.ts'
import type { Hit } from './combat.ts'
import { damage } from './damage.ts'
import { goTo, pinned, walk } from './movement.ts'
import { clampToMap, clearLine, findPath, isBlocked } from './path.ts'
import { healthy, stun, tempo, unbound } from './status.ts'
import { BASE_RADIUS, nearestFoeBase, sideOf, TICK, type SimEvent, type Unit, type Vec, type World } from './world.ts'

type LegAct = Extract<SimEvent, { t: 'leg' }>['act']
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
const toward = (a: Vec, b: Vec, far: number): Vec => { const d = gap(a, b) || 1; return { x: a.x + ((b.x - a.x) / d) * far, y: a.y + ((b.y - a.y) / d) * far } }
const tell = (w: World, u: Unit, act: LegAct): void => { w.events.push({ t: 'leg', act, id: u.id, side: u.side, pos: { ...u.pos } }) }

/** 멈춰서 조준을 마친 사수인지 */
export const aimed = (u: Unit): boolean => u.body === 'marksman' && u.stood >= TRAITS.aimAfter - 1e-9
/** 지금 쏠 수 있는 최대 사거리. 박힌 꽃게와 조준한 사수는 더 멀리 쏘고, 겹치면 긴 쪽만 듣는다. */
export const reach = (u: Unit): number => Math.max(u.stats.range * (u.dug ? TRAITS.dugRange : 1), u.stats.range + (aimed(u) ? TRAITS.aimRange : 0))
/** 멈춰 있던 시간을 센다. 옆 유닛에 밀린 것은 움직인 것으로 치지 않는다. */
export function stand(w: World, u: Unit, moved: boolean): void {
  const before = aimed(u)
  u.stood = moved ? 0 : u.stood + TICK
  if (!before && aimed(u)) w.events.push({ t: 'body', act: 'aim', id: u.id, side: u.side, pos: { ...u.pos }, from: { ...u.pos } })
}

/** 새 명령이나 소환으로 하던 행동을 그친다. 떠 있는 메뚜기는 내린 뒤에 따른다. */
export function settle(u: Unit): void { u.dash = null; u.sway = null }

// ── 메뚜기 ──────────────────────────────────────────

const length = (from: Vec, path: Vec[]): number => path.reduce((n, p, i) => n + gap(i ? path[i - 1] : from, p), 0)
/** 폭 0.6의 유닛이 설 수 있는 자리인지 */
export const free = (w: World, p: Vec): boolean => ![[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].some(([x, y]) => isBlocked(w.map, p.x + x, p.y + y))

/** 바위를 넘는 편이 많이 짧으면 u.path를 뛰어넘는 길로 바꾸고, 내릴 곳을 u.leap에 적는다. */
export function planLeap(w: World, u: Unit, from: Vec): void {
  if (u.path.length < 2) return // 곧게 갈 수 있다
  const goal = u.path[u.path.length - 1], total = gap(from, goal)
  const wait = (Math.max(0, u.hopReady - w.time) * u.stats.speed) / 25
  let edge = from, best = length(from, u.path) - TRAITS.hopSaves
  for (let d = 0.2; d < total; d += 0.2) { const p = toward(from, goal, d); if (!clearLine(w.map, edge, p)) break; edge = p }
  // 목적지 쪽으로 곧게, 아니면 바위에 수직으로 넘어 본다
  for (const dir of [goal, { x: goal.x, y: edge.y }, { x: edge.x, y: goal.y }]) {
    if (gap(edge, dir) < 0.5) continue
    for (let d = 0.5, over = false; d <= TRAITS.hopFar; d += 0.25) {
      const p = toward(edge, dir, d)
      if (w.map.bases.some(b => gap(b, p) < BASE_RADIUS + 1)) break
      if (!free(w, p)) { over = true; continue }
      if (!over) continue
      const rest = findPath(w.map, p, goal), cost = gap(from, edge) + d + length(p, rest) + wait
      if (cost < best) { best = cost; u.leap = p; u.path = [...(gap(from, edge) > 0.1 ? [edge] : []), p, ...rest] }
      break
    }
  }
}

/** 뛸 자리에 왔으면 뛰거나 기다린다. 걸으면 안 되면 true */
export function leapNow(w: World, u: Unit): boolean {
  if (u.leg === 'hopper' && !u.leap && u.hopReady > 0 && w.time >= u.hopReady) { // 다시 뛸 수 있게 되면 길을 새로 본다
    u.hopReady = 0
    if (u.path.length > 1) goTo(w, u, u.path[u.path.length - 1])
  }
  if (!u.leap || u.path[0] !== u.leap) return false
  if (clearLine(w.map, u.pos, u.leap)) { u.leap = null; return false }
  if (gap(u.pos, u.leap) > TRAITS.hopFar + 1) { goTo(w, u, u.path[u.path.length - 1]); return true }
  if (w.time < u.hopReady) return true
  u.hop = { from: { ...u.pos }, to: { ...u.leap }, at: w.time }
  u.hopReady = w.time + TRAITS.hopEvery
  u.quietUntil = w.time + TRAITS.hopTime + TRAITS.hopRest
  u.path.shift(); u.leap = null
  tell(w, u, 'hop')
  return true
}

// ── 무한궤도 ────────────────────────────────────────

/** 공격하러 가는 길에 알맞은 거리의 적이 있으면 돌진을 시작한다. foes는 보이는 지상 적 */
export function tryDash(w: World, u: Unit, foes: Unit[]): boolean {
  if (u.leg !== 'track' || u.stats.minRange > 0 || w.time < u.dashReady || pinned(w, u)) return false
  const o = u.order
  if (o.t !== 'attackMove' && o.t !== 'attack') return false
  let t: Unit | null = null
  for (const f of foes) if (!f.hop && (o.t !== 'attack' || f.id === o.target) && (!t || gap(u.pos, f.pos) < gap(u.pos, t.pos))) t = f
  if (!t) return false
  const d = gap(u.pos, t.pos)
  if (d < TRAITS.dashNear || d > TRAITS.dashFar || !clearLine(w.map, u.pos, t.pos)) return false
  u.dash = { target: t.id, go: w.time + TRAITS.dashWind, until: w.time + TRAITS.dashWind + 1.4 }
  u.dashReady = w.time + TRAITS.dashEvery
  tell(w, u, 'dash')
  return true
}

function rush(w: World, u: Unit, hits: Hit[]): boolean {
  const dash = u.dash!, t = w.units.find(x => x.id === dash.target)
  if (!t || t.hop || t.stats.air || pinned(w, u) || w.time > dash.until) { u.dash = null; return false }
  if (w.time < dash.go) return true
  const next = toward(u.pos, t.pos, Math.min(gap(u.pos, t.pos), (u.stats.speed / 25) * TRAITS.dashSpeed * tempo(w, u) * TICK))
  if (!clearLine(w.map, u.pos, next)) { u.dash = null; return false }
  u.pos = next
  if (gap(u.pos, t.pos) > 0.9) return true
  const amount = damage(TRAITS.dashDamage, 0, t.stats.armor), dir = toward({ x: 0, y: 0 }, { x: t.pos.x - u.pos.x, y: t.pos.y - u.pos.y }, 1)
  hits.push({ from: u.owner, slot: u.slot, weapon: 'track', air: false, target: t, amount, origin: { ...u.pos }, bounced: false, shove: dir })
  u.dash = null; u.repathAt = 0
  tell(w, u, 'ram')
  return true
}

/** 밀리거나 끌리는 유닛인지 */
const loose = (u: Unit): boolean => !u.boss && !unbound(u) && !u.dug && !u.hop && !u.turretUntil
/** 들이받힌 유닛을 민다. 큰 유닛과 박힌 꽃게, 떠 있는 메뚜기는 밀리지 않는다. */
export function shove(u: Unit, dir: Vec): void {
  if (loose(u)) u.knock = { x: dir.x, y: dir.y, left: TRAITS.dashPush }
}
/** 작살에 맞은 가벼운 적은 끌려오고, 무거운 적에게는 공격하러 가던 쏜 유닛이 날아간다. */
export function reel(w: World, u: Unit, t: Unit): void {
  if (w.time < u.hookReady - 1e-9 || t.hop || u.hop || !clearLine(w.map, u.pos, t.pos)) return
  const d = gap(u.pos, t.pos), pull = loose(t) && t.stats.weight <= u.stats.weight + TRAITS.hookHeavier
  const far = pull ? Math.min(TRAITS.hookPull, d - 1) : Math.min(TRAITS.hookFly, d - TRAITS.hookStop)
  if (far < 0.2 || (!pull && (u.dug || u.turretUntil || pinned(w, u) || (u.order.t !== 'attack' && u.order.t !== 'attackMove')))) return
  const it = pull ? t : u, dir = pull ? toward({ x: 0, y: 0 }, { x: u.pos.x - t.pos.x, y: u.pos.y - t.pos.y }, 1) : toward({ x: 0, y: 0 }, { x: t.pos.x - u.pos.x, y: t.pos.y - u.pos.y }, 1)
  settle(it)
  it.knock = { x: dir.x, y: dir.y, left: far }
  u.hookReady = w.time + TRAITS.hookEvery
  tell(w, it, 'hook')
}
/** 파동포에 맞은 적을 쏜 쪽에서 멀리 민다. */
export function blow(w: World, u: Unit, t: Unit): void {
  if (w.time < u.waveReady - 1e-9 || t.knock || t.stats.air || !loose(t)) return
  const dir = toward({ x: 0, y: 0 }, { x: t.pos.x - u.pos.x, y: t.pos.y - u.pos.y }, 1)
  settle(t)
  t.knock = { x: dir.x, y: dir.y, left: TRAITS.wavePush, slam: { from: u.owner, slot: u.slot, by: u.id } }
  u.waveReady = w.time + TRAITS.waveEvery
}
function slide(w: World, u: Unit, hits: Hit[]): void {
  const k = u.knock!, d = Math.min(k.left, 0.375), p = clampToMap(w.map, { x: u.pos.x + k.x * d, y: u.pos.y + k.y * d })
  if (clearLine(w.map, u.pos, p)) { u.pos = p; k.left -= d } else {
    k.left = 0
    if (k.slam) {
      hits.push({ from: k.slam.from, slot: k.slam.slot, by: k.slam.by, weapon: 'wave', air: false, target: u, amount: damage(TRAITS.slamDamage, 0, u.stats.armor), origin: { x: u.pos.x - k.x, y: u.pos.y - k.y }, bounced: false })
      stun(w, u, TRAITS.slamStun)
      tell(w, u, 'slam')
    }
  }
  if (k.left > 1e-9) return
  u.knock = null
  if (u.path.length && !u.leap) goTo(w, u, u.path[u.path.length - 1])
}

// ── 잠자리 ──────────────────────────────────────────

/** 쏜 뒤 사거리 안에서 뒤로 빠질 자리를 잡는다. away는 표적까지의 거리 */
export function startSway(w: World, u: Unit, target: Vec, away: number): void {
  if (u.leg !== 'dragonfly' || u.weapon === 'drill' || u.order.t === 'hold' || u.sway || w.time < u.swayReady) return
  const room = Math.min(TRAITS.sway, reach(u) - away)
  if (room < 0.2) return
  u.sway = { home: { ...u.pos }, out: clampToMap(w.map, toward(u.pos, target, -room)), back: false }
  u.swayReady = w.time + TRAITS.swayEvery
}
function drift(w: World, u: Unit): void {
  const s = u.sway!, to = s.back ? s.home : s.out
  if (pinned(w, u)) return
  u.pos = toward(u.pos, to, Math.min(gap(u.pos, to), (u.stats.speed / 25) * tempo(w, u) * TICK))
  if (gap(u.pos, to) < 1e-6) { if (s.back) u.sway = null; else s.back = true }
}

// ── 외바퀴 ──────────────────────────────────────────

/** 곧게 달린 만큼 빨라지는 정도(배). 크게 꺾거나 한 틱이라도 멈추면 처음부터 */
export function momentum(w: World, u: Unit): number {
  const d = gap(u.pos, u.path[0])
  if (u.leg !== 'wheel' || d < 1e-6) return 1
  const x = (u.path[0].x - u.pos.x) / d, y = (u.path[0].y - u.pos.y) / d, r = u.roll
  const straight = r && w.time - r.seen < TICK * 1.5 && r.x * x + r.y * y >= Math.cos((TRAITS.rollTurn * Math.PI) / 180)
  u.roll = { x, y, since: straight ? r.since : w.time, seen: w.time }
  return 1 + (TRAITS.rollMost - 1) * Math.min(1, (w.time - u.roll.since) / TRAITS.rollTime)
}

// ── 소금쟁이 ────────────────────────────────────────

/** 이번 틱에 겨눈 표적과의 거리를 지키며 옆으로 돈다. 막히면 반대로 돈다. */
function circle(w: World, u: Unit): void {
  const o = u.orbit, r = o ? gap(u.pos, o) : 0
  if (!o || o.seen !== w.time || u.order.t === 'hold' || r < 0.5 || pinned(w, u)) return
  const step = ((u.stats.speed / 25) * TRAITS.orbit * tempo(w, u) * TICK) / r, from = Math.atan2(u.pos.y - o.y, u.pos.x - o.x)
  for (let i = 0; i < 2; i++) {
    const a = from + step * u.spin, p = { x: o.x + Math.cos(a) * r, y: o.y + Math.sin(a) * r }, q = clampToMap(w.map, p)
    if (gap(p, q) < 1e-9 && free(w, p)) { u.pos = p; return }
    u.spin = u.spin === 1 ? -1 : 1
  }
}

// ── 도마뱀 ──────────────────────────────────────────

/** 위급해진 도마뱀은 한 번, 꼬리를 미끼로 두고 물러난다. 꼬리는 포탑처럼 명령과 유닛 수에서 빠진다. */
export function shed(w: World): void {
  for (const u of w.units.filter(u => u.leg === 'lizard' && !u.shed && !u.boss && u.hp < u.stats.hp * TRAITS.shedUnder)) {
    const id = w.nextId++, fooled = w.units.filter(x => x.side !== u.side && gap(x.pos, u.pos) <= TRAITS.shedLure && (x.eye === u.id || x.chasing === u.id || (x.order.t === 'attack' && x.order.target === u.id)))
    w.units.push({
      ...u, ...healthy(), id, leg: '', body: '', weapon: '', pos: { ...u.pos }, hp: TRAITS.shedHp, tail: u.id, share: 0, turretUntil: w.time + TRAITS.shedTime,
      stats: { ...u.stats, hp: TRAITS.shedHp, armor: 0, speed: 0, sight: 2, watt: 0, regen: 0, shield: 0, hitsGround: false, hitsAir: false },
      order: { t: 'idle' }, path: [], cooldown: Infinity, rootedUntil: 0, heldUntil: 0, dug: false, knock: null, raging: false, shutUntil: 0, jar: 0, drummed: false, healing: null, markedUntil: 0,
      chasing: null, eye: null, lure: null, veil: false, shownUntil: 0, nest: [], aimAt: null, slashed: [], struck: [], eager: false, stall: { at: { ...u.pos }, since: w.time, seen: w.time },
    })
    for (const x of fooled) x.lure = id
    u.shed = true; u.heldUntil = 0
    tell(w, u, 'shed')
    if (pinned(w, u)) continue // 봉쇄나 기절에서는 꼬리만 남는다
    const n = fooled.length, from = n ? { x: fooled.reduce((s, x) => s + x.pos.x, 0) / n, y: fooled.reduce((s, x) => s + x.pos.y, 0) / n } : nearestFoeBase(w, u.side, u.pos)
    const back = Math.atan2(u.pos.y - from.y, u.pos.x - from.x)
    let best = back, far = -1
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]) { // 막혀 있으면 가장 멀리 트인 쪽으로
      let d = 0
      while (d < TRAITS.shedFar && free(w, { x: u.pos.x + Math.cos(back + turn) * (d + 0.25), y: u.pos.y + Math.sin(back + turn) * (d + 0.25) })) d += 0.25
      if (d > far + 0.5) { best = back + turn; far = d }
    }
    u.knock = { x: Math.cos(best), y: Math.sin(best), left: TRAITS.shedFar }
  }
}

// ── 풍뎅이 ──────────────────────────────────────────

/** 격추된 풍뎅이가 땅에 닿으면 아래의 적 지상 유닛이 다친다. */
export function crash(w: World, hits: Hit[]): void {
  w.wrecks = w.wrecks.filter(f => {
    if (w.time < f.at - 1e-9) return true
    for (const v of w.units) if (v.side !== sideOf(w, f.from) && !v.stats.air && gap(v.pos, f.pos) <= TRAITS.crashRadius)
      hits.push({ from: f.from, slot: f.slot, weapon: 'beetle', air: false, target: v, amount: damage(TRAITS.crashDamage, 0, v.stats.armor), origin: f.pos, bounced: false })
    w.events.push({ t: 'leg', act: 'crash', id: f.id, side: sideOf(w, f.from), pos: { ...f.pos } })
    return false
  })
}

// ── 한 틱 ───────────────────────────────────────────

/** 뛰거나 돌진하는 중이면 그것만 한다. 그때는 true */
export function busy(w: World, u: Unit, hits: Hit[]): boolean {
  if (u.knock) slide(w, u, hits)
  if (u.hop) {
    const { from, to, at } = u.hop, k = Math.min(1, (w.time - at) / TRAITS.hopTime + 1e-9)
    u.pos = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }
    if (k >= 1) { u.pos = { ...to }; u.hop = null; tell(w, u, 'land') }
    return true
  }
  return u.dash !== null && rush(w, u, hits)
}

/** go는 이번 틱에 움직이려 하는지. 다리마다 걷고, 멈추고, 물러난다. */
export function move(w: World, u: Unit, go: boolean): void {
  if (u.turretUntil) return
  if (go) u.sway = null
  if (u.leg === 'crab') {
    if (!go || !u.path.length) {
      u.still += TICK; u.riseAt = 0
      if (!u.dug && u.still >= TRAITS.digAfter - 1e-9) { u.dug = true; tell(w, u, 'dig') }
      return
    }
    u.still = 0
    if (u.dug) {
      u.riseAt ||= w.time + TRAITS.digOut
      if (w.time < u.riseAt - 1e-9) return
      u.dug = false; u.riseAt = 0
    }
  }
  if (u.leg === 'cicada') {
    if (!go || !u.path.length) { u.still += TICK; u.riseAt = 0 } else {
      u.still = 0
      if (u.perched) {
        if (pinned(w, u)) u.riseAt = 0
        else if (!u.riseAt) { u.riseAt = w.time + TRAITS.perchOut; tell(w, u, 'rise') }
        return
      }
    }
  }
  const { x, y } = u.pos
  if (go) walk(w, u)
  else if (u.sway) drift(w, u)
  else if (u.leg === 'strider') circle(w, u)
  if (go && (u.pos.x !== x || u.pos.y !== y)) u.flewAt = w.time
}
