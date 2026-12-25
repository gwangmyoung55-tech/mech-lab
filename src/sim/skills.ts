import { isVisible } from './vision.ts'
import { other, rallyPoint, SP_LIMIT, WATT_MAX, WATT_RATE, type Command, type Side, type SkillId, type Vec, type World } from './world.ts'

export const SKILLS: Record<SkillId, { name: string; watt: number; sp: number; radius: number; desc: string }> = {
  charge: { name: '즉시 충전', watt: 0, sp: 20, radius: 0, desc: '와트를 가득 채우지만, 채운 만큼 한동안 와트가 차지 않아요.' },
  refund: { name: '환급', watt: 0, sp: 20, radius: 0, desc: '선택한 유닛을 분해해 와트의 60%를 돌려받아요.' },
  recall: { name: '소환', watt: 100, sp: 15, radius: 4, desc: '범위 안의 내 유닛을 기지로 불러와요.' },
  root: { name: '봉쇄', watt: 200, sp: 15, radius: 4, desc: '범위 안의 적을 5초 동안 못 움직이게 해요.' },
}
const ROOT_TIME = 5
const near = (a: Vec, b: Vec, r: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= r

/** 쓸 수 없으면 아무것도 바꾸지 않고 false를 돌려준다. */
export function useSkill(w: World, side: Side, cmd: Extract<Command, { t: 'skill' }>): boolean {
  const p = w.players[side], s = SKILLS[cmd.skill]
  if (p.watt < s.watt || p.sp + s.sp > SP_LIMIT) return false
  let at = cmd.at ?? w.map.bases[side]

  if (cmd.skill === 'charge') {
    const filled = WATT_MAX - p.watt
    if (filled < 1 || w.time < p.wattPausedUntil) return false // 멈춘 동안 이어 쓰면 와트가 무한해진다
    p.watt = WATT_MAX
    p.wattPausedUntil = w.time + (filled / WATT_RATE) * 1.3
  } else if (cmd.skill === 'refund') {
    const mine = w.units.filter(u => u.side === side && cmd.units?.includes(u.id))
    if (!mine.length) return false
    at = { ...mine[0].pos }
    p.watt = Math.min(WATT_MAX, p.watt + mine.reduce((n, u) => n + u.stats.watt, 0) * 0.6)
    w.units = w.units.filter(u => !mine.includes(u))
  } else if (cmd.skill === 'recall') {
    const mine = w.units.filter(u => u.side === side && near(u.pos, at, s.radius))
    if (!cmd.at || !mine.length) return false
    for (const u of mine) { u.pos = rallyPoint(w, side); u.order = { t: 'idle' }; u.path = []; u.chasing = null }
  } else {
    const foes = w.units.filter(u => u.side === other(side) && near(u.pos, at, s.radius))
    if (!cmd.at || !foes.some(u => isVisible(w, side, u.pos))) return false
    for (const u of foes) u.rootedUntil = w.time + ROOT_TIME
  }
  p.watt -= s.watt
  p.sp += s.sp
  w.events.push({ t: 'skill', side, skill: cmd.skill, at: { ...at } })
  return true
}
