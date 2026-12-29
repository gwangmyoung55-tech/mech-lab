import { damage } from './damage.ts'
import type { UnitStats } from './assembly.ts'
import type { Unit, Vec } from './world.ts'

/** 지휘관이 싸움을 읽는 셈. 모두 이미 보이는 유닛만 받는다. */
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)

/** 1초에 쏘는 발수. 속사포는 대체로 달아오른 채 싸운다. */
export const rate = (s: UnitStats): number => (s.salvo * 3) / (s.interval + s.fastest * 2)
const dps = (a: UnitStats, b: UnitStats): number => ((b.air ? a.hitsAir : a.hitsGround) ? damage(a.attack, a.pierce, b.armor) * rate(a) * (a.splash ? 1.6 : 1) : 0)
const force = (us: Unit[], them: Unit[]): number =>
  us.reduce((n, u) => n + them.reduce((m, t) => m + dps(u.stats, t.stats), 0) / them.length, 0) * us.reduce((n, u) => n + u.hp + u.jar, 0)

/** us가 them보다 얼마나 센지. 1이면 비슷하고, 적이 없으면 Infinity */
export function edge(us: Unit[], them: Unit[]): number {
  if (!them.length) return Infinity
  return us.length ? Math.sqrt((force(us, them) + 1) / (force(them, us) + 1)) : 0
}

/** 여럿의 사거리 안에 있는 적 가운데 가장 빨리 잡을 수 있는 적과, 그 적을 쏠 유닛들 */
export function focus(us: Unit[], foes: Unit[]): { foe: Unit; by: Unit[] } | null {
  let best: { foe: Unit; by: Unit[] } | null = null, least = Infinity
  for (const foe of foes) {
    const by = us.filter(u => dps(u.stats, foe.stats) > 0 && gap(u.pos, foe.pos) <= u.stats.range && gap(u.pos, foe.pos) >= u.stats.minRange)
    if (by.length < 3) continue
    const time = (foe.hp + foe.jar) / by.reduce((n, u) => n + dps(u.stats, foe.stats), 0)
    if (time < least) { least = time; best = { foe, by } }
  }
  return best
}

/** 달라붙은 적에게서 물러날 자리. 쏠 준비가 되었거나 물러날 까닭이 없으면 null */
export function stepBack(u: Unit, foes: Unit[]): Vec | null {
  if (u.stats.range < 8 || u.cooldown < 0.8 || u.dug) return null
  const close = foes.filter(f => gap(f.pos, u.pos) < 5 && f.stats.range < u.stats.range - 2)
  if (!close.length) return null
  const x = close.reduce((n, f) => n + f.pos.x, 0) / close.length, y = close.reduce((n, f) => n + f.pos.y, 0) / close.length
  const dx = u.pos.x - x, dy = u.pos.y - y, d = Math.hypot(dx, dy) || 1
  return { x: u.pos.x + (dx / d) * 3, y: u.pos.y + (dy / d) * 3 }
}
