import { TRAITS } from '../data/parts.ts'
import { BASE_RADIUS, baseSight, foeBases, hasBase, type Side, type Unit, type Vec, type World } from './world.ts'

export function isVisible(w: World, side: Side, pos: Vec, radius = 0): boolean {
  const near = (o: Vec, sight: number) => (o.x - pos.x) ** 2 + (o.y - pos.y) ** 2 <= (sight + radius) ** 2
  return w.players.some((p, i) => p.side === side && hasBase(w, i) && near(w.map.bases[i], baseSight(w, i))) || w.units.some(u => u.side === side && near(u.pos, u.stats.sight))
}
/** 상대에게 숨어 있는 도깨비인지. 적 유닛이나 기지가 가까이 있거나, 쏘거나 맞은 직후거나, 표식이 붙으면 드러난다. */
export function veiled(w: World, u: Unit): boolean {
  if (u.body !== 'goblin' || w.time < u.shownUntil - 1e-9 || w.time < u.markedUntil) return false
  const near = (o: Vec, r: number) => Math.hypot(o.x - u.pos.x, o.y - u.pos.y) <= r + 1e-9
  return !foeBases(w, u.side).some(i => near(w.map.bases[i], TRAITS.veilReach + BASE_RADIUS)) && !w.units.some(x => x.side !== u.side && near(x.pos, TRAITS.veilReach))
}
/** 이 진영이 몰라야 하는, 숨은 적의 일인지 */
export const secret = (w: World, side: Side, id: number): boolean => { const u = w.units.find(x => x.id === id); return !!u && u.side !== side && veiled(w, u) }
/** 이 진영에 보이는 적인지. 전령의 우리 편 전령의 표식이 붙어 있으면 안개 속에서도 보인다. */
export const spotted = (w: World, side: Side, u: Unit): boolean => (w.time < u.markedUntil && u.markedBy === side) || (isVisible(w, side, u.pos) && !veiled(w, u))
export const visibleEnemies = (w: World, side: Side): Unit[] =>
  w.units.filter(u => u.side !== side && spotted(w, side, u))
