import { partName, WEAPONS } from '../data/parts.ts'
import type { UnitStats } from './assembly.ts'
import { damage } from './damage.ts'
import { goTo } from './movement.ts'
import { isVisible, visibleEnemies } from './vision.ts'
import {
  BASE_ARMOR, BASE_ATTACK, BASE_INTERVAL, BASE_RADIUS, BASE_RANGE, baseId, hasBase, other, TICK,
  type Shell, type Side, type Unit, type Vec, type World,
} from './world.ts'

type Target = { id: number; pos: Vec; air: boolean; radius: number; unit: Unit | null }
export type Hit = { from: Side; slot: number | null; weapon: string; air: boolean; target: Unit | null; amount: number; origin: Vec; bounced: boolean }

const between = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
export const canHit = (a: UnitStats, targetAir: boolean): boolean => (targetAir ? a.hitsAir : a.hitsGround)

const unitTarget = (u: Unit): Target => ({ id: u.id, pos: u.pos, air: u.stats.air, radius: 0, unit: u })
const baseTarget = (w: World, side: Side): Target => ({ id: baseId(side), pos: w.map.bases[side], air: false, radius: BASE_RADIUS, unit: null })
const gap = (u: Unit, t: Target): number => Math.max(0, between(u.pos, t.pos) - t.radius)
const inRange = (u: Unit, t: Target): boolean => { const d = gap(u, t); return d >= u.stats.minRange && d <= u.stats.range }

/** 진영별로 지금 보이는 공격 대상. 한 틱에 한 번만 계산한다. */
export function seenTargets(w: World, side: Side): Target[] {
  const foe = other(side), base = baseTarget(w, foe)
  const list = visibleEnemies(w, side).map(unitTarget)
  if (hasBase(w, foe) && isVisible(w, side, base.pos, BASE_RADIUS)) list.push(base)
  return list
}

/** 공격 명령을 받아들일 수 있는지. 상대 기지는 위치가 알려져 있어 보이지 않아도 된다. */
export function canOrderAttack(w: World, u: Unit, target: number): boolean {
  if (target === baseId(other(u.side))) return hasBase(w, other(u.side)) && canHit(u.stats, false)
  const t = w.units.find(x => x.id === target)
  return !!t && t.side !== u.side && canHit(u.stats, t.stats.air) && isVisible(w, u.side, t.pos)
}

function nearest(u: Unit, list: Target[], ok: (t: Target) => boolean): Target | null {
  let best: Target | null = null, score = Infinity
  for (const t of list) {
    if (!canHit(u.stats, t.air) || !ok(t)) continue
    const s = gap(u, t) + (t.unit ? 0 : 1000) // 기지보다 유닛이 먼저
    if (s < score) { best = t; score = s }
  }
  return best
}

/** 쏜 뒤 닿기까지 걸리는 시간(초). 없으면 바로 맞는다. */
export const FLIGHT: Record<string, number> = { mortar: 0.4, flak: 0.4 }
/** 방어를 뺀 피해가 공격력의 이 비율 이하면 튕긴 것으로 본다. */
const BOUNCE = 0.4
/** 한 틱에 이보다 멀리 움직인 표적은 순간이동(소환)한 것이라 탄이 쫓지 않는다. */
const JUMP = 2

type Shot = Pick<Shell, 'from' | 'slot' | 'weapon' | 'stats' | 'origin'>

function strike(w: World, s: Shot, pos: Vec, target: Unit | 'base' | null, hits: Hit[]): void {
  const { attack, pierce, splash, air } = s.stats
  const hit = (unit: Unit | null, falloff: number) => {
    const armor = unit ? unit.stats.armor : BASE_ARMOR
    hits.push({
      from: s.from, slot: s.slot, weapon: s.weapon, air, target: unit, origin: s.origin,
      amount: damage(attack, pierce, armor, falloff), bounced: damage(attack, pierce, armor) <= attack * BOUNCE,
    })
  }
  if (target) hit(target === 'base' ? null : target, 1)
  if (splash > 0) for (const v of w.units) {
    if (v === target || v.side === s.from || !canHit(s.stats, v.stats.air)) continue
    const d = between(v.pos, pos)
    if (d <= splash) hit(v, 1 - 0.5 * (d / splash))
  }
}

function fire(w: World, u: Unit, t: Target, hits: Hit[]): void {
  if (u.cooldown > 1e-9) return
  u.cooldown = u.stats.interval
  const flight = FLIGHT[u.weapon] ?? 0
  const shot: Shot = { from: u.side, slot: u.slot, weapon: u.weapon, stats: u.stats, origin: { ...u.pos } }
  if (flight > 0) w.shells.push({ ...shot, at: w.time + flight, target: t.id, pos: { ...t.pos } })
  else strike(w, shot, t.pos, t.unit ?? 'base', hits)
  w.events.push({
    t: 'shot', by: u.id, side: u.side, weapon: u.weapon, from: { ...u.pos }, to: { ...t.pos },
    fromAir: u.stats.air, toAir: t.air, splash: u.stats.splash, target: t.id, flight,
  })
}

/** 날아가는 탄을 표적에 맞춰 옮기고, 때가 된 탄을 터뜨린다. */
export function landShells(w: World, hits: Hit[]): void {
  w.shells = w.shells.filter(s => {
    const unit = w.units.find(u => u.id === s.target)
    const tracked = unit && between(unit.pos, s.pos) <= JUMP ? unit : null
    if (tracked) s.pos = { ...tracked.pos }
    else if (s.target >= 0) s.target = 0 // 잃은 표적은 다시 쫓지 않는다. 유닛 번호는 1부터다.
    if (w.time < s.at - 1e-9) return true
    strike(w, s, s.pos, s.target < 0 ? 'base' : tracked, hits)
    return false
  })
}

function chase(w: World, u: Unit, to: Vec): void {
  if (w.time < u.repathAt) return
  u.repathAt = w.time + 0.5
  goTo(w, u, to)
}

/** 유닛의 이번 틱 행동. 움직여야 하면 true. */
export function act(w: World, u: Unit, seen: Target[], hits: Hit[]): boolean {
  u.cooldown = Math.max(0, u.cooldown - TICK)
  const o = u.order
  if (o.t === 'move') return true

  if (o.t === 'attack') {
    const isBase = o.target < 0
    const alive = isBase || w.units.some(x => x.id === o.target)
    const t = seen.find(x => x.id === o.target) ?? (isBase ? baseTarget(w, other(u.side)) : null)
    if (!alive || (!t && !u.path.length)) { u.order = { t: 'idle' }; u.path = []; return false }
    if (!t) return true // 놓친 적은 마지막으로 본 곳까지 쫓아간다.
    if (inRange(u, t) && seen.some(x => x.id === t.id)) { fire(w, u, t, hits); return false }
    if (gap(u, t) >= u.stats.minRange) { chase(w, u, t.pos); return true }
  }

  const t = nearest(u, seen, x => inRange(u, x))
  if (t) { fire(w, u, t, hits); return false }
  if (o.t !== 'attackMove') return false

  // 한번 쫓기로 한 적은 놓쳐도 마지막으로 본 곳까지 간다. 도중에 돌아서면 능선 앞에서 맴돈다.
  const ok = (x: Target) => gap(u, x) >= u.stats.minRange
  const near = seen.find(x => x.id === u.chasing && canHit(u.stats, x.air) && ok(x)) ?? null
  const lost = u.chasing !== null && !near && u.path.length > 0 && (u.chasing < 0 || w.units.some(x => x.id === u.chasing))
  const next = near ?? (lost ? null : nearest(u, seen, x => ok(x) && gap(u, x) <= Math.max(u.stats.range, u.stats.sight)))
  if (next) { if (u.chasing !== next.id) u.repathAt = 0; u.chasing = next.id; chase(w, u, next.pos) }
  else if (u.chasing !== null && !lost) { u.chasing = null; goTo(w, u, o.to) }
  return true
}

export function baseFire(w: World, side: Side, seen: Target[], hits: Hit[]): void {
  const p = w.players[side], base = w.map.bases[side]
  p.baseCooldown = Math.max(0, p.baseCooldown - TICK)
  if (p.baseCooldown > 1e-9) return
  let best: Unit | null = null, bd = BASE_RANGE + BASE_RADIUS
  for (const t of seen) if (t.unit && between(t.pos, base) <= bd) { best = t.unit; bd = between(t.pos, base) }
  if (!best) return
  p.baseCooldown = BASE_INTERVAL
  hits.push({ from: side, slot: null, weapon: 'base', air: false, target: best, amount: damage(BASE_ATTACK, 0, best.stats.armor), origin: { ...base }, bounced: damage(BASE_ATTACK, 0, best.stats.armor) <= BASE_ATTACK * BOUNCE })
  w.events.push({ t: 'shot', by: null, side, weapon: 'base', from: { ...base }, to: { ...best.pos }, fromAir: false, toAir: best.stats.air, splash: 0, target: best.id, flight: 0 })
}

/** 한 틱의 피해를 한꺼번에 적용해 처리 순서에 따른 유불리를 없앤다. */
export function resolveHits(w: World, hits: Hit[]): void {
  for (const h of hits) {
    const foe = w.players[other(h.from)]
    const hp = h.target ? h.target.hp : foe.baseHp
    const dealt = Math.max(0, Math.min(h.amount, hp))
    if (h.target) h.target.hp -= h.amount
    else foe.baseHp -= h.amount
    if (h.slot !== null) w.players[h.from].tally.dealtBySlot[h.slot] += dealt
    foe.tally.takenFromWeapon[h.weapon] = (foe.tally.takenFromWeapon[h.weapon] ?? 0) + dealt
    if (h.air) foe.tally.lostToAir += dealt
    w.events.push({
      t: 'hit', target: h.target ? h.target.id : baseId(other(h.from)), side: other(h.from), weapon: h.weapon, from: { ...h.origin },
      to: { ...(h.target ? h.target.pos : w.map.bases[other(h.from)]) }, air: !!h.target?.stats.air, amount: h.amount, bounced: h.bounced,
    })
  }
  for (const u of w.units) if (u.hp <= 0) w.events.push({ t: 'death', id: u.id, side: u.side, pos: { ...u.pos }, air: u.stats.air, watt: u.stats.watt })
  w.units = w.units.filter(u => u.hp > 0)
  const [a, b] = w.players
  if (a.baseHp <= 0 && b.baseHp <= 0) w.winner = 'draw'
  else if (a.baseHp <= 0 || b.baseHp <= 0) w.winner = b.baseHp <= 0 ? 0 : 1
}

const COUNTER: Record<string, string> = {
  drill: '다가오기 전에 멀리서 쏘거나 공중 유닛을 써 보세요.',
  rapid: '방어가 높은 몸통이면 피해가 크게 줄어요.',
  twin: '방어가 높은 몸통이나 사거리가 긴 무기가 좋아요.',
  flak: '지상 유닛을 섞으면 대공미사일이 힘을 못 써요.',
  sniper: '시야를 밝히는 적부터 잡거나, 빠른 유닛으로 파고드세요.',
  mortar: '유닛을 흩어 놓거나 공중 유닛을 써 보세요.',
}

/** 진 이유를 다음 조립에 쓸 수 있는 문장으로 바꾼다. */
export function lossHints(w: World, side: Side): string[] {
  const { tally, deck } = w.players[side], hints: string[] = []
  const total = Object.values(tally.takenFromWeapon).reduce((a, b) => a + b, 0)
  if (total <= 0) return hints
  const antiAir = deck.some(b => b && WEAPONS[b.weapon]?.hitsAir)
  if (tally.lostToAir / total >= 0.4 && !antiAir) hints.push('공중을 공격할 수 있는 무기가 없었어요.')
  for (const [id, n] of Object.entries(tally.takenFromWeapon))
    if (id !== 'base' && n / total >= 0.5) hints.push(`받은 피해의 ${Math.round((n / total) * 100)}%가 ${partName(id)}에서 나왔어요. ${COUNTER[id] ?? ''}`.trim())
  return hints
}
