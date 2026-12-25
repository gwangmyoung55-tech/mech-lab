import { partName } from '../data/parts.ts'
import { assemble, type Build } from '../sim/assembly.ts'

export function roleOf(b: Build): string {
  if (b.weapon === 'sniper') return '저격'
  if (b.weapon === 'mortar') return '포격'
  if (b.weapon === 'flak') return '대공'
  if (b.weapon === 'drill') return '돌격'
  const r = assemble(b)
  return r.ok && r.stats.sight >= 13 ? '정찰' : '전투'
}
export const buildName = (b: Build): string => `${partName(b.leg)} ${partName(b.body)}`
