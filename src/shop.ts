import { BASE_SHOP, basePart } from './data/baseParts.ts'
import type { LevelId } from './data/modes.ts'
import { BODIES, LEGS, PARTS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS, type PartKind } from './data/parts.ts'
import type { Save } from './progress.ts'
import type { Build } from './sim/assembly.ts'
import { problem, swap } from './ui/compare.ts'

/** 이겼을 때, 버티기에서 공격 하나를 막았을 때, 처음 이겼을 때, 지거나 비겼을 때 받는 크레딧 */
export const PAY = {
  win: { easy: 60, normal: 100, hard: 150, nightmare: 200 } satisfies Record<LevelId, number>,
  wave: { easy: 9, normal: 15, hard: 22.5, nightmare: 30 } satisfies Record<LevelId, number>,
  first: 100, lose: 20,
  /** 여럿이 싸우는 전투는 길어서 이긴 몫에 이만큼 곱한다 */
  big: 1.5,
  /** 각개전투에서 1등 몫에 곱하는 비율. 인원마다 2등부터 차례로 */
  place: { 4: [0.5], 6: [0.5, 0.25] } as Record<number, number[]>,
  /** 이만큼(초) 싸워야 져도 받는다 */
  loseAfter: 120,
}

export const kindOf = (id: string): PartKind => (LEGS[id] ? 'leg' : BODIES[id] ? 'body' : WEAPONS[id] ? 'weapon' : 'support')

/** 부품의 값. 전투에서 비싼(와트) 부품일수록 비싸다. */
export function priceOf(id: string): number {
  const forBase = basePart(id)
  if (forBase) return forBase.price
  const kind = kindOf(id), { watt } = PARTS[kind][id]
  const raw = kind === 'support' ? 120 + watt : 100 + ((watt - 80) / 240) * 150
  return Math.min(250, Math.max(100, Math.round(raw / 10) * 10))
}

export const forSale = (id: string): boolean => UNLOCK_ORDER.includes(id) || BASE_SHOP.includes(id)
/** 가진 부품인지. 유닛 부품과 기지 부품을 모두 본다 */
export const has = (s: Save, id: string): boolean => s.owned.includes(id) || s.baseOwned.includes(id)
/** 값으로 나눈 등급. 카드의 색에만 쓴다. */
export const GRADES = ['기본', '일반', '고급', '특급']
export const gradeOf = (id: string): number => (!forSale(id) ? 0 : priceOf(id) <= 130 ? 1 : priceOf(id) < 180 ? 2 : 3)

/** 사려는 부품의 문제. 살 수 있으면 null */
export function buyProblem(s: Save, id: string): string | null {
  if (!forSale(id)) return '팔지 않는 부품이에요.'
  if (has(s, id)) return '이미 가지고 있어요.'
  const short = priceOf(id) - s.coins
  return short > 0 ? `크레딧이 ${short} 모자라요.` : null
}
/** 부품을 산 뒤의 저장. 살 수 없으면 null */
export const buy = (s: Save, id: string): Save | null => (buyProblem(s, id) ? null : { ...s, coins: s.coins - priceOf(id), ...(basePart(id) ? { baseOwned: [...s.baseOwned, id] } : { owned: [...s.owned, id] }) })

/** 사기 전에 그 부품을 달아 볼 조합. 지금 조합에 맞으면 하나만 바꾸고, 아니면 나머지를 맞는 것으로 고른다. */
export function trial(now: Partial<Build>, id: string, owned: string[]): Build {
  const kind = kindOf(id), worn = now[kind] === id || now.support2 === id, one = worn ? now : swap(now, kind, id)
  if (problem(one) === null) return one as Build
  const from = (k: PartKind) => (k === kind ? [id] : [...new Set([now[k], ...STARTING_PARTS, ...owned, ...UNLOCK_ORDER])].filter((x): x is string => !!x && kindOf(x) === k))
  let best: Build | null = null, least = Infinity
  for (const leg of from('leg')) for (const body of from('body')) for (const weapon of from('weapon')) {
    const b: Build = { leg, body, weapon, ...(kind === 'support' && { support: id }) }, parts = [leg, body, weapon]
    // 지금 조합과 다른 부품이 적을수록, 가진 부품일수록 좋다
    const cost = Number(leg !== now.leg) + Number(body !== now.body) + Number(weapon !== now.weapon) + parts.filter(x => x !== id && !owned.includes(x)).length * 10
    if (cost < least && problem(b) === null) { best = b; least = cost }
  }
  return best!
}
