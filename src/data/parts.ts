export type Mount = 'arm' | 'shoulder' | 'tower'
export type PartKind = 'leg' | 'body' | 'weapon' | 'support'

interface Base { name: string; watt: number; desc: string }
export interface Leg extends Base { load: number; speed: number; hp: number; armor: number; attackBonus?: number; air?: boolean }
export interface Body extends Base { mount: Mount; weight: number; hp: number; sight: number; armor: number }
export interface Weapon extends Base {
  mount: Mount; weight: number; attack: number; interval: number; minRange: number; range: number
  splash: number; pierce: number; hitsGround: boolean; hitsAir: boolean
}
export interface Support extends Base { weight: number; hp?: number; attackBonus?: number; sight?: number; armor?: number; speed?: number; range?: number
  /** 공격 간격에 더하는 비율. 음수면 빨리 쏜다 */
  intervalBonus?: number
  /** 1초마다 회복하는 최대 체력의 비율 */
  regen?: number
}

export const LEGS: Record<string, Leg> = {
  hopper: { name: '메뚜기', load: 45, watt: 60, speed: 100, hp: 40, armor: 0, desc: '싸고 빠른 다리' },
  biped: { name: '두발이', load: 60, watt: 90, speed: 80, hp: 80, armor: 3, desc: '무난한 두 다리' },
  crab: { name: '꽃게', load: 90, watt: 130, speed: 55, hp: 120, armor: 0, attackBonus: 0.1, desc: '느리지만 공격 +10%' },
  track: { name: '무한궤도', load: 80, watt: 150, speed: 70, hp: 150, armor: 10, desc: '튼튼한 돌격용 다리' },
  dragonfly: { name: '잠자리', load: 40, watt: 115, speed: 105, hp: 40, armor: 0, air: true, desc: '가볍고 빠른 비행체' },
  beetle: { name: '풍뎅이', load: 65, watt: 210, speed: 80, hp: 90, armor: 3, air: true, desc: '많이 싣는 비행체' },
}
export const BODIES: Record<string, Body> = {
  sentry: { name: '보초', mount: 'arm', weight: 15, hp: 220, sight: 9, armor: 2, watt: 70, desc: '값싼 기본 몸통' },
  shield: { name: '방패', mount: 'arm', weight: 35, hp: 520, sight: 7, armor: 14, watt: 190, desc: '가장 단단한 몸통' },
  herald: { name: '전령', mount: 'shoulder', weight: 10, hp: 160, sight: 13, armor: 0, watt: 60, desc: '멀리 보는 정찰 몸통' },
  porter: { name: '장사', mount: 'shoulder', weight: 25, hp: 380, sight: 8, armor: 6, watt: 130, desc: '균형 잡힌 몸통' },
  watchtower: { name: '망루', mount: 'tower', weight: 10, hp: 180, sight: 10, armor: 0, watt: 80, desc: '포를 얹기 좋은 가벼운 몸통' },
  granary: { name: '곳간', mount: 'tower', weight: 35, hp: 620, sight: 7, armor: 8, watt: 200, desc: '체력이 가장 높은 몸통' },
}
export const WEAPONS: Record<string, Weapon> = {
  drill: { name: '드릴주먹', mount: 'arm', weight: 20, attack: 45, interval: 0.8, minRange: 0, range: 2.5, splash: 0, hitsGround: true, hitsAir: false, pierce: 20, watt: 120, desc: '붙어서 뚫는 돌격 무기' },
  rapid: { name: '속사포', mount: 'arm', weight: 12, attack: 14, interval: 0.5, minRange: 0, range: 6, splash: 0, hitsGround: true, hitsAir: true, pierce: 0, watt: 70, desc: '싸고 빠른 연사, 방어에 약함' },
  twin: { name: '쌍발포', mount: 'shoulder', weight: 15, attack: 26, interval: 1, minRange: 0, range: 7, splash: 0, hitsGround: true, hitsAir: true, pierce: 5, watt: 90, desc: '지상과 공중을 모두 상대' },
  flak: { name: '대공미사일', mount: 'shoulder', weight: 15, attack: 40, interval: 1.2, minRange: 0, range: 9, splash: 1.5, hitsGround: false, hitsAir: true, pierce: 10, watt: 100, desc: '공중 전용 범위 공격' },
  sniper: { name: '저격포', mount: 'tower', weight: 30, attack: 110, interval: 2.8, minRange: 3, range: 13, splash: 0, hitsGround: true, hitsAir: true, pierce: 15, watt: 210, desc: '시야보다 멀리 쏘는 한 방' },
  mortar: { name: '박격포', mount: 'tower', weight: 25, attack: 68, interval: 2.5, minRange: 4, range: 12, splash: 2, hitsGround: true, hitsAir: false, pierce: 0, watt: 180, desc: '뭉친 지상 유닛을 공격' },
}
export const SUPPORTS: Record<string, Support> = {
  saver: { name: '절전기', weight: 5, watt: -40, desc: '와트 -40' },
  plate: { name: '장갑판', weight: 10, watt: 0, hp: 120, desc: '체력 +120' },
  amp: { name: '증폭기', weight: 10, watt: 0, attackBonus: 0.15, desc: '공격 +15%' },
  scope: { name: '망원경', weight: 5, watt: 0, sight: 3, desc: '시야 +3' },
  repair: { name: '수리통', weight: 10, watt: 0, regen: 0.005, desc: '2초마다 체력 1% 회복' },
  fin: { name: '방어핀', weight: 5, watt: 20, armor: 5, desc: '방어 +5' },
  dash: { name: '질주기', weight: 5, watt: 0, speed: 20, intervalBonus: 0.08, desc: '속도 +20, 대신 공격 간격 +8%' },
  overheat: { name: '과열기', weight: 10, watt: 20, intervalBonus: -0.2, speed: -15, desc: '공격 간격 -20%, 대신 속도 -15' },
  barrel: { name: '긴 포신', weight: 10, watt: 0, range: 3, hp: -40, desc: '사거리 +3, 대신 체력 -40' },
  kit: { name: '만능키트', weight: 15, watt: 40, hp: 60, attackBonus: 0.07, armor: 2, speed: 5, desc: '체력 +60, 공격 +7%, 방어 +2, 속도 +5' },
}
export const PARTS = { leg: LEGS, body: BODIES, weapon: WEAPONS, support: SUPPORTS }
export const MOUNT_NAME: Record<Mount, string> = { arm: '팔형', shoulder: '어깨형', tower: '탑형' }

export const STARTING_PARTS = ['hopper', 'biped', 'crab', 'sentry', 'herald', 'porter', 'watchtower', 'rapid', 'twin', 'flak', 'mortar', 'saver']
export const UNLOCK_ORDER = ['drill', 'scope', 'dragonfly', 'plate', 'sniper', 'shield', 'track', 'amp', 'granary', 'beetle', 'fin', 'dash', 'repair', 'barrel', 'overheat', 'kit']

export const partName = (id: string): string =>
  (LEGS[id] ?? BODIES[id] ?? WEAPONS[id] ?? SUPPORTS[id])?.name ?? id
