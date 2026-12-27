import { TRAITS } from '../data/parts.ts'
import { expose } from './bodies.ts'
import { unbound } from './status.ts'
import type { Side, Vec, World } from './world.ts'

/** 다리가 지나가며 땅에 남긴 것. web은 거미줄(적이 느려짐), slime은 달팽이 길(아군이 빨라짐). by는 남긴 유닛 */
export type Trail = { kind: 'web' | 'slime'; from: Side; by: number; pos: Vec; until: number }
const RULE = {
  spider: { kind: 'web', every: TRAITS.webEvery, time: TRAITS.webTime, most: TRAITS.webMost },
  snail: { kind: 'slime', every: TRAITS.slimeEvery, time: TRAITS.slimeTime, most: Infinity },
} as const
export const trailReach = (t: Trail): number => (t.kind === 'web' ? TRAITS.webReach : TRAITS.slimeReach)
/** 한 틱에 이보다 멀리 움직였으면 소환된 것이라 자국을 잇지 않는다. */
const JUMP = 2
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)

/** 틱을 시작한 자리에서 무엇을 밟고 있는지 정한다. 그래서 움직이는 순서와 상관없다. */
export function tread(w: World): void {
  w.trails = w.trails.filter(t => w.time < t.until - 1e-9)
  for (const u of w.units) {
    const on = u.stats.air || u.hop ? [] : w.trails.filter(t => gap(t.pos, u.pos) <= trailReach(t))
    u.webbed = !u.boss && !unbound(u) && on.some(t => t.kind === 'web' && t.from !== u.side)
    u.slick = u.leg !== 'snail' && on.some(t => t.kind === 'slime' && t.from === u.side)
  }
}

/** 거미와 달팽이가 움직인 만큼 자국을 남긴다. */
export function lay(w: World): void {
  for (const u of w.units) {
    if (u.leg !== 'spider' && u.leg !== 'snail') continue
    const { kind, every, time, most } = RULE[u.leg], d = u.trod ? gap(u.trod, u.pos) : Infinity
    if (d > every + JUMP) u.trod = { ...u.pos }
    else if (d >= every) {
      u.trod = { ...u.pos }
      w.trails.push({ kind, from: u.side, by: u.id, pos: { ...u.pos }, until: w.time + time })
      const own = w.trails.filter(t => t.by === u.id)
      if (own.length > most) w.trails.splice(w.trails.indexOf(own[0]), 1)
      if (kind !== 'web') continue
      if (u.body === 'goblin') expose(w, u) // 거미줄을 남기면 도깨비의 자리가 드러난다
      w.events.push({ t: 'leg', act: 'web', id: u.id, side: u.side, pos: { ...u.pos } })
    }
  }
}
