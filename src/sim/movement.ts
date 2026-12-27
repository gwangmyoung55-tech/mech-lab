import { leapNow, momentum, planLeap } from './legs.ts'
import { clampToMap, clearLine, findPath, isBlocked } from './path.ts'
import { stunned, tempo } from './status.ts'
import { TICK, type Unit, type Vec, type World } from './world.ts'

const SPACING = 0.7
/** 이만큼(초) 거의 못 움직였으면 막힌 것으로 본다. */
const STALL_TIME = 1.5, STALL_MOVE = 0.5, NEAR_GOAL = 4

export function goTo(w: World, u: Unit, to: Vec): void {
  const from = u.hop?.to ?? u.pos // 떠 있으면 내린 뒤의 길을 찾는다
  u.leap = null
  u.path = u.stats.air || u.perched ? [clampToMap(w.map, to)] : findPath(w.map, from, to)
  if (u.leg === 'hopper') planLeap(w, u, from)
}

/** 여러 기에 같은 목적지를 줄 때 나선으로 흩어 놓는 간격 */
export function spreadOffset(i: number): Vec {
  if (i === 0) return { x: 0, y: 0 }
  const r = 0.75 * Math.sqrt(i), a = i * 2.39996
  return { x: Math.cos(a) * r, y: Math.sin(a) * r }
}

/** 봉쇄되거나 붙잡혀 움직일 수 없는지 */
export const pinned = (w: World, u: Unit): boolean => w.time < u.rootedUntil || w.time < u.heldUntil || stunned(w, u)

/** 길을 따라 한 틱 걷는다. */
export function walk(w: World, u: Unit): void {
  if (pinned(w, u) || !u.path.length || leapNow(w, u)) return
  // 경유지를 정확히 밟을 필요는 없다. 다음 지점이 곧게 보이면 넘어간다.
  while (u.path.length > 1 && !u.stats.air && u.path[0] !== u.leap && clearLine(w.map, u.pos, u.path[1])) u.path.shift()
  let left = (u.stats.speed / 25) * u.pace * momentum(w, u) * tempo(w, u) * TICK
  while (left > 0 && u.path.length && u.path[0] !== u.leap) {
    const p = u.path[0], d = Math.hypot(p.x - u.pos.x, p.y - u.pos.y)
    if (d <= left) { u.pos = { ...p }; u.path.shift(); left -= d; continue }
    u.pos = { x: u.pos.x + ((p.x - u.pos.x) / d) * left, y: u.pos.y + ((p.y - u.pos.y) / d) * left }
    left = 0
  }
  unjam(w, u)
}

/** 서로 밀어 제자리걸음이면 목적지 근처에서는 멈추고, 멀면 길을 다시 찾는다. */
function unjam(w: World, u: Unit): void {
  const s = u.stall
  if (w.time - s.seen > 0.2 || Math.hypot(u.pos.x - s.at.x, u.pos.y - s.at.y) > STALL_MOVE) u.stall = { at: { ...u.pos }, since: w.time, seen: w.time }
  else if (w.time - s.since < STALL_TIME) s.seen = w.time
  else if (u.path.length) {
    const end = u.path[u.path.length - 1]
    if (Math.hypot(end.x - u.pos.x, end.y - u.pos.y) < NEAR_GOAL) u.path = []
    else goTo(w, u, end)
    u.stall = { at: { ...u.pos }, since: w.time, seen: w.time }
  }
}

/** 같은 층(지상끼리, 공중끼리)의 유닛이 겹치지 않게 밀어낸다. */
export function separate(w: World): void {
  const nudge = (u: Unit, dx: number, dy: number) => {
    if (pinned(w, u) || u.hop || u.dug || u.turretUntil) return
    const p = clampToMap(w.map, { x: u.pos.x + dx, y: u.pos.y + dy })
    if (u.stats.air || !isBlocked(w.map, p.x, p.y)) u.pos = p
  }
  for (let i = 0; i < w.units.length; i++) for (let j = i + 1; j < w.units.length; j++) {
    const a = w.units[i], b = w.units[j]
    if (a.hive !== null || b.hive !== null || a.stats.air !== b.stats.air || a.hop || b.hop) continue
    let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, d = Math.hypot(dx, dy)
    if (d >= SPACING) continue
    if (d < 1e-6) { const t = (a.id * 7 + b.id) % 6.28; dx = Math.cos(t); dy = Math.sin(t); d = 1 }
    const push = (SPACING - Math.min(d, SPACING)) / 2 || 0.05
    nudge(a, (-dx / d) * push, (-dy / d) * push)
    nudge(b, (dx / d) * push, (dy / d) * push)
  }
}
