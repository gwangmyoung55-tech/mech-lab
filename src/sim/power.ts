import { hasBase, TICK, type Side, type Unit, type Vec, type Who, type World } from './world.ts'

/** 이 거리 안에 지상 유닛이 HOLD_TIME초 있으면 발전소를 차지한다. */
export const PLANT_RADIUS = 4
export const HOLD_TIME = 5
/** 발전소 하나마다 팀 모두의 와트가 이만큼 빨리 찬다. */
export const PLANT_BOOST = 0.15
/** side는 주인. by는 지금 차지하고 있는 편, held는 차지한 시간(초) */
export type Plant = { at: Vec; side: Side | null; by: Side | null; held: number }

export const wattBoost = (w: World, who: Who): number => w.plants.reduce((n, p) => n + (p.side === w.players[who].side ? PLANT_BOOST : 0), 0)
/** 발전소를 차지할 수 있는 유닛인지. 공중 유닛, 드론, 끊긴 꼬리는 못 한다. */
export const holds = (u: Unit): boolean => !u.stats.air && u.hive === null && !u.tail
export const onPlant = (p: Plant, at: Vec): boolean => Math.hypot(at.x - p.at.x, at.y - p.at.y) <= PLANT_RADIUS

/** 발전소의 주인을 정한다. 두 편이 함께 있으면 멈추고, 아무도 없으면 처음부터 다시 센다. */
export function power(w: World): void {
  w.plants.forEach((p, plant) => {
    const give = (side: Side | null) => { w.events.push({ t: 'plant', plant, side, was: p.side, at: { ...p.at } }); p.side = side; p.by = null; p.held = 0 }
    // 각개전투에서 탈락한 지휘관의 것은 주인 없는 상태로 돌아간다. 팀은 기지가 모두 부서지면 판이 끝난다.
    if (w.rules.ffa && p.side !== null && !w.players.some((q, i) => q.side === p.side && hasBase(w, i))) give(null)
    const here = w.units.filter(u => holds(u) && onPlant(p, u.pos)), sides = new Set(here.map(u => u.side))
    for (const u of here) if (u.body === 'goblin' && (p.side !== u.side || sides.size > 1)) u.shownUntil = Math.max(u.shownUntil, w.time + 0.5)
    if (sides.size > 1) return
    const [by = null] = sides
    if (by === null || by === p.side) { p.by = null; p.held = 0; return }
    if (p.by !== by) { p.by = by; p.held = 0 }
    p.held += TICK
    if (p.held >= HOLD_TIME - 1e-9) give(by)
  })
}
