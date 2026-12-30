import { BARRIER_TIME, REPAIR_AFTER } from '../data/baseParts.ts'
import { hasBase, maxBaseHp, TICK, wattMax, type Who, type World } from './world.ts'

/** 각개전투의 마지막 결판: 이 시각(초)부터 모든 기지가 1초에 이 비율씩 녹는다. */
export const MELT_AT = 720
const MELT = 0.01
/** 각개전투에서 부서진 기지를 가장 많이 때린 지휘관이 얻는 와트 */
export const BOUNTY = 400

export function melt(w: World): void {
  if (!w.rules.ffa || w.time < MELT_AT) return
  w.players.forEach((p, who) => { if (!p.out) p.baseHp -= maxBaseHp(w, who) * MELT * TICK })
}

/** 방어막을 새로 채우고, 한동안 맞지 않은 기지를 고친다. */
export function tend(w: World): void {
  w.players.forEach((p, who) => {
    if (p.out) return
    if (p.kit.barrier && w.time >= p.barrierAt + BARRIER_TIME) { p.barrier = p.kit.barrier; p.barrierAt = w.time }
    const most = maxBaseHp(w, who)
    if (p.kit.repair && p.baseHp > 0 && p.baseHp < most && w.time - Math.max(...p.struckAt) >= REPAIR_AFTER) p.baseHp = Math.min(most, p.baseHp + p.kit.repair * TICK)
  })
}
/** 기지가 실제로 입는 피해. 장갑 엔진이 줄이고 방어막이 먼저 막는다. */
export function baseHurt(w: World, who: Who, amount: number): number {
  const p = w.players[who], hurt = p.flight ? amount * p.kit.flyHurt : amount, held = Math.min(p.barrier, hurt)
  p.barrier -= held
  return hurt - held
}

/** 부서진 기지를 치우고 순위와 승패를 정한다. 한 틱에 부서진 기지는 모두 함께 센다. */
export function settleBases(w: World): void {
  const down = w.players.flatMap((p, i) => (hasBase(w, i) && p.baseHp <= 0 ? [i] : []))
  if (!down.length) return
  for (const i of down) { w.players[i].out = true; w.players[i].flight = null }
  const left = new Set(w.players.filter(p => !p.out).map(p => p.side))
  for (const i of down) {
    const p = w.players[i], most = Math.max(...p.hitBy), top = p.hitBy.indexOf(most)
    let bounty = null
    if (w.rules.ffa) {
      p.place = left.size + 1
      if (most > 0 && !w.players[top].out) {
        const q = w.players[top], amount = Math.min(BOUNTY, wattMax(w, top) - q.watt)
        q.watt += amount; bounty = { who: top, amount }
      }
      for (const u of w.units) if (u.owner === i) w.events.push({ t: 'death', id: u.id, side: u.side, pos: { ...u.pos }, air: u.stats.air, watt: u.stats.watt, leg: u.leg, marked: false })
      w.units = w.units.filter(u => u.owner !== i)
    }
    w.events.push({ t: 'fall', who: i, side: p.side, at: { ...w.map.bases[i] }, bounty })
  }
  if (left.size > 1) return
  w.winner = left.size ? [...left][0] : 'draw'
  if (w.rules.ffa) for (const p of w.players) if (!p.out) p.place = 1
}
