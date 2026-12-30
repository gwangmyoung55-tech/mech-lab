import { commanded } from './bodies.ts'
import { settle } from './legs.ts'
import { unbound } from './status.ts'
import { spotted } from './vision.ts'
import { aloft } from './flight.ts'
import { rallyPoint, sideOf, SP_LIMIT, WATT_MAX, wattMax, wattRate, type Command, type SkillId, type Vec, type Who, type World } from './world.ts'

export const SKILLS: Record<SkillId, { name: string; watt: number; sp: number; radius: number; desc: string }> = {
  charge: { name: '즉시 충전', watt: 0, sp: 20, radius: 0, desc: '와트를 가득 채우지만, 채운 만큼 한동안 와트가 차지 않아요.' },
  refund: { name: '환급', watt: 0, sp: 20, radius: 0, desc: '선택한 유닛을 분해해 와트의 60%를 돌려받아요.' },
  recall: { name: '소환', watt: 100, sp: 15, radius: 4, desc: '범위 안의 내 유닛을 기지로 불러와요.' },
  root: { name: '봉쇄', watt: 200, sp: 15, radius: 4, desc: '범위 안의 적을 5초 동안 못 움직이게 해요.' },
}
const ROOT_TIME = 5
const near = (a: Vec, b: Vec, r: number): boolean => Math.hypot(a.x - b.x, a.y - b.y) <= r

type SkillCommand = Extract<Command, { t: 'skill' }>

/** 와트와 SP가 모자라면 그 이유. 대상을 고르기 전에도 알 수 있다. */
export function costProblem(w: World, who: Who, skill: SkillId): string | null {
  const p = w.players[who], s = SKILLS[skill]
  if (p.out) return '기지가 부서져 스킬을 쓸 수 없어요.'
  if (!w.rules.skills) return '이번 규칙에서는 스킬을 쓸 수 없어요.'
  if (p.sp + s.sp > SP_LIMIT) return '이번 판에 쓸 수 있는 SP가 모자라요.'
  return p.watt < s.watt ? '와트가 모자라요.' : null
}

/** 스킬을 쓸 수 없는 이유. 쓸 수 있으면 null */
export function skillProblem(w: World, who: Who, cmd: SkillCommand): string | null {
  const p = w.players[who], { at } = cmd, r = SKILLS[cmd.skill].radius, cost = costProblem(w, who, cmd.skill)
  if (cost) return cost
  if (cmd.skill === 'charge') {
    if (w.time < p.wattPausedUntil) return '충전이 멈춘 동안에는 다시 쓸 수 없어요.' // 이어 쓰면 와트가 무한해진다
    return WATT_MAX - p.watt < 1 ? (p.kit.store ? `즉시 충전은 ${WATT_MAX}와트까지만 채워요.` : '와트가 이미 가득해요.') : null
  }
  if (cmd.skill === 'refund') return w.units.some(u => u.owner === who && commanded(u) && cmd.units?.includes(u.id)) ? null : '환급할 유닛을 먼저 선택하세요.'
  if (cmd.skill === 'recall' && aloft(p)) return '기지가 날고 있어서 불러올 수 없어요.'
  if (cmd.skill === 'recall') return at && w.units.some(u => u.owner === who && commanded(u) && near(u.pos, at, r)) ? null : '범위 안에 내 유닛이 없어요.'
  return at && w.units.some(u => u.side !== p.side && near(u.pos, at, r) && spotted(w, p.side, u)) ? null : '범위 안에 보이는 적이 없어요.'
}

/** 쓸 수 없으면 아무것도 바꾸지 않고 false를 돌려준다. */
export function useSkill(w: World, who: Who, cmd: SkillCommand): boolean {
  const p = w.players[who], s = SKILLS[cmd.skill]
  if (skillProblem(w, who, cmd)) return false
  let at = cmd.at ?? w.map.bases[who]

  if (cmd.skill === 'charge') {
    const filled = WATT_MAX - p.watt // 더 큰 통도 여기까지만 채운다
    p.watt = WATT_MAX
    p.wattPausedUntil = w.time + (filled / wattRate(w, who)) * 1.3
  } else if (cmd.skill === 'refund') {
    const mine = w.units.filter(u => u.owner === who && commanded(u) && cmd.units?.includes(u.id))
    at = { ...mine[0].pos }
    p.watt = Math.min(wattMax(w, who), p.watt + mine.reduce((n, u) => n + u.stats.watt, 0) * 0.6)
    w.units = w.units.filter(u => !mine.includes(u))
  } else if (cmd.skill === 'recall') {
    const mine = w.units.filter(u => u.owner === who && commanded(u) && near(u.pos, at, s.radius))
    for (const u of mine) { u.pos = rallyPoint(w, who); u.order = { t: 'idle' }; u.path = []; u.chasing = null; u.heldUntil = u.stunnedUntil = 0; u.hop = u.leap = u.knock = null; u.dug = false; u.still = 0; settle(u) }
  } else {
    const foes = w.units.filter(u => u.side !== p.side && near(u.pos, at, s.radius))
    for (const u of foes) if (!unbound(u)) u.rootedUntil = w.time + ROOT_TIME
  }
  p.watt -= s.watt
  p.sp += s.sp
  w.events.push({ t: 'skill', who, side: sideOf(w, who), skill: cmd.skill, at: { x: at.x, y: at.y } })
  return true
}
