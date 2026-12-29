import type { Build } from '../sim/assembly.ts'

export type EnemyId = 'swarm' | 'sniper' | 'air'
/** 작전을 고르는 버릇. split과 raid는 고를 확률, nerve는 이보다 불리하면 물러나는 전력 비율 */
export type Habit = { split: number; raid: number; nerve: number }
export type Style = {
  /** 생산 비율. 이 덱 칸 번호들 가운데 무작위로 고른다. */
  cycle: number[]
  /** 이만큼(±1) 모이면 출발한다. */
  wave: number
  /** 기지로 가기 전에 들르는 곳(진영 0 기준) */
  via?: { x: number; y: number }[]
  habit?: Habit
}
/** 전투마다 다르게 하는 버릇. ground는 덱의 GROUND_SLOT에 넣어 넷에 하나꼴로 만드는 유닛 */
export type Tweak = Partial<Style> & { ground?: Build }
export const GROUND_SLOT = 3
export type Enemy = Style & {
  name: string; intro: string; tip: string; deck: (Build | null)[]
  /** 어려움부터 쓰는 넓은 덱. 앞 칸은 기본 덱과 같다. */
  hard: { deck: (Build | null)[]; cycle: number[] }
  /** 여럿이 싸우는 큰 맵에서만 다르게 하는 것 */
  big?: Partial<Style>
  /** 공중전에서 쓰는 덱 */
  sky: { deck: Build[]; cycle: number[] }
}
const FLY_TWIN: Build = { leg: 'dragonfly', body: 'herald', weapon: 'twin', support: 'saver' }
const FLY_RAPID: Build = { leg: 'dragonfly', body: 'sentry', weapon: 'rapid', support: 'saver' }
const FLY_FLAK: Build = { leg: 'dragonfly', body: 'herald', weapon: 'flak', support: 'saver' }

export const ENEMIES: Record<EnemyId, Enemy> = {
  air: {
    sky: { deck: [FLY_TWIN, FLY_RAPID], cycle: [0, 0, 1] },
    name: '말벌', intro: '벽을 넘어 옆길로 날아와 기습합니다.', tip: '공중을 쏠 수 있는 무기를 꼭 챙기세요.',
    deck: [
      { leg: 'dragonfly', body: 'herald', weapon: 'twin', support: 'saver' },
      { leg: 'dragonfly', body: 'sentry', weapon: 'drill', support: 'saver' },
      null, null, null, null,
    ],
    cycle: [0, 0, 1], wave: 4, habit: { split: 0.2, raid: 0.8, nerve: 0.4 }, via: [{ x: 24, y: 2.5 }, { x: 24, y: 29.5 }],
    big: { wave: 6 },
    hard: {
      deck: [
        { leg: 'dragonfly', body: 'herald', weapon: 'twin', support: 'saver' },
        { leg: 'dragonfly', body: 'sentry', weapon: 'drill', support: 'saver' },
        { leg: 'beetle', body: 'porter', weapon: 'twin', support: 'plate' },
        { leg: 'dragonfly', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'dragonfly', body: 'herald', weapon: 'leech', support: 'saver' },
        { leg: 'beetle', body: 'porter', weapon: 'beam', support: 'plate' },
      ],
      cycle: [0, 0, 1, 2, 4, 5],
    },
  },
  sniper: {
    sky: { deck: [{ ...FLY_TWIN, support: 'scope' }, { leg: 'beetle', body: 'watchtower', weapon: 'sniper', support: 'saver' }], cycle: [0, 1] },
    name: '올빼미', intro: '정찰병으로 비추고 아주 멀리서 쏩니다.', tip: '정찰병부터 잡거나, 단단한 유닛으로 파고드세요.',
    deck: [
      { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'scope' },
      { leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'saver' },
      { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
      null, null, null,
    ],
    cycle: [0, 1, 2], wave: 4, habit: { split: 0.1, raid: 0.2, nerve: 0.35 },
    big: { cycle: [0, 0, 1, 2] },
    hard: {
      deck: [
        { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'scope' },
        { leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'saver' },
        { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
        { leg: 'hopper', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'track', body: 'shield', weapon: 'rapid', support: 'saver' },
        { leg: 'biped', body: 'watchtower', weapon: 'siege', support: 'saver' },
      ],
      cycle: [0, 1, 2, 0, 1, 2, 0, 1, 2, 5],
    },
  },
  swarm: {
    sky: { deck: [FLY_RAPID, FLY_FLAK], cycle: [0, 0, 1] },
    name: '개미떼', intro: '값싼 지상 유닛을 쉬지 않고 보냅니다.', tip: '뭉쳐서 오는 적에게는 범위 공격이 좋아요.',
    deck: [
      { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' },
      { leg: 'hopper', body: 'sentry', weapon: 'drill', support: 'saver' },
      null, null, null, null,
    ],
    cycle: [1, 0, 1], wave: 5, habit: { split: 0.6, raid: 0.2, nerve: 0.45 },
    hard: {
      deck: [
        { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' },
        { leg: 'hopper', body: 'sentry', weapon: 'drill', support: 'saver' },
        { leg: 'hopper', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
        { leg: 'dragonfly', body: 'herald', weapon: 'leech', support: 'saver' },
        { leg: 'hopper', body: 'sentry', weapon: 'flame', support: 'saver' },
      ],
      cycle: [1, 0, 1, 5],
    },
  },
}
