import { baseSight, hasBase, other, type Side, type Unit, type Vec, type World } from './world.ts'

export function isVisible(w: World, side: Side, pos: Vec, radius = 0): boolean {
  const near = (o: Vec, sight: number) => (o.x - pos.x) ** 2 + (o.y - pos.y) ** 2 <= (sight + radius) ** 2
  return (hasBase(w, side) && near(w.map.bases[side], baseSight(w))) || w.units.some(u => u.side === side && near(u.pos, u.stats.sight))
}
/** 이 진영에 보이는 적인지. 전령의 표식이 붙어 있으면 안개 속에서도 보인다. */
export const spotted = (w: World, side: Side, u: Unit): boolean => w.time < u.markedUntil || isVisible(w, side, u.pos)
export const visibleEnemies = (w: World, side: Side): Unit[] =>
  w.units.filter(u => u.side === other(side) && spotted(w, side, u))
