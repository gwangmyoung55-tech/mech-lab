import { baseSight, hasBase, other, type Side, type Unit, type Vec, type World } from './world.ts'

export function isVisible(w: World, side: Side, pos: Vec, radius = 0): boolean {
  const near = (o: Vec, sight: number) => (o.x - pos.x) ** 2 + (o.y - pos.y) ** 2 <= (sight + radius) ** 2
  return (hasBase(w, side) && near(w.map.bases[side], baseSight(w))) || w.units.some(u => u.side === side && near(u.pos, u.stats.sight))
}
export const visibleEnemies = (w: World, side: Side): Unit[] =>
  w.units.filter(u => u.side === other(side) && isVisible(w, side, u.pos))
