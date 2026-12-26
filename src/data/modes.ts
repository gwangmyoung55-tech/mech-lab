import type { EnemyId } from './enemies.ts'

export type LevelId = 'easy' | 'normal' | 'hard' | 'nightmare'
/** AI가 머리를 쓰는 정도 */
export type Brain = {
  skills: boolean
  /** 본 적에 맞춰 생산하고 다친 유닛을 물린다. 넓은 덱을 쓴다. */
  smart: boolean
  /** 이 시각(초) 전에는 출발하지 않는다. */
  marchFrom: number
}
export type Level = Brain & {
  name: string; desc: string
  /** 상대 와트가 차는 속도(배) */
  income: number
  /** 버티기의 공격 규모(배) */
  siege: number
}
export const LEVELS: Record<LevelId, Level> = {
  easy: { name: '쉬움', desc: '상대 와트가 25% 느리게 차고, 늦게 출발하고, 스킬을 쓰지 않아요.', income: 0.75, siege: 0.75, skills: false, smart: false, marchFrom: 90 },
  normal: { name: '보통', desc: '상대도 나와 똑같은 조건으로 싸워요.', income: 1, siege: 1, skills: true, smart: false, marchFrom: 0 },
  hard: { name: '어려움', desc: '조건은 같지만, 내 유닛을 보고 맞춰 생산하고 다친 유닛은 물려요. 이기면 부품이 하나 더 열려요.', income: 1, siege: 1.25, skills: true, smart: true, marchFrom: 0 },
  nightmare: { name: '악몽', desc: '어려움처럼 싸우면서 상대 와트가 30% 빨리 차요. 이기면 부품이 하나 더 열려요.', income: 1.3, siege: 1.6, skills: true, smart: true, marchFrom: 0 },
}
export const LEVEL_IDS = Object.keys(LEVELS) as LevelId[]

/** 전투가 읽는 규칙표. 배열은 [내 진영, 상대 진영] */
export type Rules = {
  income: [number, number]
  unitCap: number
  sight: number
  skills: boolean
  airOnly: boolean
  /** 상대 기지가 있는지. 버티기에는 없다. */
  foeBase: boolean
}
export const DEFAULT_RULES: Rules = { income: [1, 1], unitCap: 20, sight: 1, skills: true, airOnly: false, foeBase: true }

export type ModeId = 'siege' | 'survival' | 'special'
export const MODES: Partial<Record<ModeId, { name: string; desc: string }>> = {
  siege: { name: '기지전', desc: '상대 기지를 먼저 부수면 이겨요.' },
  survival: { name: '버티기', desc: '점점 커지는 공격에서 기지를 지켜요. 5번째마다 큰 유닛이 와요. 5번째를 처음 막으면 부품 2개가 열려요.' },
}
export const MODE_IDS = Object.keys(MODES) as ModeId[]
export type Match = { mode: ModeId; level: LevelId; enemy: EnemyId }
