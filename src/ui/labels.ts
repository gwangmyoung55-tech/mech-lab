import { partName } from '../data/parts.ts'
import { assemble, type Build } from '../sim/assembly.ts'

export const NOT_SAVED = '이 브라우저에 저장할 수 없어요. 창을 닫으면 조립한 유닛과 새 부품이 사라져요.'

export function roleOf(b: Build): string {
  if (b.weapon === 'sniper') return '저격'
  if (b.weapon === 'mortar') return '포격'
  if (b.weapon === 'flak') return '대공'
  if (b.weapon === 'drill') return '돌격'
  const r = assemble(b)
  return r.ok && r.stats.sight >= 13 ? '정찰' : '전투'
}
/** 이 덱으로 전투를 시작할 수 없는 이유 */
export function deckProblem(deck: (Build | null)[]): string | null {
  const stats = deck.flatMap(b => { const r = b && assemble(b); return r?.ok ? [r.stats] : [] })
  if (!stats.length) return '유닛을 하나 이상 조립해 주세요.'
  return stats.some(s => s.hitsGround) ? null : '지상을 공격할 수 있는 유닛이 있어야 상대 기지를 부술 수 있어요.'
}
export const buildName = (b: Build): string => `${partName(b.leg)} ${partName(b.body)}`
