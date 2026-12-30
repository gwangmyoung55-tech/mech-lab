import { perch } from './wings.ts'
import { TRAITS } from '../data/parts.ts'
import type { Hit, Target } from './combat.ts'
import { free, settle } from './legs.ts'
import { clampToMap } from './path.ts'
import { veiled } from './vision.ts'
import { BASE_RADIUS, foeBases, spawnUnit, TICK, wattMax, type Side, type SimEvent, type Unit, type Vec, type World } from './world.ts'

type BodyAct = Extract<SimEvent, { t: 'body' }>['act']
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
const tell = (w: World, u: Unit, act: BodyAct, from: Vec = u.pos): void => { w.events.push({ t: 'body', act, id: u.id, side: u.side, pos: { ...u.pos }, from: { ...from } }) }

/** 다리를 잃고 포만 남은 망루인지. 명령과 스킬, 유닛 수에서 빠진다. */
export const isTurret = (u: Unit): boolean => u.turretUntil > 0
/** 명령과 스킬을 받는 유닛인지. 포탑과 드론은 스스로 움직인다. */
export const commanded = (u: Unit): boolean => !isTurret(u) && u.hive === null

// ── 방패 ────────────────────────────────────────────

/** 이 탄을 대신 막아 줄 방패. 쏜 자리에서 볼 때 맞는 아군이 방패 뒤에 있어야 한다. */
export function guardOf(w: World, h: Hit): Unit | null {
  const t = h.target
  if (!t || !h.direct || h.air) return null
  let best: Unit | null = null, near: number = TRAITS.guardReach
  for (const s of w.units) {
    if (s.body !== 'shield' || s === t || s.side !== t.side || s.hp <= 0 || s.hop || s.stats.air !== t.stats.air) continue
    const d = gap(s.pos, t.pos), front = gap(h.origin, s.pos)
    if (d > near || d < 1e-6 || front < 1e-6) continue
    const cos = ((h.origin.x - s.pos.x) * (s.pos.x - t.pos.x) + (h.origin.y - s.pos.y) * (s.pos.y - t.pos.y)) / (d * front)
    if (cos >= Math.cos((TRAITS.guardArc / 2) * (Math.PI / 180)) - 1e-9) { best = s; near = d }
  }
  if (best) tell(w, best, 'guard', h.origin)
  return best
}

// ── 전령 ────────────────────────────────────────────

/** 맞은 적에게 표식을 붙인다. 이미 붙어 있으면 시간만 늘린다. */
export function mark(w: World, u: Unit, by: Side): void {
  if (u.markedUntil <= w.time) tell(w, u, 'mark')
  u.markedUntil = w.time + TRAITS.markTime; u.markedBy = by
}

// ── 망루 ────────────────────────────────────────────

/** 부서진 망루를 포탑으로 바꾼다. 이미 포탑이었으면 false */
export function becomeTurret(w: World, u: Unit): boolean {
  if (u.body !== 'watchtower' || isTurret(u)) return false
  const fell = u.stats.air
  if (u.perched) perch(u, false) // 앉으며 얻은 방어는 다리와 함께 사라진다
  settle(u)
  if (u.hop) u.pos = { ...u.hop.to }
  if (fell) u.pos = landing(w, u.pos)
  u.hop = u.leap = u.knock = null; u.dug = false; u.riseAt = 0
  u.leg = '' // 다리가 없으니 다리의 행동도 없다
  u.order = { t: 'idle' }; u.path = []; u.chasing = null; u.share = 0
  u.stats = { ...u.stats, air: false, speed: 0 }
  u.hp = u.stats.hp * TRAITS.turretHp
  u.turretUntil = w.time + TRAITS.turretTime
  u.quietUntil = fell ? w.time + TRAITS.crashTime : 0
  tell(w, u, 'turret')
  return true
}
/** 바위나 기지 위에서 떨어졌으면 가장 가까운 빈 땅 */
function landing(w: World, at: Vec): Vec {
  for (let r = 0; r < 12; r += 0.5) for (let i = 0; i < 16; i++) {
    const a = (i / 8) * Math.PI, p = clampToMap(w.map, { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r })
    if (free(w, p)) return p
  }
  return at
}
/** 시간이 다 된 포탑은 부서진다. */
export function expire(w: World): void { for (const u of w.units) if (isTurret(u) && w.time >= u.turretUntil - 1e-9) u.hp = 0 }

// ── 곳간 ────────────────────────────────────────────

/** 곳간마다 가까이에서 가장 많이 다친 아군 하나를 고친다. 한 유닛은 한 대만 고친다. */
export function heal(w: World): void {
  const taken = new Set<Unit>()
  for (const g of w.units) {
    if (g.body !== 'granary') continue
    const before = g.healing
    let best: Unit | null = null, score = Infinity
    for (const u of w.units) {
      if (u === g || u.side !== g.side || u.hp >= u.stats.hp || !commanded(u) || taken.has(u) || gap(u.pos, g.pos) > TRAITS.healReach) continue
      const s = u.hp / u.stats.hp - (u.id === before ? 0.05 : 0) // 비슷하게 다친 둘 사이를 오가지 않는다
      if (s < score) { best = u; score = s }
    }
    g.healing = best?.id ?? null
    if (!best) continue
    taken.add(best)
    best.hp = Math.min(best.stats.hp, best.hp + TRAITS.healRate * TICK)
  }
}

// ── 싸움꾼, 자라, 촛불 ──────────────────────────────

/** 지금 쏘면 공격에 곱하는 값 */
export const rage = (u: Unit): number => (u.body === 'brawler' && u.hp < u.stats.hp * TRAITS.rageUnder ? TRAITS.rageAttack : 1)
/** 등딱지를 닫고 있는 자라인지 */
export const isShut = (w: World, u: Unit): boolean => w.time < u.shutUntil - 1e-9

/** 피해와 회복이 끝난 뒤 체력에 따라 모습을 바꾼다. */
export function change(w: World): void {
  for (const u of w.units) {
    if (u.body === 'brawler') {
      const on = rage(u) > 1
      if (on && !u.raging) tell(w, u, 'rage')
      u.raging = on
    } else if (u.body === 'turtle') {
      if (!u.shutUntil && u.hp < u.stats.hp * TRAITS.shutUnder) { u.shutUntil = w.time + TRAITS.shutTime; tell(w, u, 'shut') }
      else if (u.shutUntil && !isShut(w, u) && w.time - TICK < u.shutUntil - 1e-9) tell(w, u, 'open')
    } else if (u.body === 'candle') {
      const end = u.stats.hp * TRAITS.meltTo
      if (u.hp > end) u.hp = Math.max(end, u.hp - u.stats.hp * TRAITS.melt * TICK)
    } else if (u.stats.shield && w.time - u.hurtAt >= TRAITS.jarRest - 1e-9) u.jar = Math.min(u.stats.shield, u.jar + TRAITS.jarRate * TICK)
  }
}

// ── 고슴도치 ────────────────────────────────────────

/** 떨어지는 포탄은 쏜 적이 가까이 있어도 되갚지 않는다. */
const FALLS = new Set(['mortar', 'siege'])
/** 가까이에서 직접 쏜 적에게 돌려줄 피해를 적어 둔다. 다음 틱에 들어간다. */
export function thorns(w: World, h: Hit, dealt: number): void {
  const t = h.target, spiky = h.target ? 0 : w.players[h.base!].kit.thorn, near = h.target ? 0 : gap(h.origin, w.map.bases[h.base!]) - BASE_RADIUS
  if (spiky && dealt > 0 && h.by && !h.burn && !FALLS.has(h.weapon) && near <= TRAITS.thornReach + 1e-9) w.thorns.push({ id: h.by, from: h.base!, slot: null, air: false, origin: { x: w.map.bases[h.base!].x, y: w.map.bases[h.base!].y }, amount: dealt * spiky })
  if (!t || t.body !== 'urchin' || dealt <= 0 || h.by === undefined || h.burn || FALLS.has(h.weapon) || gap(h.origin, t.pos) > TRAITS.thornReach + 1e-9) return
  w.thorns.push({ id: h.by, from: t.owner, slot: t.slot, air: t.stats.air, origin: { ...t.pos }, amount: dealt * TRAITS.thorn })
  if (w.time - t.thornAt < 0.25 - 1e-9) return // 쉬지 않고 닿는 무기에 가시가 떨리지 않게 한다
  t.thornAt = w.time; tell(w, t, 'thorn', h.origin)
}
/** 지난 틱에 적어 둔 되갚기를 넣는다. by가 없어 다시 되갚지 못한다. */
export function prick(w: World, hits: Hit[]): void {
  for (const { id, ...h } of w.thorns) { const target = w.units.find(u => u.id === id); if (target) hits.push({ ...h, target, weapon: 'urchin', bounced: false, burn: true }) }
  w.thorns = []
}

// ── 항아리 ──────────────────────────────────────────

/** 항아리의 보호막이 막은 만큼을 돌려준다. */
export function crack(w: World, u: Unit, amount: number): number {
  const held = Math.min(u.jar, amount)
  u.jar -= held
  if (held > 0 && u.jar <= 0) tell(w, u, 'crack')
  return held
}

// ── 북잡이 ──────────────────────────────────────────

/** 틱을 시작한 자리에서 북잡이 곁에 있는 아군을 정한다. 싸우는 아군이 있으면 박자마다 북을 친다. */
export function muster(w: World): void {
  const drums = w.units.filter(u => u.body === 'drummer' && u.hp > 0), beat = Math.floor(w.time / TRAITS.drumBeat + 1e-6) > Math.floor((w.time - TICK) / TRAITS.drumBeat + 1e-6)
  for (const u of w.units) u.drummed = drums.some(d => d !== u && d.side === u.side && gap(d.pos, u.pos) <= TRAITS.drumReach + 1e-9)
  if (beat) for (const d of drums) if (w.units.some(u => u !== d && u.side === d.side && w.time - u.firedAt < 1.5 && gap(d.pos, u.pos) <= TRAITS.drumReach)) tell(w, d, 'drum')
}

// ── 너구리, 황소, 깡통 ──────────────────────────────

/** 공격하러 가는 너구리는 보이는 적이 가까우면 빨라진다. */
export function rouse(w: World, seen: Target[][]): void {
  for (const u of w.units) u.eager = u.body === 'raccoon' && (u.order.t === 'attack' || u.order.t === 'attackMove') && seen[u.side].some(t => t.unit && gap(t.pos, u.pos) <= TRAITS.eagerNear)
}
/** u가 다른 적보다 먼저 노려야 하는 황소인지 */
export const taunts = (u: Unit, t: Unit | null): boolean => t?.body === 'bull' && gap(u.pos, t.pos) <= TRAITS.tauntReach
/** 눈길을 끄는 동안 박자마다 알린다. */
export function taunt(w: World): void {
  if (Math.floor(w.time / TRAITS.tauntBeat + 1e-6) === Math.floor((w.time - TICK) / TRAITS.tauntBeat + 1e-6)) return
  for (const b of w.units) if (b.body === 'bull' && w.units.some(u => u.side !== b.side && taunts(u, b))) tell(w, b, 'taunt')
}
/** 적 가까이에서 부서진 깡통은 유닛 값의 일부를 돌려준다. */
export function eject(w: World, dead: Unit): void {
  const p = w.players[dead.owner]
  if (dead.body !== 'can' || p.out) return
  const near = w.units.some(u => u.side !== dead.side && !u.tail && gap(u.pos, dead.pos) <= TRAITS.ejectNear + 1e-9) || foeBases(w, dead.side).some(i => gap(w.map.bases[i], dead.pos) <= TRAITS.ejectNear + BASE_RADIUS)
  const amount = Math.min(TRAITS.ejectMost, dead.stats.watt * TRAITS.eject, wattMax(w, dead.owner) - p.watt)
  if (!near || amount < 0.5) return
  p.watt += amount
  w.events.push({ t: 'scrap', id: dead.id, who: dead.owner, side: dead.side, pos: { ...dead.pos }, from: { ...dead.pos }, amount })
}

// ── 도깨비 ──────────────────────────────────────────

/** 이만큼 드러나 있게 한다. */
export const expose = (w: World, u: Unit): void => { u.shownUntil = w.time + TRAITS.veilShown }
/** 틱이 끝난 뒤 숨었는지 적어 두고, 드러난 순간을 알린다. */
export function cloak(w: World): void {
  for (const u of w.units) {
    if (u.body !== 'goblin') continue
    const now = veiled(w, u)
    if (u.veil && !now) tell(w, u, 'reveal')
    u.veil = now
  }
}

// ── 고물상 ──────────────────────────────────────────

/** 부서진 유닛의 고철을 가장 가까운 상대 고물상이 줍는다. 여럿이어도 한 번이다. */
export function scrap(w: World, dead: Unit): void {
  if (dead.hive !== null) return
  let best: Unit | null = null, near: number = TRAITS.scrapReach + 1e-9
  for (const u of w.units) if (u.body === 'junker' && u.side !== dead.side && u.hp > 0 && gap(u.pos, dead.pos) <= near) { best = u; near = gap(u.pos, dead.pos) }
  if (!best) return
  const p = w.players[best.owner], amount = Math.min(TRAITS.scrapMost, dead.stats.watt * TRAITS.scrap, wattMax(w, best.owner) - p.watt)
  if (amount < 0.5 || p.out) return
  p.watt += amount
  w.events.push({ t: 'scrap', id: best.id, who: best.owner, side: best.side, pos: { ...best.pos }, from: { ...dead.pos }, amount })
}

// ── 벌통 ────────────────────────────────────────────

/** 벌통마다 빈 자리의 드론을 때맞춰 띄우고, 주인을 잃은 드론을 치운다. */
export function swarm(w: World): void {
  const hives = new Map(w.units.filter(u => u.nest.length).map(u => [u.id, u]))
  w.units = w.units.filter(u => {
    if (u.hive === null || hives.has(u.hive)) return true
    tell(w, u, 'fold')
    return false
  })
  for (const h of hives.values()) for (let i = 0; i < h.nest.length; i++) {
    if (w.units.some(u => u.hive === h.id && u.berth === i)) continue
    if (h.nest[i] < 0) h.nest[i] = w.time + TRAITS.droneBuild
    else if (w.time >= h.nest[i] - 1e-9) { launch(w, h, i); h.nest[i] = -1 }
  }
}
function launch(w: World, h: Unit, berth: number): void {
  const d = spawnUnit(w, h.owner, h.slot, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }, h.pos)!
  Object.assign(d, { leg: '', body: 'drone', weapon: 'drone', share: 0, hive: h.id, berth, hp: TRAITS.droneHp, cooldown: TRAITS.droneEvery * (0.3 + berth / 2) })
  d.stats = {
    weight: 0, load: 0, watt: 0, hp: TRAITS.droneHp, armor: 0, speed: TRAITS.droneSpeed, sight: TRAITS.droneSight * w.rules.sight, attack: TRAITS.droneAttack,
    interval: TRAITS.droneEvery, fastest: TRAITS.droneEvery, salvo: 1, minRange: 0, range: TRAITS.droneRange, splash: 0, pierce: 0, regen: 0, shield: 0, hitsGround: true, hitsAir: true, air: true, count: 1,
  }
  tell(w, d, 'launch')
}
