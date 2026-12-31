import { partName, TRAITS, WEAPONS } from '../data/parts.ts'
import type { UnitStats } from './assembly.ts'
import { becomeTurret, crack, eject, expose, guardOf, isShut, mark, rage, scrap, taunts, thorns } from './bodies.ts'
import { baseHurt, settleBases } from './bases.ts'
import { damage } from './damage.ts'
import { aloft } from './flight.ts'
import { blow, reach, reel, shove, startSway, tryDash } from './legs.ts'
import { goTo, pinned } from './movement.ts'
import { clampToMap } from './path.ts'
import { afflict, soak, stunned, tempo, unbound } from './status.ts'
import { isVisible, spotted, veiled, visibleEnemies } from './vision.ts'
import {
  BASE_ARMOR, BASE_RADIUS, baseId, baseOwner, foeBases, hasBase, sideOf, TICK,
  type Aim, type Shell, type Side, type Unit, type Vec, type Who, type World,
} from './world.ts'

export type Target = { id: number; pos: Vec; air: boolean; radius: number; unit: Unit | null; /** 공중과 지상 무기가 모두 닿는다 */ both?: boolean }
/** target이 null이면 base 지휘관의 기지를 맞힌 것 */
export type Hit = { /** 때린 지휘관 */ from: Who; base?: Who; slot: number | null; weapon: string; air: boolean; target: Unit | null; amount: number; origin: Vec; bounced: boolean; burn?: boolean; /** 쏜 유닛 */ by?: number; /** 방패가 막을 수 있는, 곧게 쏘아 맞힌 탄 */ direct?: boolean; /** 전령이 쏨 */ mark?: boolean; /** 들이받아 미는 방향 */ shove?: Vec; /** 추적포가 아군이 때린 적을 맞힘 */ assist?: boolean }

const between = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
export const canHit = (a: UnitStats, targetAir: boolean): boolean => (targetAir ? a.hitsAir : a.hitsGround)

/** 그 표적을 맞힐 수 있는지. 날고 있는 기지는 대공 무기로도, 지상 무기로도 맞힌다. */
const can = (a: UnitStats, t: Target): boolean => (t.both ? a.hitsAir || a.hitsGround : canHit(a, t.air))
const unitTarget = (u: Unit): Target => ({ id: u.id, pos: u.pos, air: u.stats.air, radius: 0, unit: u })
const baseTarget = (w: World, who: Who): Target => ({ id: baseId(who), pos: w.map.bases[who], air: false, radius: BASE_RADIUS, unit: null, both: aloft(w.players[who]) })
const gap = (u: Unit, t: Target): number => Math.max(0, between(u.pos, t.pos) - t.radius)
const inRange = (u: Unit, t: Target): boolean => { const d = gap(u, t); return d >= u.stats.minRange && d <= reach(u) }

/** 진영별로 지금 보이는 공격 대상. 한 틱에 한 번만 계산한다. */
export function seenTargets(w: World, side: Side): Target[] {
  return [...visibleEnemies(w, side).map(unitTarget), ...foeBases(w, side).map(i => baseTarget(w, i)).filter(b => isVisible(w, side, b.pos, BASE_RADIUS))]
}

/** 공격 명령을 받아들일 수 있는지. 상대 기지는 위치가 알려져 있어 보이지 않아도 된다. */
export function canOrderAttack(w: World, u: Unit, target: number): boolean {
  if (target < 0) return foeBases(w, u.side).includes(baseOwner(target)) && can(u.stats, baseTarget(w, baseOwner(target)))
  const t = w.units.find(x => x.id === target)
  return !!t && t.side !== u.side && canHit(u.stats, t.stats.air) && spotted(w, u.side, t)
}

function nearest(u: Unit, list: Target[], ok: (t: Target) => boolean): Target | null {
  let best: Target | null = null, score = Infinity
  for (const t of list) {
    if (!can(u.stats, t) || !ok(t)) continue
    const s = distance(u, t)
    if (s < score) { best = t; score = s }
  }
  return best
}
/** 고르는 순서. 기지보다 유닛이 먼저 */
const distance = (u: Unit, t: Target): number => gap(u, t) + (t.unit ? 0 : 1000)

/** 속사포와 광선포가 달아오른 정도 0–1. 쉬면 식는다. */
export function heatOf(w: World, u: Unit): number {
  const { interval, fastest } = u.stats, rest = w.time - u.firedAt
  if (u.weapon === 'saw') return w.time < u.spunUntil ? 1 : 0
  if (u.weapon === 'beam') return rest > TRAITS.focusRest + 1e-9 ? 0 : (intensity(w, u) - 1) / (TRAITS.focus - 1)
  if (fastest >= interval || rest > TRAITS.heatRest + 1e-9) return 0
  return Math.min(1, (u.heat * TRAITS.heatStep) / (interval - fastest))
}

/** 광선포가 뜨거워진 정도(배) */
export const intensity = (w: World, u: Unit): number => (u.focus ? 1 + (TRAITS.focus - 1) * Math.min(1, (w.time - u.focus.since) / TRAITS.focusTime) : 1)

/** 쏜 뒤 닿기까지 걸리는 시간(초). 없으면 바로 맞는다. */
export const FLIGHT: Record<string, number> = { mortar: 0.4, flak: 0.4, burst: 0.3, frost: 0.4, rockets: 0.6, siege: TRAITS.siegeFall, tracker: 0.35 }
/** 표적을 쫓지 않고 쏜 자리에 떨어지는 탄 */
export const FIXED = new Set(['rockets', 'siege'])
/** 방어를 뺀 피해가 공격력의 이 비율 이하면 튕긴 것으로 본다. */
const BOUNCE = 0.4
/** 한 틱에 이보다 멀리 움직인 표적은 순간이동(소환)한 것이라 탄이 쫓지 않는다. */
const JUMP = 2

type Shot = Pick<Shell, 'from' | 'slot' | 'weapon' | 'stats' | 'origin' | 'mark' | 'by'>
/** 날아가 터지는 무기인지. 맞은 자리의 효과와 소리는 터질 때 한 번만 낸다. */
export const explodes = (weapon: string): boolean => Object.hasOwn(FLIGHT, weapon)
/** 쉬지 않고 닿는 무기인지. 맞을 때마다 번쩍이거나 소리 내지 않는다. */
export const steady = (weapon: string): boolean => weapon === 'flame' || weapon === 'beam' || weapon === 'saw' || weapon === 'wave'
/** 포물선과 주먹은 방패가 못 막는다. */
const PASSES_SHIELD = new Set(['mortar', 'drill', 'hammer', 'flame', 'frost', 'rockets', 'siege', 'scythe', 'saw', 'wave'])
/** 산탄은 멀수록 흩어져 약해진다. */
const closeness = (d: number): number => 1 - (1 - TRAITS.shotLeast) * Math.min(1, Math.max(0, (d - TRAITS.shotNear) / (TRAITS.shotFar - TRAITS.shotNear)))

/** target은 맞은 유닛, 또는 맞은 기지의 주인 번호 */
function strike(w: World, s: Shot, pos: Vec, target: Unit | number | null, hits: Hit[], blockable = true, part = 1): void {
  const side = sideOf(w, s.from), unitHit = typeof target === 'number' ? null : target
  const { pierce, splash, air } = s.stats
  const assist = s.weapon === 'tracker' && !!unitHit?.struck.some(x => x.side === side && x.by !== s.by && w.time - x.at <= TRAITS.assistTime + 1e-9), attack = s.stats.attack * (assist ? 1 + TRAITS.assist : 1)
  const direct = blockable && !PASSES_SHIELD.has(s.weapon)
  const hit = (unit: Unit | null, falloff: number, straight = false) => {
    const armor = unit ? unit.stats.armor : BASE_ARMOR, extra = s.weapon === 'lance' ? armor * TRAITS.crack : 0
    hits.push({
      from: s.from, slot: s.slot, weapon: s.weapon, air, target: unit, base: unit ? undefined : target as number, origin: s.origin, direct: straight, mark: s.mark, by: s.by, assist,
      amount: damage(attack, pierce, armor, falloff) + extra * falloff, bounced: damage(attack, pierce, armor) <= attack * BOUNCE,
    })
  }
  if (target !== null) hit(unitHit, s.weapon === 'shotgun' ? closeness(between(s.origin, pos) - (unitHit ? 0 : BASE_RADIUS)) : part, direct)
  if (s.weapon === 'sniper' && unitHit) {
    // 표적 뒤로 최대 사거리까지, 같은 층의 적을 한 줄로 꿰뚫는다
    const dx = pos.x - s.origin.x, dy = pos.y - s.origin.y, d = Math.hypot(dx, dy) || 1
    for (const v of w.units) {
      if (v === target || v.side === side || v.stats.air !== unitHit.stats.air) continue
      const x = v.pos.x - s.origin.x, y = v.pos.y - s.origin.y, along = (x * dx + y * dy) / d
      if (along >= d && along <= s.stats.range && Math.abs(x * dy - y * dx) / d <= TRAITS.lineHalf) hit(v, TRAITS.lineDamage)
    }
  }
  if (splash > 0) for (const v of w.units) {
    if (v === target || v.side === side || !canHit(s.stats, v.stats.air)) continue
    const d = between(v.pos, pos)
    if (d <= splash) hit(v, 1 - 0.5 * (d / splash))
  }
}

function fire(w: World, u: Unit, t: Target, seen: Target[], hits: Hit[]): void {
  u.eye = t.id
  if (u.leg === 'strider') u.orbit = { ...t.pos, seen: w.time }
  if (u.cooldown > 1e-9 || w.time < u.quietUntil - 1e-9 || isShut(w, u)) return
  const { interval, fastest, salvo } = u.stats
  if (heatOf(w, u) === 0) u.heat = 0
  u.cooldown = Math.max(fastest, interval - u.heat * TRAITS.heatStep) / (w.time < u.spunUntil ? TRAITS.spinFast : 1)
  if (u.weapon === 'beam' && (u.focus?.id !== t.id || w.time - u.firedAt > TRAITS.focusRest + 1e-9)) u.focus = { id: t.id, since: w.time }
  u.heat++; u.firedAt = w.time; u.aimAt = t.id
  if (u.body === 'goblin') expose(w, u)

  // 여러 발을 쏘는 무기는 첫 표적부터 가까운 순서로 나눈다
  const fixed = FIXED.has(u.weapon), wide = u.weapon === 'twin' || (salvo > 1 && !fixed)
  const targets = wide ? [t, ...seen.filter(x => x.id !== t.id && can(u.stats, x) && inRange(u, x)).sort((a, b) => distance(u, a) - distance(u, b))] : [t]
  const split = u.weapon === 'twin' && targets.length > 1, count = split ? 2 : salvo
  const fresh = u.weapon === 'scythe' && !!t.unit && !u.slashed.includes(t.id)
  if (fresh) u.slashed.push(t.id)
  const stats = { ...u.stats, attack: u.stats.attack * rage(u) * (1 + u.cheered) * (fresh ? TRAITS.ambush : 1) * (split ? TRAITS.split : 1) * (u.weapon === 'beam' ? intensity(w, u) : 1), range: reach(u) }
  const shot: Shot = { from: u.owner, slot: u.slot, weapon: u.weapon, stats, origin: { ...u.pos }, mark: u.body === 'herald', by: u.id }
  // 충격파는 멀리 갈수록 약해진다
  const wane = (x: Target): number => u.weapon === 'hammer' ? 1 - (1 - TRAITS.quakeFar) * Math.min(1, gap(u, x) / stats.range) : 1
  const arc = u.weapon === 'flame' ? TRAITS.flameArc : u.weapon === 'hammer' ? TRAITS.quakeArc : 0
  if (arc) { // 표적 쪽 부채꼴 안의 적이 모두 맞는다
    const dx = t.pos.x - u.pos.x, dy = t.pos.y - u.pos.y, d = Math.hypot(dx, dy) || 1, cos = Math.cos((arc / 2) * (Math.PI / 180))
    for (const x of seen) {
      const far = between(u.pos, x.pos)
      if (x.id !== t.id && can(u.stats, x) && inRange(u, x) && ((x.pos.x - u.pos.x) * dx + (x.pos.y - u.pos.y) * dy) / (d * (far || 1)) >= cos) strike(w, shot, x.pos, x.unit ?? baseOwner(x.id), hits, true, wane(x))
    }
  }
  if (u.weapon === 'saw') for (const x of seen) if (x.id !== t.id && can(u.stats, x) && inRange(u, x)) strike(w, shot, x.pos, x.unit ?? baseOwner(x.id), hits) // 둘레의 적을 모두 벤다
  const aims = Array.from({ length: count }, (_, i): Aim => {
    const x = targets[i % targets.length], base = u.weapon === 'fist' ? TRAITS.fistFly : FLIGHT[u.weapon] ?? 0, flight = base && base + i * TRAITS.stagger, shell = flight ? w.nextId++ : 0
    const to = { ...x.pos }
    if (u.weapon === 'rockets') { const a = w.rng() * Math.PI * 2, r = Math.sqrt(w.rng()) * TRAITS.scatter; to.x += Math.cos(a) * r; to.y += Math.sin(a) * r }
    if (u.weapon === 'siege') w.events.push({ t: 'warn', side: u.side, pos: to, radius: u.stats.splash, time: flight })
    if (u.weapon === 'fist') w.shells.push({ ...shot, id: shell, at: w.time + flight, target: x.id, pos: { ...u.pos }, fixed: false, fist: { since: w.time, turn: { ...to }, back: false, hit: [] } })
    else if (flight) w.shells.push({ ...shot, id: shell, at: w.time + flight, target: x.id, pos: { ...to }, fixed })
    else strike(w, shot, x.pos, x.unit ?? baseOwner(x.id), hits, true, wane(x))
    return { target: x.id, to, air: x.air, flight, shell }
  })
  w.events.push({
    t: 'shot', by: u.id, side: u.side, weapon: u.weapon, from: { ...u.pos }, to: { ...t.pos },
    fromAir: u.stats.air, toAir: t.air, splash: u.stats.splash, target: t.id, flight: aims[0].flight, aims,
  })
  startSway(w, u, t.pos, gap(u, t))
}

/** 딱총포가 가까이 떨어질 적의 포탄을 하나씩 쏘아 떨어뜨린다. 공성포탄은 한 번 약해지기만 한다. */
export function parry(w: World): void {
  for (const u of w.units) {
    if (u.weapon !== 'popgun' || w.time < u.parryReady - 1e-9 || u.hop || stunned(w, u)) continue
    let best: Shell | null = null
    for (const s of w.shells) if (!s.fist && !s.dented && sideOf(w, s.from) !== u.side && between(s.pos, u.pos) <= TRAITS.parryReach && (!best || s.at < best.at)) best = s
    if (!best) continue
    const hit = best, gone = hit.weapon !== 'siege'
    if (gone) w.shells = w.shells.filter(s => s !== hit)
    else { hit.dented = true; hit.stats = { ...hit.stats, attack: hit.stats.attack * TRAITS.parryPart } }
    u.parryReady = w.time + TRAITS.parryEvery
    w.events.push({ t: 'parry', id: u.id, side: u.side, pos: { ...u.pos }, shell: hit.id, gone, at: { ...hit.pos } })
  }
}

/** 주먹을 한 틱 옮기며 길 위의 적을 때린다. 갈 때와 올 때 한 번씩 맞는다. 다 돌아왔으면 false */
function punch(w: World, s: Shell, hits: Hit[]): boolean {
  const f = s.fist!, by = w.units.find(u => u.id === s.by), t = w.units.find(u => u.id === s.target)
  if (f.back && !by) return false
  if (!f.back && t && between(t.pos, f.turn) <= JUMP) f.turn = { ...t.pos }
  const k = Math.min(1, (w.time - f.since) / TRAITS.fistFly + 1e-9), [a, b] = f.back ? [f.turn, by!.pos] : [s.origin, f.turn]
  const from = s.pos, to = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }, dx = to.x - from.x, dy = to.y - from.y, len = dx * dx + dy * dy
  for (const u of w.units) {
    if (u.side === sideOf(w, s.from) || !canHit(s.stats, u.stats.air) || f.hit.includes(u.id)) continue
    const at = len ? Math.min(1, Math.max(0, ((u.pos.x - from.x) * dx + (u.pos.y - from.y) * dy) / len)) : 0
    if (between(u.pos, { x: from.x + dx * at, y: from.y + dy * at }) > TRAITS.fistHalf) continue
    f.hit.push(u.id); strike(w, s, u.pos, u, hits, !f.back)
  }
  s.pos = to
  if (s.target < 0 && !f.hit.includes(s.target) && (f.back || k >= 1) && hasBase(w, baseOwner(s.target))) { f.hit.push(s.target); strike(w, s, f.turn, baseOwner(s.target), hits) }
  if (k < 1) return true
  if (f.back) return false
  f.back = true; f.since = w.time; f.hit = []
  return true
}

/** 날아가는 탄을 표적에 맞춰 옮기고, 때가 된 탄을 터뜨린다. */
export function landShells(w: World, hits: Hit[]): void {
  w.shells = w.shells.filter(s => {
    if (s.fist) return punch(w, s, hits)
    if (s.fixed) {
      if (w.time < s.at - 1e-9) return true
      strike(w, s, s.pos, foeBases(w, sideOf(w, s.from)).find(i => between(s.pos, w.map.bases[i]) <= BASE_RADIUS + s.stats.splash / 2) ?? null, hits)
      return false
    }
    const unit = w.units.find(u => u.id === s.target)
    let tracked = unit && between(unit.pos, s.pos) <= JUMP ? unit : null
    if (!tracked && s.weapon === 'flak') { // 미사일은 가까운 다른 적을 다시 쫓는다
      let best = TRAITS.seek
      for (const v of w.units) if (v.side !== sideOf(w, s.from) && canHit(s.stats, v.stats.air) && !veiled(w, v) && between(v.pos, s.pos) <= best) { tracked = v; best = between(v.pos, s.pos) }
      if (tracked) s.target = tracked.id
    }
    if (tracked) s.pos = { ...tracked.pos }
    else if (s.target < 0 && hasBase(w, baseOwner(s.target))) { const { x, y } = w.map.bases[baseOwner(s.target)]; s.pos = { x, y } } // 날아가는 기지도 따라간다
    else if (s.target >= 0) s.target = 0 // 잃은 표적은 다시 쫓지 않는다. 유닛 번호는 1부터다.
    if (w.time < s.at - 1e-9) return true
    strike(w, s, s.pos, s.target < 0 ? (hasBase(w, baseOwner(s.target)) ? baseOwner(s.target) : null) : tracked, hits)
    if (s.weapon === 'mortar' && s.slot !== null && s.target >= 0) {
      w.fires.push({ until: w.time + TRAITS.fireTime, from: s.from, slot: s.slot, pos: { ...s.pos } })
      w.events.push({ t: 'fire', side: sideOf(w, s.from), pos: { ...s.pos }, radius: TRAITS.fireRadius, time: TRAITS.fireTime })
    }
    return false
  })
}

/** 불타는 자리에 선 적 지상 유닛이 탄다. 겹친 불은 먼저 붙은 하나만 센다. */
export function burn(w: World, hits: Hit[]): void {
  w.fires = w.fires.filter(f => w.time <= f.until + 1e-9)
  for (const u of w.units) {
    if (u.stats.air) continue
    const f = w.fires.find(f => sideOf(w, f.from) !== u.side && w.time < f.until - 1e-9 && between(f.pos, u.pos) <= TRAITS.fireRadius)
    if (f) hits.push({ from: f.from, slot: f.slot, weapon: 'mortar', air: false, target: u, amount: TRAITS.fireDps * TICK, origin: f.pos, bounced: false, burn: true })
  }
}

function chase(w: World, u: Unit, to: Vec): void {
  if (w.time < u.repathAt) return
  u.repathAt = w.time + 0.5
  goTo(w, u, to)
}

/** 유닛의 이번 틱 행동. 움직여야 하면 true. */
export function act(w: World, u: Unit, seen: Target[], hits: Hit[]): boolean {
  const o = u.order
  u.pace = 1
  if (u.hive !== null) return buzz(w, u, seen, hits)
  if (u.weapon === 'aegis') return escort(w, u, seen)
  const drawn = (): Target | null => nearest(u, seen, x => inRange(u, x) && taunts(u, x.unit)) ?? nearest(u, seen, x => inRange(u, x))
  if (o.t === 'move') {
    const t = u.leg === 'biped' ? drawn() : null
    if (t) { fire(w, u, t, seen, hits); u.pace = TRAITS.strafe }
    return true
  }
  const bait = u.lure === null ? undefined : seen.find(x => x.id === u.lure)
  if (bait && can(u.stats, bait) && inRange(u, bait)) { fire(w, u, bait, seen, hits); return false }
  if (tryDash(w, u, seen.flatMap(x => (x.unit && !x.air ? [x.unit] : [])))) return false

  if (o.t === 'attack') {
    const isBase = o.target < 0
    const alive = isBase ? hasBase(w, baseOwner(o.target)) : w.units.some(x => x.id === o.target)
    const t = seen.find(x => x.id === o.target) ?? (isBase ? baseTarget(w, baseOwner(o.target)) : null)
    if (!alive || (!t && !u.path.length)) { u.order = { t: 'idle' }; u.path = []; return false }
    const up = t?.unit && !can(u.stats, t) // 앉거나 떠서 맞힐 수 없게 된 매미. 명령은 지키며 다른 적을 쏜다
    if (!t) return true // 놓친 적은 마지막으로 본 곳까지 쫓아간다.
    if (!up && inRange(u, t) && seen.some(x => x.id === t.id)) { fire(w, u, t, seen, hits); return false }
    if (gap(u, t) >= u.stats.minRange && !(up && inRange(u, t))) { chase(w, u, t.pos); return true }
  }

  const t = drawn()
  if (t) { fire(w, u, t, seen, hits); return false }
  if (o.t !== 'attackMove') return false

  // 한번 쫓기로 한 적은 놓쳐도 마지막으로 본 곳까지 간다. 도중에 돌아서면 능선 앞에서 맴돈다.
  const ok = (x: Target) => gap(u, x) >= u.stats.minRange
  const near = seen.find(x => x.id === u.chasing && can(u.stats, x) && ok(x)) ?? null
  const lost = u.chasing !== null && !near && u.path.length > 0 && (u.chasing < 0 ? hasBase(w, baseOwner(u.chasing)) : w.units.some(x => x.id === u.chasing))
  const next = nearest(u, seen, x => ok(x) && taunts(u, x.unit)) ?? near ?? (lost ? null : nearest(u, seen, x => ok(x) && gap(u, x) <= Math.max(reach(u), u.stats.sight)))
  if (next) { if (u.chasing !== next.id) u.repathAt = 0; u.chasing = next.id; chase(w, u, next.pos) }
  else if (u.chasing !== null && !lost) { u.chasing = null; goTo(w, u, o.to) }
  return true
}

/** 방벽탑: 적이 가까우면 둘레 아군에게 보호막을 씌우고, 부대보다 앞서 나가지 않는다. 움직여야 하면 true */
function escort(w: World, u: Unit, seen: Target[]): boolean {
  const mates = w.units.filter(x => x !== u && x.side === u.side && x.weapon !== 'aegis'), near = mates.filter(x => between(x.pos, u.pos) <= reach(u))
  if (u.cooldown <= 1e-9 && w.time >= u.quietUntil - 1e-9 && near.length && seen.some(t => gap(u, t) <= TRAITS.wardAlert)) {
    u.cooldown = u.stats.interval; u.firedAt = w.time
    for (const x of [u, ...near]) { x.ward = TRAITS.ward; x.wardUntil = w.time + TRAITS.wardTime }
    w.events.push({ t: 'ward', id: u.id, side: u.side, pos: { ...u.pos }, radius: reach(u) })
  }
  const o = u.order
  if (o.t !== 'attackMove') return o.t === 'move'
  const ahead = mates.filter(x => (x.order.t === 'attackMove' || x.order.t === 'attack') && between(x.pos, u.pos) <= TRAITS.wardFollow).map(x => between(x.pos, o.to))
  return !ahead.length || between(u.pos, o.to) - Math.min(...ahead) >= TRAITS.wardBehind
}

/** 드론: 벌통이 노리는 적을, 없으면 가까운 적을 맴돌며 쏜다. 벌통에서 멀리 나가지 않는다. 움직임까지 여기서 끝낸다. */
function buzz(w: World, u: Unit, seen: Target[], hits: Hit[]): boolean {
  const h = w.units.find(x => x.id === u.hive)
  if (!h) return false
  if (between(u.pos, h.pos) > TRAITS.droneReach + TRAITS.droneRange) u.pos = { ...h.pos } // 벌통이 소환됐다
  const near = seen.filter(t => between(h.pos, t.pos) - t.radius <= TRAITS.droneReach + u.stats.range)
  const t = near.find(x => x.id === h.aimAt) ?? nearest(u, near, () => true)
  const turn = w.time * 1.8 + u.berth * Math.PI + h.id, mid = t ? t.pos : h.pos, r = t ? t.radius + 1.6 : 1.3
  let to = { x: mid.x + Math.cos(turn) * r, y: mid.y + Math.sin(turn) * r }
  const out = between(to, h.pos)
  if (out > TRAITS.droneReach) to = { x: h.pos.x + ((to.x - h.pos.x) * TRAITS.droneReach) / out, y: h.pos.y + ((to.y - h.pos.y) * TRAITS.droneReach) / out }
  const d = between(u.pos, to), k = d < 1e-6 ? 0 : Math.min(1, ((u.stats.speed / 25) * tempo(w, u) * TICK) / d)
  if (!pinned(w, u)) u.pos = clampToMap(w.map, { x: u.pos.x + (to.x - u.pos.x) * k, y: u.pos.y + (to.y - u.pos.y) * k })
  if (t && inRange(u, t)) fire(w, u, t, seen, hits)
  return false
}

/** 기지의 포가 가장 가까운 적을 쏜다. 대공 미사일은 공중을 먼저 고른다. */
export function baseFire(w: World, who: Who, seen: Target[], hits: Hit[]): void {
  const p = w.players[who], base = w.map.bases[who], { side } = p, { gun } = p.kit, from = { x: base.x, y: base.y }
  p.baseCooldown = Math.max(0, p.baseCooldown - TICK)
  if (p.baseCooldown > 1e-9) return
  const far = (u: Unit): number => between(u.pos, base) - BASE_RADIUS
  const near = seen.flatMap(t => (t.unit && (t.unit.stats.air ? gun.air : gun.ground) && far(t.unit) <= gun.range && far(t.unit) >= gun.minRange ? [t.unit] : []))
  if (!near.length) return
  const first = (u: Unit): number => far(u) - (gun.airAttack && u.stats.air ? 100 : 0), best = near.reduce((a, b) => (first(b) <= first(a) ? b : a))
  p.baseCooldown = gun.interval
  const power = (u: Unit): number => (u.stats.air ? gun.airAttack ?? gun.attack : gun.attack), weapon = gun.slow ? 'tesla' : gun.look
  const targets = gun.all ? [best, ...near.filter(u => u !== best)] : [best], shell = gun.flight ? w.nextId++ : 0
  if (gun.flight) {
    const stats = { attack: power(best), pierce: gun.pierce, splash: gun.splash, range: gun.range, air: false, hitsAir: gun.air, hitsGround: gun.ground } as UnitStats
    w.shells.push({ id: shell, at: w.time + gun.flight, from: who, slot: null, weapon, stats, origin: from, by: 0, mark: false, target: best.id, pos: { ...best.pos }, fixed: false })
  } else for (const u of targets) {
    const amount = damage(power(u), gun.pierce, u.stats.armor)
    hits.push({ from: who, slot: null, weapon, air: false, target: u, direct: !gun.all, amount, origin: from, bounced: amount <= power(u) * BOUNCE })
  }
  w.events.push({
    t: 'shot', by: null, side, weapon: gun.look, from, to: { ...best.pos }, fromAir: false, toAir: best.stats.air, splash: gun.splash, target: best.id, flight: gun.flight,
    aims: targets.map(u => ({ target: u.id, to: { ...u.pos }, air: u.stats.air, flight: gun.flight, shell })),
  })
}

/** 한 틱의 피해를 한꺼번에 적용해 처리 순서에 따른 유불리를 없앤다. */
export function resolveHits(w: World, hits: Hit[]): void {
  const all: Hit[] = []
  for (const h of hits) {
    const guard = guardOf(w, h)
    if (!guard) { all.push(h); continue }
    all.push({ ...h, amount: h.amount * (1 - TRAITS.guardPart) }, { ...h, target: guard, amount: h.amount * TRAITS.guardPart, mark: false })
  }
  for (const h of all) if (h.target && isShut(w, h.target)) h.amount *= TRAITS.shutPart
  for (const h of all) if (!h.target) h.amount = baseHurt(w, h.base!, h.amount)
  const drained = new Map<number, number>()
  for (const h of all) {
    const who = h.target ? h.target.owner : h.base!, foe = w.players[who]
    const hp = h.target ? h.target.hp : foe.baseHp
    if (h.target && h.amount > 0) { h.target.hurtAt = w.time; if (h.target.body === 'goblin') expose(w, h.target) }
    const past = h.target ? soak(h.target, h.amount) : h.amount, held = h.target ? crack(w, h.target, past) : 0
    const left = past - held, dealt = held + Math.max(0, Math.min(left, hp))
    const by = h.by === undefined ? undefined : w.units.find(u => u.id === h.by), fell = !!h.target && hp > 0 && h.target.hp <= left
    if (h.target) h.target.hp -= left
    else { foe.baseHp -= h.amount; foe.hitBy[h.from] += dealt; foe.struckAt[h.from] = w.time }
    foe.hurtAt[h.from] = w.time
    if (h.slot !== null) w.players[h.from].tally.dealtBySlot[h.slot] += dealt
    const source = h.slot === null ? 'base' : h.weapon
    foe.tally.takenFromWeapon[source] = (foe.tally.takenFromWeapon[source] ?? 0) + dealt
    if (h.air) foe.tally.lostToAir += dealt
    if (h.weapon === 'saw' && fell && by && h.target!.hive === null && !h.target!.tail) by.spunUntil = w.time + TRAITS.spinTime
    thorns(w, h, dealt)
    if (h.burn) continue
    if (h.target && h.by !== undefined) h.target.struck = [...h.target.struck.filter(x => x.by !== h.by && w.time - x.at <= TRAITS.assistTime), { by: h.by, side: sideOf(w, h.from), at: w.time }]
    if (h.weapon === 'leech' && h.target && h.by) drained.set(h.by, (drained.get(h.by) ?? 0) + dealt * TRAITS.leech)
    if (h.mark && h.target) mark(w, h.target, sideOf(w, h.from))
    if (h.shove && h.target) shove(h.target, h.shove)
    if (h.weapon === 'drill' && h.target && !h.target.boss && !unbound(h.target)) h.target.heldUntil = w.time + TRAITS.hold
    if (h.weapon === 'harpoon' && h.target && h.target.hp > 0 && by && by.hp > 0) reel(w, by, h.target)
    if (h.weapon === 'wave' && h.target && h.target.hp > 0 && by && by.hp > 0) blow(w, by, h.target)
    afflict(w, h)
    w.events.push({
      t: 'hit', target: h.target ? h.target.id : baseId(who), side: foe.side, weapon: h.weapon, from: { ...h.origin },
      to: { ...(h.target ? h.target.pos : w.map.bases[who]) }, air: !!h.target?.stats.air, amount: h.amount, bounced: h.bounced, assist: !!h.assist,
    })
  }
  for (const u of w.units) if (drained.has(u.id) && u.hp > 0) u.hp = Math.max(u.hp, Math.min(u.stats.hp, u.hp + drained.get(u.id)!))
  for (const u of w.units) if (u.hp <= 0) {
    if (u.leg === 'beetle') w.wrecks.push({ id: u.id, at: w.time + TRAITS.crashTime, from: u.owner, slot: u.slot, pos: { ...u.pos } })
    if (becomeTurret(w, u)) continue
    scrap(w, u); eject(w, u)
    w.events.push({ t: 'death', id: u.id, side: u.side, pos: { ...u.pos }, air: u.stats.air, watt: u.stats.watt, leg: u.leg, marked: w.time < u.markedUntil })
  }
  w.units = w.units.filter(u => u.hp > 0)
  settleBases(w)
}

const COUNTER: Record<string, string> = {
  drill: '다가오기 전에 멀리서 쏘거나 공중 유닛을 써 보세요.',
  rapid: '방어가 높은 몸통이면 피해가 크게 줄어요.',
  twin: '방어가 높은 몸통이나 사거리가 긴 무기가 좋아요.',
  flak: '지상 유닛을 섞으면 대공미사일이 힘을 못 써요.',
  sniper: '한 줄로 서지 말고, 시야를 밝히는 적부터 잡거나 빠른 유닛으로 파고드세요.',
  shotgun: '5칸 밖에서 쏘거나 공중 유닛을 써 보세요.',
  lance: '방어보다 체력이 높은 유닛이나 값싼 유닛 여럿이 좋아요.',
  leech: '한 기씩 몰아 쏘아 회복할 틈을 주지 마세요.',
  burst: '유닛을 흩어 놓거나 3칸 안으로 파고드세요.',
  flame: '3칸 반 밖에서 쏘거나 서로 떨어져 서세요.',
  hammer: '다가오기 전에 멀리서 쏘거나 공중 유닛을 써 보세요.',
  jammer: '교란포부터 잡거나 값싼 유닛 여럿으로 나눠 덤비세요.',
  frost: '유닛을 흩어 놓거나 3칸 안으로 파고드세요.',
  beam: '오래 맞지 않게 앞뒤 유닛을 바꾸거나 값싼 유닛 여럿으로 나눠 맞으세요.',
  rockets: '계속 움직이거나 3칸 안으로 파고드세요.',
  harpoon: '무거운 유닛을 앞세우거나 바위를 끼고 싸우고, 공중 유닛을 써 보세요.',
  scythe: '첫 공격만 두 배라 체력이 높은 유닛을 앞세우고, 2칸 밖에서 쏘아 보세요.',
  popgun: '방어가 높은 몸통을 앞세우고, 저격포처럼 바로 맞는 무기를 써 보세요.',
  saw: '값싼 유닛을 몰아넣지 말고, 단단한 몸통을 앞세우거나 3칸 밖에서 쏘아 보세요.',
  fist: '한 줄로 서지 말고, 공중 유닛을 써 보세요.',
  tracker: '여럿이 한 유닛을 몰아 쏘지 못하게 앞뒤 유닛을 바꾸거나 추적포부터 잡으세요.',
  wave: '바위를 등지고 싸우지 말고, 4칸 밖에서 쏘아 보세요.',
  siege: '바닥에 표시가 뜨면 1.5초 안에 비키고, 6칸 안으로 파고드세요.',
  track: '돌진은 3칸 안으로 붙거나 공중 유닛으로 피할 수 있어요.',
  moth: '나방은 지나갈 때만 폭탄을 떨어뜨려요. 대공 무기로 막거나 흩어지세요.',
  beetle: '풍뎅이는 내 부대 위로 오기 전에 격추하세요.',
  urchin: '4칸 밖에서 쏘거나 박격포를 써 보세요. 되갚기는 가까이 쏜 적에게만 와요.',
  drone: '드론은 벌통을 부수면 함께 사라져요. 벌통부터 노리거나 공중을 쏘는 무기를 섞어 보세요.',
  mortar: '불이 붙은 자리에서 비키고, 유닛을 흩어 놓거나 공중 유닛을 써 보세요.',
}

/** 진 이유를 다음 조립에 쓸 수 있는 문장으로 바꾼다. */
export function lossHints(w: World, who: Who): string[] {
  const { tally, deck } = w.players[who], hints: string[] = []
  const total = Object.values(tally.takenFromWeapon).reduce((a, b) => a + b, 0)
  if (total <= 0) return hints
  const antiAir = deck.some(b => b && WEAPONS[b.weapon]?.hitsAir)
  if (tally.lostToAir / total >= 0.4 && !antiAir) hints.push('공중을 공격할 수 있는 무기가 없었어요.')
  for (const [id, n] of Object.entries(tally.takenFromWeapon))
    if (id !== 'base' && n / total >= 0.5) hints.push(`받은 피해의 ${Math.round((n / total) * 100)}%가 ${partName(id)}에서 나왔어요. ${COUNTER[id] ?? ''}`.trim())
  return hints
}
