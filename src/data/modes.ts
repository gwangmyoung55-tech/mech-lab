import type { EnemyId, Tweak } from './enemies.ts'
import type { Build } from '../sim/assembly.ts'
import type { MapId } from './map.ts'

export type LevelId = 'easy' | 'normal' | 'hard' | 'nightmare'
/** AI가 머리를 쓰는 정도 */
export type Brain = {
  skills: boolean
  /** 불리한 싸움에서 부대째 물러난다. */
  regroup: boolean
  /** 본 적에 맞춰 생산하고, 다친 유닛을 물리고, 집중 공격과 습격 같은 작전을 쓴다. 넓은 덱을 쓴다. */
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
  easy: { name: '쉬움', desc: '상대 와트가 25% 느리게 차고, 늦게 출발하고, 스킬을 쓰지 않아요.', income: 0.75, siege: 0.75, skills: false, regroup: false, smart: false, marchFrom: 90 },
  normal: { name: '보통', desc: '조건은 나와 똑같고, 불리하면 물러나 다시 모여요.', income: 1, siege: 1, skills: true, regroup: true, smart: false, marchFrom: 0 },
  hard: { name: '어려움', desc: '조건은 같지만, 내 유닛에 맞춰 생산하고 두 갈래 공격과 빈 기지 습격도 해요. 크레딧을 더 많이 받아요.', income: 1, siege: 1.25, skills: true, regroup: true, smart: true, marchFrom: 0 },
  nightmare: { name: '악몽', desc: '어려움처럼 싸우면서 상대 와트가 30% 빨리 차요. 크레딧을 두 배로 받아요.', income: 1.3, siege: 1.6, skills: true, regroup: true, smart: true, marchFrom: 0 },
}
export const LEVEL_IDS = Object.keys(LEVELS) as LevelId[]

/** 전투가 읽는 규칙표. income는 지휘관마다 하나 */
export type Rules = {
  income: number[]
  unitCap: number
  sight: number
  skills: boolean
  airOnly: boolean
  /** 양쪽 기지 체력(배) */
  baseHp: number
  /** 상대 기지가 있는지. 버티기에는 없다. */
  foeBase: boolean
  /** 각개전투: 탈락, 순위, 사냥 보상, 마지막 결판 */
  ffa: boolean
}
export const DEFAULT_RULES: Rules = { income: [1, 1], unitCap: 20, sight: 1, skills: true, airOnly: false, baseHp: 1, foeBase: true, ffa: false }

export type ModeId = 'siege' | 'team' | 'ffa' | 'survival' | 'special'
export type RuleId = 'sky' | 'rich' | 'fog' | 'small' | 'noskill'
/** 특별 규칙. 양쪽에 똑같이 적용된다. */
export const RULES: Record<RuleId, { name: string; desc: string; rules: Partial<Rules> }> = {
  sky: { name: '공중전만', desc: '양쪽 모두 공중 유닛만 만들 수 있어요. 기지 체력은 3분의 1이에요.', rules: { airOnly: true, baseHp: 1 / 3 } },
  rich: { name: '와트 2배', desc: '양쪽 모두 와트가 두 배로 빨리 차요.', rules: { income: [2, 2] } },
  fog: { name: '좁은 시야', desc: '모든 유닛과 기지의 시야가 60%로 줄어요.', rules: { sight: 0.6 } },
  small: { name: '8기까지', desc: '양쪽 모두 유닛을 8기까지만 둘 수 있어요.', rules: { unitCap: 8 } },
  noskill: { name: '스킬 없음', desc: '양쪽 모두 스킬을 쓸 수 없어요.', rules: { skills: false } },
}
export const RULE_IDS = Object.keys(RULES) as RuleId[]

export const MODES: Record<ModeId, { name: string; desc: string }> = {
  siege: { name: '기지전', desc: '상대 기지를 먼저 부수면 이겨요.' },
  team: { name: '팀전', desc: '컴퓨터 동료와 한 팀이 되어 상대 팀의 기지를 모두 부수면 이겨요.' },
  ffa: { name: '각개전투', desc: '모두가 적이에요. 마지막까지 기지가 남으면 1등이에요.' },
  survival: { name: '버티기', desc: '점점 커지는 공격에서 기지를 지켜요. 5번째마다 큰 유닛이 와요. 막아 낸 만큼 크레딧을 받아요.' },
  special: { name: '특별 규칙', desc: '규칙 하나를 바꿔 싸워요.' },
}
export const MODE_IDS = Object.keys(MODES) as ModeId[]
/** map과 seats는 팀전과 각개전투에서만 쓴다. seats는 나를 뺀 지휘관의 성격 */
export type Match = { mode: ModeId; level: LevelId; enemy: EnemyId; rule: RuleId; map?: MapId; seats?: EnemyId[] }
/** 여럿이 싸우는 전투의 자리. sides는 지휘관마다 어느 편인지 */
export type Field = { mode: 'team' | 'ffa'; map: MapId; sides: number[]; unitCap: number; /** 기지 체력(배). 둘이 한 곳을 치면 금방 무너져서 기지전보다 튼튼하다 */ baseHp: number
  /** 이 전투에서만 다르게 하는 성격별 버릇. 발전소와 인원에 따라 유리한 성격이 달라서 맞춘다 */ tune?: Partial<Record<EnemyId, Tweak>> }
/** 말벌은 모두 공중 유닛이라 발전소를 차지하지 못한다. 발전소가 있는 팀전에서는 지상 유닛을 하나 섞는다. 느린 다리는 부대가 갈라져 더 약해진다. */
const GUARD: Build = { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' }
export const FIELDS: Field[] = [
  { mode: 'team', map: 'pit', sides: [0, 0, 1, 1], unitCap: 15, baseHp: 3 },
  { mode: 'team', map: 'front', sides: [0, 0, 0, 1, 1, 1], unitCap: 12, baseHp: 3, tune: { sniper: { wave: 7 }, air: { ground: GUARD } } },
  { mode: 'team', map: 'factory', sides: [0, 0, 0, 1, 1, 1], unitCap: 12, baseHp: 3, tune: { sniper: { cycle: [0, 0, 0, 1, 2] }, air: { wave: 7, ground: GUARD }, swarm: { wave: 8 } } },
  { mode: 'ffa', map: 'pit', sides: [0, 1, 2, 3], unitCap: 15, baseHp: 2 },
  { mode: 'ffa', map: 'factory', sides: [0, 1, 2, 3, 4, 5], unitCap: 12, baseHp: 2 },
]
/** 저장에서 모드와 맵을 가리키는 이름 */
export type FieldKey = `${Field['mode']}:${MapId}`
export const keyOf = (f: Field): FieldKey => `${f.mode}:${f.map}`
export const isBig = (mode: ModeId): mode is Field['mode'] => mode === 'team' || mode === 'ffa'
/** 고른 전투의 자리. 여럿이 싸우는 모드가 아니면 null */
export const fieldOf = (m: Match): Field | null => (isBig(m.mode) ? FIELDS.find(f => f.mode === m.mode && f.map === m.map) ?? FIELDS.find(f => f.mode === m.mode)! : null)
const MIX: EnemyId[] = ['swarm', 'air', 'sniper', 'swarm', 'air']
/** 나를 뺀 자리마다 앉을 성격 */
export const seatsOf = (m: Match): EnemyId[] => Array.from({ length: (fieldOf(m)?.sides.length ?? 1) - 1 }, (_, i) => m.seats?.[i] ?? MIX[i])
