/** 기지에 다는 부품. 칸마다 첫 부품은 처음부터 있고, 모두 단 기지는 원래 기지와 같다. */
export type BaseKind = 'hull' | 'engine' | 'gun' | 'gear'
export type BaseBuild = Record<BaseKind, string>
export const BASE_KINDS: [BaseKind, string][] = [['hull', '본체'], ['engine', '이동 장치'], ['gun', '방어 무기'], ['gear', '특수 장치']]

/** 기지의 포. look은 쏘는 모습과 소리를 빌려 오는 무기 */
export type BaseGun = {
  attack: number; pierce: number; interval: number; range: number; minRange: number; splash: number
  ground: boolean; air: boolean; /** 공중을 쏠 때의 공격력. 없으면 attack */ airAttack?: number
  /** 날아가는 시간(초). 0이면 바로 맞는다 */ flight: number
  /** 사거리 안의 적을 모두 맞힌다 */ all?: boolean
  /** 맞은 적이 느려진다 */ slow?: boolean
  look: string
}
/** 배수는 원래 기지를 1로 본다 */
export type BaseStats = {
  hp: number; watt: number; /** 더 모을 수 있는 와트 */ store: number; /** 더 거느리는 유닛 */ cap: number
  /** 가까이에서 때린 적에게 돌려주는 비율 */ thorn: number
  fly: boolean; speed: number; /** 다시 날 때까지(초) */ rest: number; /** 나는 동안 받는 피해 */ flyHurt: number
  range: number; sight: number; gun: BaseGun
  /** 60초마다 새로 차는 방어막 */ barrier: number; /** 1초에 고치는 체력 */ repair: number
}
export type BasePart = { name: string; trait: string; desc: string; price: number; /** 배수(hp·watt·speed·sight·flyHurt)는 곱하고 나머지는 더하거나 바꾼다 */ stats: Partial<BaseStats> }

const GUN: BaseGun = { attack: 20, pierce: 0, interval: 0.5, range: 7, minRange: 0, splash: 0, ground: true, air: true, flight: 0, look: 'base' }
export const BARRIER_TIME = 60
/** 마지막으로 맞고 이만큼(초) 지나야 고친다 */
export const REPAIR_AFTER = 10

export const BASE_PARTS: Record<BaseKind, Record<string, BasePart>> = {
  hull: {
    fort: { name: '요새', trait: '고른 기지', desc: '모자란 곳이 없는 기본 본체예요.', price: 0, stats: {} },
    bastion: { name: '방패 성채', trait: '체력 +25%', desc: '두꺼운 장갑으로 오래 버텨요. 와트는 2% 느리게 차요.', price: 180, stats: { hp: 1.25, watt: 0.98 } },
    factory: { name: '공장', trait: '와트 +3%', desc: '유닛을 더 빨리 뽑아요. 체력은 25% 낮아요.', price: 200, stats: { watt: 1.03, hp: 0.75 } },
    carrier: { name: '격납 모함', trait: '유닛 +3기', desc: '유닛을 3기 더 거느려요. 체력은 15% 낮아요.', price: 170, stats: { cap: 3, hp: 0.85 } },
    battery: { name: '축전 요새', trait: '와트 1500까지', desc: '와트를 500 더 모아 두었다가 한꺼번에 쏟아내요. 체력은 8% 낮아요.', price: 130, stats: { store: 500, hp: 0.92 } },
    spikes: { name: '가시 요새', trait: '피해 되돌리기', desc: '가까이에서 때린 적에게 피해의 40%를 돌려줘요. 와트는 2% 느리게 차요.', price: 150, stats: { thorn: 0.4, watt: 0.98 } },
  },
  engine: {
    jet: { name: '비행 엔진', trait: '고른 엔진', desc: '하늘을 날아 자리를 옮기고, 내린 뒤 45초를 쉬어요.', price: 0, stats: {} },
    swift: { name: '고속 엔진', trait: '2배 빠름', desc: '2배 빠르게 날고 30초만 쉬어요. 체력은 10% 낮아요.', price: 160, stats: { speed: 2, rest: 30, hp: 0.9 } },
    plated: { name: '장갑 엔진', trait: '비행 중 피해 절반', desc: '나는 동안 피해를 절반만 받아요. 내린 뒤 60초를 쉬어요.', price: 130, stats: { flyHurt: 0.5, rest: 60 } },
    anchor: { name: '고정 닻', trait: '체력 +15%', desc: '땅에 박혀 움직일 수 없지만 체력이 15% 높고 포가 1칸 더 멀리 닿아요.', price: 120, stats: { fly: false, hp: 1.15, range: 1 } },
  },
  gun: {
    cannons: { name: '쌍포', trait: '고른 포', desc: '지상과 공중을 가리지 않고 가장 가까운 적을 쏴요.', price: 0, stats: {} },
    howitzer: { name: '박격포', trait: '멀리 여럿', desc: '멀리 있는 지상 적을 한꺼번에 맞혀요. 공중은 못 쏴요.', price: 160, stats: { gun: { ...GUN, attack: 34, interval: 2, range: 10.5, minRange: 2, splash: 2, air: false, flight: 0.6, look: 'mortar' } } },
    flakpod: { name: '대공 미사일', trait: '공중에 강함', desc: '공중 적을 먼저, 멀리서 세게 쏴요. 지상 적에게는 약해요.', price: 140, stats: { gun: { ...GUN, attack: 22, airAttack: 62, interval: 1, range: 9, flight: 0.4, look: 'flak' } } },
    longgun: { name: '저격포', trait: '아주 멀리', desc: '아주 멀리 한 발씩 세게 쏴요. 기지 시야보다 머니 앞을 비춰 줄 유닛이나 레이더가 좋아요.', price: 180, stats: { gun: { ...GUN, attack: 68, pierce: 10, interval: 3, range: 12, look: 'sniper' } } },
    torch: { name: '화염포', trait: '모두 태움', desc: '가까운 지상 적을 한꺼번에 태워요. 사거리가 짧고 공중은 못 쏴요.', price: 150, stats: { gun: { ...GUN, attack: 24, pierce: 8, range: 5.5, air: false, all: true, look: 'flame' } } },
    tesla: { name: '전격포', trait: '느리게 만듦', desc: '맞은 적이 잠깐 느려져요. 피해는 작아요.', price: 130, stats: { gun: { ...GUN, attack: 18, pierce: 2, slow: true, look: 'jammer' } } },
  },
  gear: {
    bare: { name: '없음', trait: '비워 둠', desc: '특수 장치를 달지 않아요.', price: 0, stats: {} },
    barrier: { name: '방어막', trait: '피해 200 막음', desc: '60초마다 피해 200을 막는 막이 새로 차요.', price: 180, stats: { barrier: 200 } },
    mender: { name: '수리 장치', trait: '1초에 4 회복', desc: '10초 동안 맞지 않으면 체력을 1초에 4씩 고쳐요.', price: 170, stats: { repair: 4 } },
    scanner: { name: '레이더', trait: '시야 +50%', desc: '기지 둘레를 절반쯤 더 멀리 봐요.', price: 100, stats: { sight: 1.5 } },
  },
}
const START: BaseStats = { hp: 1, watt: 1, store: 0, cap: 0, thorn: 0, fly: true, speed: 1, rest: 45, flyHurt: 1, range: 0, sight: 1, gun: GUN, barrier: 0, repair: 0 }
const TIMES = ['hp', 'watt', 'speed', 'sight', 'flyHurt'] as const

export const DEFAULT_BASE: BaseBuild = { hull: 'fort', engine: 'jet', gun: 'cannons', gear: 'bare' }
export const BASE_STARTING = Object.values(DEFAULT_BASE)
export const basePart = (id: string): BasePart | undefined => BASE_KINDS.map(([k]) => BASE_PARTS[k][id]).find(Boolean)
export const baseKindOf = (id: string): BaseKind => BASE_KINDS.find(([k]) => Object.hasOwn(BASE_PARTS[k], id))![0]
/** 상점에서 파는 기지 부품 */
export const BASE_SHOP = BASE_KINDS.flatMap(([k]) => Object.keys(BASE_PARTS[k]).filter(id => BASE_PARTS[k][id].price > 0))

export function baseStats(b: BaseBuild): BaseStats {
  const out = { ...START }
  for (const [k] of BASE_KINDS) {
    const { stats } = BASE_PARTS[k][b[k]]
    const next: BaseStats = { ...out, ...stats }
    for (const t of TIMES) next[t] = out[t] * (stats[t] ?? 1)
    Object.assign(out, next)
  }
  return { ...out, gun: { ...out.gun, range: out.gun.range + out.range } }
}
/** 난이도에 맞춰 상대 기지의 부품을 뽑는다. parts는 기본에서 바꿀 칸의 수 */
export function rollBase(rng: () => number, parts: number): BaseBuild {
  const out = { ...DEFAULT_BASE }, kinds = BASE_KINDS.map(([k]) => k)
  for (let i = 0; i < parts; i++) {
    const [k] = kinds.splice(Math.floor(rng() * kinds.length), 1), all = Object.keys(BASE_PARTS[k])
    out[k] = all[1 + Math.floor(rng() * (all.length - 1))]
  }
  return out
}
