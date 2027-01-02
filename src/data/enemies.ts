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
  /** 자동 대전의 결과에 적는 이름 */
  name: string; deck: (Build | null)[]
  /** 어려움부터 쓰는 넓은 덱. 앞 칸은 기본 덱과 같다. */
  hard: { deck: (Build | null)[]; cycle: number[] }
  /** 여럿이 싸우는 큰 맵에서만 다르게 하는 것 */
  big?: Partial<Style>
  /** 큰 맵의 넓은 덱에서만 바꾸는 칸 */
  bigHard?: Record<number, Build>
  /** 공중전에서 쓰는 덱 */
  sky: { deck: Build[]; cycle: number[] }
}
const FLY_TWIN: Build = { leg: 'dragonfly', body: 'herald', weapon: 'twin', support: 'saver' }
const FLY_RAPID: Build = { leg: 'dragonfly', body: 'sentry', weapon: 'rapid', support: 'saver' }
const FLY_FLAK: Build = { leg: 'dragonfly', body: 'herald', weapon: 'flak', support: 'saver' }

/** 컴퓨터의 성격을 뽑는 재료. 화면에는 드러나지 않고, 전투마다 섞여 나온다(sim/persona.ts). */
export const ENEMIES: Record<EnemyId, Enemy> = {
  air: {
    sky: { deck: [FLY_TWIN, FLY_RAPID], cycle: [0, 0, 1] },
    name: '말벌',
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
        { leg: 'hopper', body: 'can', weapon: 'popgun', support: 'saver' },
        { leg: 'dragonfly', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'dragonfly', body: 'herald', weapon: 'leech', support: 'saver' },
        { leg: 'beetle', body: 'porter', weapon: 'beam', support: 'plate' },
        { leg: 'hopper', body: 'raccoon', weapon: 'scythe', support: 'saver' },
      ],
      cycle: [0, 0, 1, 2, 4, 5, 6],
    },
  },
  sniper: {
    sky: { deck: [{ ...FLY_TWIN, support: 'scope' }, { leg: 'beetle', body: 'watchtower', weapon: 'sniper', support: 'saver' }], cycle: [0, 1] },
    name: '올빼미',
    deck: [
      { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'scope' },
      { leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'saver' },
      { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
      null, null, null,
    ],
    cycle: [0, 1, 2], wave: 4, habit: { split: 0.1, raid: 0.2, nerve: 0.35 },
    big: { cycle: [0, 0, 1, 2] }, bigHard: { 4: { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' } },
    hard: {
      deck: [
        { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'scope' },
        { leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'saver' },
        { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
        { leg: 'hopper', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'track', body: 'shield', weapon: 'rapid', support: 'saver' },
        { leg: 'biped', body: 'watchtower', weapon: 'siege', support: 'saver' },
        { leg: 'hopper', body: 'can', weapon: 'popgun', support: 'saver' },
      ],
      cycle: [0, 1, 2, 0, 1, 2, 0, 1, 2, 5, 6],
    },
  },
  swarm: {
    sky: { deck: [FLY_RAPID, FLY_FLAK], cycle: [0, 0, 1] },
    name: '개미떼',
    deck: [
      { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' },
      { leg: 'hopper', body: 'sentry', weapon: 'drill', support: 'saver' },
      null, null, null, null,
    ],
    cycle: [1, 0, 1], wave: 5, habit: { split: 0.6, raid: 0.2, nerve: 0.45 },
    // 큰 맵은 길이 멀고 적이 여럿이라, 붙어야 하는 드릴을 줄이고 더 모아서 간다.
    big: { cycle: [0, 0, 1], wave: 8 },
    // 방패가 없으면 다가가다 다 잡힌다. 둘만 싸울 때는 그대로 둔다(어려움이 너무 어려워진다).
    bigHard: { 3: { leg: 'track', body: 'shield', weapon: 'rapid', support: 'saver' } },
    hard: {
      deck: [
        { leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' },
        { leg: 'hopper', body: 'sentry', weapon: 'drill', support: 'saver' },
        { leg: 'hopper', body: 'herald', weapon: 'flak', support: 'saver' },
        { leg: 'hopper', body: 'watchtower', weapon: 'mortar', support: 'saver' },
        { leg: 'dragonfly', body: 'herald', weapon: 'leech', support: 'saver' },
        { leg: 'hopper', body: 'sentry', weapon: 'flame', support: 'saver' },
        { leg: 'hopper', body: 'can', weapon: 'saw', support: 'saver' },
      ],
      cycle: [1, 0, 1, 5, 6],
    },
  },
}
