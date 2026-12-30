import { TRAITS } from '../data/parts.ts'
import type { Hit } from './combat.ts'
import { sideOf, TICK, type Unit, type World } from './world.ts'

/** 무기에 맞아 걸린 상태. 화면은 이 값을 보고 유닛 위에 표시한다. */
export type Ailments = {
  /** 충격망치: 이 시각까지 움직이지도 쏘지도 못하고, stunReady까지는 다시 걸리지 않는다 */
  stunnedUntil: number; stunReady: number
  /** 교란포: 이 시각까지 공격 간격이 길어진다 */
  jammedUntil: number
  /** 냉각포: 이 시각까지 느려진다 */
  chilledUntil: number
  /** 화염방사기: 맞은 뒤에도 붙어 있는 불 */
  /** 방벽탑: 남은 보호막과 사라지는 시각 */
  ward: number; wardUntil: number
  scorch: { until: number; from: Unit['side']; slot: number } | null
}
export const healthy = (): Ailments => ({ stunnedUntil: 0, stunReady: 0, jammedUntil: 0, chilledUntil: 0, ward: 0, wardUntil: 0, scorch: null })

/** 지네는 붙잡기, 봉쇄, 얼리기, 기절, 밀치기에 걸리지 않는다. */
export const unbound = (u: Unit): boolean => u.leg === 'centipede'

export const stunned = (w: World, u: Unit): boolean => w.time < u.stunnedUntil - 1e-9
/** 움직이는 빠르기(배). 냉각과 거미줄은 더 센 쪽만 듣는다. */
export const tempo = (w: World, u: Unit): number => Math.min(w.time < u.chilledUntil - 1e-9 ? 1 - TRAITS.chill : 1, u.webbed ? 1 - TRAITS.web : 1) * (u.slick ? 1 + TRAITS.slime : 1) * (u.eager ? 1 + TRAITS.eager : 1)
/** 다음 공격을 준비하는 빠르기(배) */
export const reload = (w: World, u: Unit): number => (w.time < u.jammedUntil - 1e-9 ? 1 / (1 + TRAITS.jam) : 1) * (u.drummed ? 1 + TRAITS.drum : 1)

export const stun = (w: World, u: Unit, time: number = TRAITS.stun): void => {
  if (u.boss || unbound(u) || u.stats.air || u.hop || w.time < u.stunReady - 1e-9) return
  u.stunnedUntil = w.time + time
  u.stunReady = u.stunnedUntil + TRAITS.stunRest
  u.dash = u.sway = null
}

/** 맞은 유닛에 무기의 상태를 건다. 큰 유닛은 멈추거나 느려지지 않는다. */
export function afflict(w: World, h: Hit): void {
  const t = h.target
  if (!t) return
  if (h.weapon === 'hammer') { for (const u of w.units) if (u.side !== sideOf(w, h.from) && Math.hypot(u.pos.x - t.pos.x, u.pos.y - t.pos.y) <= TRAITS.stunRadius) stun(w, u) }
  else if (h.weapon === 'jammer') t.jammedUntil = w.time + TRAITS.jamTime
  else if (h.weapon === 'frost' || h.weapon === 'tesla') { if (!t.boss && !unbound(t)) t.chilledUntil = w.time + TRAITS.chillTime }
  else if (h.weapon === 'flame' && h.slot !== null) t.scorch = { until: w.time + TRAITS.scorchTime, from: h.from, slot: h.slot }
}

/** 보호막이 피해를 먼저 막고 남은 피해를 돌려준다. */
export function soak(u: Unit, amount: number): number {
  const held = Math.min(u.ward, amount)
  u.ward -= held
  return amount - held
}

/** 시간이 지난 보호막을 걷고, 붙은 불이 한 틱 태운다. */
export function wear(w: World, hits: Hit[]): void {
  for (const u of w.units) {
    if (u.ward && w.time >= u.wardUntil - 1e-9) u.ward = 0
    const s = u.scorch
    if (!s) continue
    if (w.time > s.until + 1e-9) { u.scorch = null; continue }
    hits.push({ from: s.from, slot: s.slot, weapon: 'flame', air: false, target: u, amount: TRAITS.scorchDps * TICK, origin: u.pos, bounced: false, burn: true })
  }
}
