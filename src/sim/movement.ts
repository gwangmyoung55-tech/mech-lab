import { clampToMap, findPath, isBlocked } from './path.ts'
import { TICK, type Unit, type Vec, type World } from './world.ts'

const SPACING = 0.7

export function goTo(w: World, u: Unit, to: Vec): void {
  u.path = u.stats.air ? [clampToMap(w.map, to)] : findPath(w.map, u.pos, to)
}

/** 여러 기에 같은 목적지를 줄 때 나선으로 흩어 놓는 간격 */
export function spreadOffset(i: number): Vec {
  if (i === 0) return { x: 0, y: 0 }
  const r = 0.75 * Math.sqrt(i), a = i * 2.39996
  return { x: Math.cos(a) * r, y: Math.sin(a) * r }
}

export function advance(w: World, u: Unit): void {
  if (w.time < u.rootedUntil) return
  let left = (u.stats.speed / 25) * TICK
  while (left > 0 && u.path.length) {
    const p = u.path[0], d = Math.hypot(p.x - u.pos.x, p.y - u.pos.y)
    if (d <= left) { u.pos = { ...p }; u.path.shift(); left -= d; continue }
    u.pos = { x: u.pos.x + ((p.x - u.pos.x) / d) * left, y: u.pos.y + ((p.y - u.pos.y) / d) * left }
    left = 0
  }
}

/** 같은 층(지상끼리, 공중끼리)의 유닛이 겹치지 않게 밀어낸다. */
export function separate(w: World): void {
  const nudge = (u: Unit, dx: number, dy: number) => {
    if (w.time < u.rootedUntil) return
    const p = clampToMap(w.map, { x: u.pos.x + dx, y: u.pos.y + dy })
    if (u.stats.air || !isBlocked(w.map, p.x, p.y)) u.pos = p
  }
  for (let i = 0; i < w.units.length; i++) for (let j = i + 1; j < w.units.length; j++) {
    const a = w.units[i], b = w.units[j]
    if (a.stats.air !== b.stats.air) continue
    let dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, d = Math.hypot(dx, dy)
    if (d >= SPACING) continue
    if (d < 1e-6) { const t = (a.id * 7 + b.id) % 6.28; dx = Math.cos(t); dy = Math.sin(t); d = 1 }
    const push = (SPACING - Math.min(d, SPACING)) / 2 || 0.05
    nudge(a, (-dx / d) * push, (-dy / d) * push)
    nudge(b, (dx / d) * push, (dy / d) * push)
  }
}
