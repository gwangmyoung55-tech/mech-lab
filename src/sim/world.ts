import { DEFAULT_RULES, type Rules } from '../data/modes.ts'
import { MAP, type GameMap } from '../data/map.ts'
import { TRAITS } from '../data/parts.ts'
import { assemble, type Build, type UnitStats } from './assembly.ts'
import { change, expire, heal, cloak, commanded, isTurret, muster, prick, rouse, swarm, taunt } from './bodies.ts'
import { act, baseFire, burn, canOrderAttack, landShells, parry, resolveHits, seenTargets, type Hit } from './combat.ts'
import type { Survival } from './survival.ts'
import { melt, serve, tend } from './bases.ts'
import { baseStats, DEFAULT_BASE, MINE, type BaseBuild, type BaseStats } from '../data/baseParts.ts'
import { aloft, flyBases, freeSpot, takeOff, type Flight } from './flight.ts'
import { power, wattBoost, type Plant } from './power.ts'
import { sendSignal, type Reply, type Signal, type SignalKind } from './signals.ts'
import { spotted } from './vision.ts'
import { useSkill } from './skills.ts'
import { bomb, roost } from './wings.ts'
import { lay, tread, type Trail } from './trails.ts'
import { busy, crash, move, stand, settle, shed } from './legs.ts'
import { goTo, separate, spreadOffset } from './movement.ts'
import { healthy, reload, wear, stunned, type Ailments } from './status.ts'

/** 편 번호. 내 편은 0. 각개전투에서는 지휘관마다 한 편이다. */
export type Side = number
/** 지휘관 번호. 0이 나. 기지, 덱, 와트는 지휘관마다 따로다. */
export type Who = number
export type Vec = { x: number; y: number }
export type Order =
  | { t: 'idle' | 'hold' }
  | { t: 'move' | 'attackMove'; to: Vec }
  /** target은 유닛 id 또는 baseId(지휘관) */
  | { t: 'attack'; target: number }
export type Unit = Ailments & {
  id: number; side: Side; owner: Who; slot: number; leg: string; body: string; weapon: string; pos: Vec; hp: number; stats: UnitStats
  order: Order; path: Vec[]; cooldown: number; rootedUntil: number
  /** 드릴주먹에 붙잡혀 있는 시각 */
  heldUntil: number
  /** 속사포가 쉬지 않고 쏜 발수와 마지막으로 쏜 시각 */
  heat: number; firedAt: number
  /** 광선포가 겨눈 적과 겨누기 시작한 시각 */
  focus: { id: number; since: number } | null
  /** 이 시각까지 쏘지 못한다 */
  quietUntil: number
  /** 메뚜기: 길에서 뛰어넘어 내릴 곳, 지금 뛰는 중, 다시 뛸 수 있는 시각 */
  leap: Vec | null; hop: { from: Vec; to: Vec; at: number } | null; hopReady: number
  /** 두발이: 이번 틱의 속도(배) */
  pace: number
  /** 꽃게: 박혔는지, 멈춰 있던 시간, 다 뽑는 시각(0이면 안 뽑는 중) */
  dug: boolean; still: number; riseAt: number
  /** 무한궤도: 돌진 */
  dash: { target: number; go: number; until: number } | null; dashReady: number
  /** 들이받혀 밀리는 중 */
  knock: { x: number; y: number; left: number; /** 파동포에 밀림: 바위에 부딪히면 다친다 */ slam?: { from: Who; slot: number; by: number } } | null
  /** 잠자리: 쏘고 물러났다 돌아오기 */
  sway: { home: Vec; out: Vec; back: boolean } | null; swayReady: number
  /** 외바퀴: 달리는 방향, 곧게 달리기 시작한 시각, 마지막으로 달린 시각 */
  roll: { x: number; y: number; since: number; seen: number } | null
  /** 소금쟁이: 쏘고 있는 표적의 자리와 마지막으로 겨눈 시각, 도는 방향 */
  orbit: { x: number; y: number; seen: number } | null; spin: 1 | -1
  /** 밟고 있는 것: 적의 거미줄, 아군 달팽이의 길. 거미와 달팽이가 마지막으로 자국을 남긴 자리 */
  webbed: boolean; slick: boolean; trod: Vec | null
  /** 나방: 마지막으로 날아간 시각과 다음 폭탄을 떨어뜨릴 수 있는 시각. 매미: 앉아 있는지 */
  flewAt: number; bombReady: number; perched: boolean
  /** 도마뱀: 꼬리를 끊었는지. tail은 이 유닛이 끊긴 꼬리일 때 그 주인의 번호 */
  shed: boolean; tail: number
  /** 지금 쏘고 있는 적과, 대신 쏘게 된 꼬리 */
  eye: number | null; lure: number | null
  /** 유닛 수에서 차지하는 자리. 보초는 한 기에 반 자리, 포탑은 0 */
  share: number
  /** 전령의 표식이 남는 시각 */
  markedUntil: number
  /** 표식을 붙인 편 */
  markedBy: Side
  /** 망루: 포탑으로 버티는 시각. 0이면 아직 멀쩡하다 */
  turretUntil: number
  /** 곳간: 지금 고치는 아군의 id */
  healing: number | null
  /** 싸움꾼: 화가 나 있는지 */
  raging: boolean
  /** 자라: 등딱지를 닫고 있는 시각. 0이면 아직 닫은 적이 없다 */
  shutUntil: number
  /** 항아리: 남은 보호막과 마지막으로 피해를 받은 시각 */
  jar: number; hurtAt: number
  /** 고슴도치: 마지막으로 가시를 세운 시각 */
  thornAt: number
  /** 북잡이 덕에 빨리 쏘고 있는지 */
  drummed: boolean
  /** 지휘 안테나 덕에 더 세게 때리는 비율 */
  cheered: number
  /** 도깨비: 드러나 있는 시각과, 지난 틱에 숨어 있었는지 */
  shownUntil: number; veil: boolean
  /** 드론: 주인 벌통의 id와 맡은 자리. 보통 유닛은 null */
  hive: number | null; berth: number
  /** 벌통: 자리마다 드론을 띄울 시각. -1이면 떠 있다 */
  nest: number[]
  /** 마지막으로 쏜 적의 id */
  aimAt: number | null
  repathAt: number
  /** 버티기의 큰 유닛 */
  boss: boolean
  /** 공격 이동 중 쫓고 있는 대상 id */
  chasing: number | null
  stall: { at: Vec; since: number; seen: number }
  /** 제힘으로 움직이지 않은 시간. 사수가 조준할 때 쓴다 */
  stood: number
  /** 작살포: 다시 줄을 걸 수 있는 시각 */
  hookReady: number
  /** 그림자낫: 이미 벤 적. 너구리: 적이 가까워 빨라졌는지 */
  slashed: number[]; eager: boolean
  /** 딱총포: 다시 포탄을 막을 수 있는 시각. 회전톱: 빨리 도는 시각. 파동포: 다시 밀 수 있는 시각 */
  parryReady: number; spunUntil: number; waveReady: number
  /** 요즘 나를 때린 유닛. 추적포가 본다 */
  struck: { by: number; side: Side; at: number }[]
}
export type Tally = { dealtBySlot: number[]; takenFromWeapon: Record<string, number>; lostToAir: number }
export type Player = {
  side: Side
  /** 기지가 부서졌는지 */
  out: boolean
  /** 각개전투에서 정해진 순위 */
  place: number | null
  /** 내 기지를 때린 양, 기지를 마지막으로 때린 시각, 나를 마지막으로 때린 시각. 칸은 때린 지휘관 */
  hitBy: number[]; struckAt: number[]; hurtAt: number[]
  /** 옮겨 가는 중인 기지. 그동안은 만들지도 쏘지도 못한다. flyReady는 다시 날 수 있는 시각 */
  flight: Flight | null; flyReady: number
  /** 기지에 단 부품과 그 성능, 남은 방어막과 다시 찰 시각 */
  base: BaseBuild; kit: BaseStats; barrier: number; barrierAt: number
  /** 다음 지뢰를 깔 시각과 지금까지 고른 자리의 수, 수리 드론이 고치고 있는 유닛의 id */
  mineAt: number; minesLaid: number; mending: number[]
  deck: (Build | null)[]; watt: number; wattPausedUntil: number; sp: number; baseHp: number; baseCooldown: number; tally: Tally
}
export type SkillId = 'charge' | 'refund' | 'recall' | 'root'
export type Command =
  | { t: 'signal'; kind: SignalKind; at: Vec }
  | { t: 'reply'; say: Reply }
  | { t: 'produce'; slot: number }
  /** 기지를 띄워 그 자리로 옮긴다 */
  | { t: 'fly'; to: Vec }
  | { t: 'order'; units: number[]; order: Order }
  | { t: 'skill'; skill: SkillId; at?: Vec; units?: number[] }
/** 한 발의 표적. flight가 0이면 바로 맞고, 아니면 shell 번호의 탄이 날아간다. */
export type Aim = { target: number; to: Vec; air: boolean; flight: number; shell: number }
export type SimEvent =
  /** 한 번 쏠 때 하나. 여러 발이면 aims에 나눠 담고, target과 to는 첫 발의 것이다. */
  | { t: 'shot'; by: number | null; side: Side; weapon: string; from: Vec; to: Vec; fromAir: boolean; toAir: boolean; splash: number; target: number; flight: number; aims: Aim[] }
  /** 박격포탄이 떨어진 자리에 불이 붙음. side는 쏜 쪽 */
  | { t: 'fire'; side: Side; pos: Vec; radius: number; time: number }
  /** 공성포탄이 떨어질 자리. side는 쏜 쪽 */
  | { t: 'warn'; side: Side; pos: Vec; radius: number; time: number }
  /** 방벽탑이 둘레에 보호막을 씌움 */
  | { t: 'ward'; id: number; side: Side; pos: Vec; radius: number }
  /** side는 맞은 쪽. bounced는 방어에 막혀 거의 피해를 못 준 경우 */
  | { t: 'hit'; target: number; side: Side; weapon: string; from: Vec; to: Vec; air: boolean; amount: number; bounced: boolean; /** 추적포가 아군이 때린 적을 맞힘 */ assist: boolean }
  | { t: 'death'; id: number; side: Side; pos: Vec; air: boolean; watt: number; leg: string; /** 표식이 붙어 있었는지 */ marked: boolean }
  /** 다리 고유 행동. id는 그 행동을 한 유닛 */
  | { t: 'leg'; act: 'hop' | 'land' | 'dig' | 'dash' | 'ram' | 'crash' | 'web' | 'shed' | 'bomb' | 'boom' | 'perch' | 'rise' | 'hook' | 'slam'; id: number; side: Side; pos: Vec }
  /** 몸통 고유 행동. id는 막은 방패, 표식이 붙은 유닛, 포탑이 된 망루. from은 막은 탄을 쏜 자리 */
  | { t: 'body'; act: 'guard' | 'mark' | 'turret' | 'rage' | 'shut' | 'open' | 'thorn' | 'crack' | 'drum' | 'reveal' | 'launch' | 'fold' | 'aim' | 'taunt'; id: number; side: Side; pos: Vec; from: Vec }
  /** 딱총포(id)가 at에 있는 포탄을 쏨. gone이 거짓이면 약해지기만 한 공성포탄 */
  | { t: 'parry'; id: number; side: Side; pos: Vec; shell: number; gone: boolean; at: Vec }
  /** 고물상(id)이 from에서 부서진 적의 고철을 주움. 깡통은 부서지며 제 값을 돌려준다 */
  | { t: 'scrap'; id: number; who: Who; side: Side; pos: Vec; from: Vec; amount: number }
  | { t: 'skill'; who: Who; side: Side; skill: SkillId; at: Vec }
  /** 기지가 부서짐. bounty는 가장 많이 때린 지휘관이 받은 와트(각개전투) */
  | { t: 'fall'; who: Who; side: Side; at: Vec; bounty: { who: Who; amount: number } | null }
  | { t: 'mine'; act: 'lay' | 'boom'; side: Side; pos: Vec }
  /** 기지가 떠오르기 시작함, 새 자리에 내려오기 시작함, 다 내려앉음, 구르기 시작함, 굴러서 자리 잡음, 뛰어내려 찍음 */
  | { t: 'base'; act: 'rise' | 'down' | 'land' | 'roll' | 'park' | 'slam'; who: Who; side: Side; at: Vec }
  /** 발전소의 주인이 was에서 side로 바뀜. null은 주인 없음 */
  | { t: 'plant'; plant: number; side: Side | null; was: Side | null; at: Vec }
  | { t: 'signal'; who: Who; side: Side; kind: SignalKind; at: Vec }
  | { t: 'reply'; who: Who; side: Side; say: Reply }
/** 날아가는 중인 탄. 표적이 살아 있는 동안 pos가 표적을 따라간다. */
export type Shell = { id: number; at: number; /** 쏜 지휘관 */ from: Who; /** 기지가 쏘면 null */ slot: number | null; weapon: string; stats: UnitStats; origin: Vec; /** 쏜 유닛 */ by: number; /** 전령이 쏨 */ mark: boolean; target: number; pos: Vec; /** 표적을 쫓지 않고 쏜 자리에 떨어짐 */ fixed: boolean; /** 딱총포에 맞아 약해진 공성포탄 */ dented?: boolean
  /** 날아가는 주먹: pos는 주먹의 지금 자리. since부터 날고, back이면 돌아오는 중. hit는 이번 길에 맞힌 적 */ fist?: { since: number; turn: Vec; back: boolean; hit: number[] } }
export type Fire = { until: number; from: Who; slot: number; pos: Vec }
/** 떨어지는 중인 풍뎅이 */
/** 나방이 떨어뜨려 땅에 닿기 전인 폭탄 */
export type Bomb = { at: number; from: Who; slot: number; by: number; pos: Vec }
/** 기지가 깔아 둔 지뢰 */
export type Mine = { id: number; from: Who; pos: Vec }
export type Wreck = { id: number; at: number; from: Who; slot: number; pos: Vec }
export type World = {
  time: number; units: Unit[]; players: Player[]; map: GameMap
  /** 이긴 편. 마지막 기지들이 같은 순간에 부서지면 'draw' */
  winner: Side | 'draw' | null
  /** 팀에 보낸 신호. 새것이 뒤에 있다. */
  signals: Signal[]
  plants: Plant[]
  events: SimEvent[]; shells: Shell[]; fires: Fire[]; wrecks: Wreck[]; bombs: Bomb[]; trails: Trail[]; mines: Mine[]; /** 다음 틱에 들어갈 고슴도치의 되갚기. id는 맞을 적 */ thorns: { id: number; from: Who; slot: number | null; air: boolean; origin: Vec; amount: number }[]; rules: Rules
  /** 버티기 진행 상황. 다른 모드에서는 null */
  survival: Survival | null
  rng: () => number; nextId: number
}

export const TICK = 0.05
export const DECK_SIZE = 6
export const SP_LIMIT = 200
export const WATT_START = 400
export const WATT_MAX = 1000
export const WATT_RATE = 20
export const BASE_HP = 4500
export const BASE_ARMOR = 10
export const BASE_SIGHT = 12
export const BASE_RADIUS = 2

export const wattRate = (w: World, who: Who): number => WATT_RATE * w.players[who].kit.watt * (w.rules.income[who] ?? 1) * (1 + wattBoost(w, who))
export const baseSight = (w: World, who: Who): number => BASE_SIGHT * w.rules.sight * w.players[who].kit.sight
export const maxBaseHp = (w: World, who: Who): number => BASE_HP * w.rules.baseHp * w.players[who].kit.hp
export const wattMax = (w: World, who: Who): number => WATT_MAX + w.players[who].kit.store
/** 거느릴 수 있는 유닛 수 */
export const unitCap = (w: World, who: Who): number => w.rules.unitCap + w.players[who].kit.cap
/** 서 있는 기지가 있는지. 버티기의 상대에게는 처음부터 없다. */
export const hasBase = (w: World, who: Who): boolean => !w.players[who].out && (who === 0 || w.rules.foeBase)
export const sideOf = (w: World, who: Who): Side => w.players[who].side
/** 공격 대상 번호. 유닛은 1부터, 기지는 -1부터 거꾸로 */
export const baseId = (who: Who): number => -1 - who
export const baseOwner = (id: number): Who => -1 - id
/** 서 있는 적 기지의 주인들 */
export const foeBases = (w: World, side: Side): Who[] => w.players.flatMap((p, i) => (p.side !== side && hasBase(w, i) ? [i] : []))
/** 가장 가까운 적 기지 자리. 서 있는 것이 없으면 있던 자리 */
export function nearestFoeBase(w: World, side: Side, from: Vec): Vec {
  const far = (i: Who) => Math.hypot(w.map.bases[i].x - from.x, w.map.bases[i].y - from.y)
  const up = foeBases(w, side), all = up.length ? up : w.players.flatMap((p, i) => (p.side !== side ? [i] : []))
  return w.map.bases[all.reduce((a, b) => (far(b) < far(a) ? b : a))]
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** field가 없으면 협곡에서 하나 대 하나로 싸운다. */
export function createWorld(decks: (Build | null)[][], seed: number, rules: Rules = DEFAULT_RULES, field: { map: GameMap; sides: Side[] } = { map: MAP, sides: [0, 1] }, bases: BaseBuild[] = []): World {
  const kits = decks.map((_, i) => baseStats(bases[i] ?? DEFAULT_BASE))
  const player = (deck: (Build | null)[], who: Who): Player => ({
    side: field.sides[who], out: false, place: null, hitBy: decks.map(() => 0), struckAt: decks.map(() => -Infinity), hurtAt: decks.map(() => -Infinity),
    flight: null, flyReady: 0, deck, watt: WATT_START, wattPausedUntil: 0, sp: 0, baseHp: BASE_HP * rules.baseHp * kits[who].hp, baseCooldown: 0,
    base: { ...(bases[who] ?? DEFAULT_BASE) }, kit: kits[who], barrier: kits[who].barrier, barrierAt: 0, mineAt: MINE.every, minesLaid: 0, mending: [],
    tally: { dealtBySlot: new Array<number>(Math.max(DECK_SIZE, deck.length)).fill(0), takenFromWeapon: {}, lostToAir: 0 },
  })
  // 기지가 옮겨 다니므로 맵은 판마다 베껴 쓴다
  const map: GameMap = { ...field.map, blocked: field.map.blocked.slice(), bases: field.map.bases.map(b => ({ ...b, face: { ...b.face } })) }
  return {
    time: 0, units: [], players: decks.map(player), map, signals: [], plants: field.map.plants.map(at => ({ at: { ...at }, side: null, by: null, held: 0 })), winner: null,
    events: [], rules, survival: null, shells: [], fires: [], wrecks: [], bombs: [], trails: [], mines: [], thorns: [], rng: mulberry32(seed), nextId: 1,
  }
}

/** 한 기만 놓는다. 보초의 둘은 spawnBuild가 놓는다. */
export function spawnUnit(w: World, who: Who, slot: number, build: Build, pos: Vec): Unit | null {
  const r = assemble(build)
  if (!r.ok) return null
  const id = w.nextId++, u: Unit = {
    ...healthy(),
    id, side: sideOf(w, who), owner: who, slot, leg: build.leg, body: build.body, weapon: build.weapon, pos: { ...pos }, hp: r.stats.hp, stats: { ...r.stats, sight: r.stats.sight * w.rules.sight, watt: r.stats.watt / r.stats.count },
    order: { t: 'idle' }, path: [], cooldown: 0, rootedUntil: 0, heldUntil: 0, heat: 0, firedAt: -Infinity, focus: null,
    quietUntil: 0, leap: null, hop: null, hopReady: 0, pace: 1, dug: false, still: 0, riseAt: 0, dash: null, dashReady: 0, knock: null, sway: null, swayReady: 0, roll: null, orbit: null, spin: id % 2 ? 1 : -1,
    webbed: false, slick: false, trod: null, shed: false, tail: 0, eye: null, lure: null, flewAt: -1, bombReady: 0, perched: false,
    share: 1 / r.stats.count, stood: 0, hookReady: 0, slashed: [], eager: false, parryReady: 0, spunUntil: 0, waveReady: 0, struck: [], markedUntil: 0, markedBy: -1, turretUntil: 0, healing: null, raging: false, shutUntil: 0, jar: r.stats.shield, hurtAt: 0, thornAt: -Infinity, drummed: false, cheered: 0, shownUntil: 0, veil: build.body === 'goblin', hive: null, berth: 0, nest: build.body === 'hive' ? Array<number>(TRAITS.drones).fill(0) : [], aimAt: null, repathAt: 0, boss: false, chasing: null, stall: { at: { ...pos }, since: w.time, seen: w.time },
  }
  w.units.push(u)
  return u
}

/** 조합 하나를 만들 때 나오는 유닛을 모두 놓는다. */
export function spawnBuild(w: World, who: Who, slot: number, build: Build, pos: Vec): Unit[] {
  const first = spawnUnit(w, who, slot, build, pos)
  if (!first) return []
  return [first, ...Array.from({ length: first.stats.count - 1 }, (_, i) => spawnUnit(w, who, slot, build, freeSpot(w.map, { x: pos.x, y: pos.y + 0.75 * (i + 1) }))!)] // 맵 끝으로 옮긴 기지 앞에서도 맵 안에 놓는다
}
export const seats = (units: Unit[]): number => units.reduce((n, u) => n + u.share, 0)
/** 유닛 수 제한에서 차지한 자리 */
export const unitsUsed = (w: World, who: Who): number => seats(w.units.filter(u => u.owner === who))

/** 기지 앞마당. 기지가 바라보는 쪽에 흩어 놓는다. */
export function rallyPoint(w: World, who: Who): Vec {
  const { x, y, face } = w.map.bases[who], out = 3.5 + w.rng() * 2, along = (w.rng() - 0.5) * 6 * (face.x < 0 ? -1 : 1)
  return freeSpot(w.map, { x: x + face.x * out - face.y * along, y: y + face.y * out + face.x * along })
}

function produce(w: World, who: Who, slot: number): void {
  const p = w.players[who], build = p.deck[slot]
  if (!build || p.out || aloft(p)) return
  const r = assemble(build)
  if (!r.ok || p.watt < r.stats.watt || (w.rules.airOnly && !r.stats.air)) return
  if (unitsUsed(w, who) > unitCap(w, who) - 1) return
  p.watt -= r.stats.watt
  spawnBuild(w, who, slot, build, rallyPoint(w, who))
}

function giveOrder(w: World, who: Who, ids: number[], order: Order): void {
  let i = 0
  for (const u of w.units) {
    if (u.owner !== who || !ids.includes(u.id) || !commanded(u)) continue
    if (order.t === 'attack' && u.weapon === 'aegis') { // 공격은 못 하니 부대를 따라간다
      const at = order.target < 0 ? w.map.bases[baseOwner(order.target)] : w.units.find(x => x.id === order.target && spotted(w, u.side, x))?.pos
      if (at) giveOrder(w, who, [u.id], { t: 'attackMove', to: at })
      continue
    }
    if (order.t === 'attack' && !canOrderAttack(w, u, order.target)) continue
    u.chasing = null
    u.repathAt = 0
    settle(u)
    if (order.t === 'move' || order.t === 'attackMove') {
      const o = spreadOffset(i++), to = { x: order.to.x + o.x, y: order.to.y + o.y }
      u.order = { t: order.t, to }
      goTo(w, u, to)
    } else {
      u.order = order
      u.path = []
    }
  }
}

function apply(w: World, who: Who, c: Command): void {
  if (c.t === 'produce') produce(w, who, c.slot)
  else if (c.t === 'order') giveOrder(w, who, c.units, c.order)
  else if (c.t === 'fly') takeOff(w, who, c.to)
  else if (c.t === 'signal') sendSignal(w, who, c)
  else if (c.t === 'reply') w.events.push({ t: 'reply', who, side: sideOf(w, who), say: c.say })
  else useSkill(w, who, c)
}

/** cmds의 칸은 지휘관 번호. 빈 칸은 명령이 없는 것 */
export function step(w: World, cmds: Command[][]): void {
  if (w.winner !== null) return
  w.events = []
  w.time += TICK
  w.players.forEach((p, who) => { if (!p.out && w.time >= p.wattPausedUntil) p.watt = Math.min(wattMax(w, who), p.watt + wattRate(w, who) * TICK) })
  cmds.forEach((list, who) => { for (const c of list) apply(w, who, c) })
  const hits: Hit[] = []
  flyBases(w, hits)
  tend(w)
  const seen = Array.from({ length: Math.max(...w.players.map(p => p.side)) + 1 }, (_, side) => seenTargets(w, side))
  muster(w)
  serve(w, hits)
  rouse(w, seen)
  tread(w)
  for (const u of w.units) {
    u.cooldown = Math.max(0, u.cooldown - TICK * reload(w, u))
    const busily = busy(w, u, hits), { x, y } = u.pos
    if (!busily && !stunned(w, u)) move(w, u, act(w, u, seen[u.side], hits))
    stand(w, u, busily || u.pos.x !== x || u.pos.y !== y)
    if (u.chasing === null && (u.order.t === 'move' || u.order.t === 'attackMove') && !u.path.length) u.order = { t: 'idle' }
  }
  w.players.forEach((p, who) => { if (hasBase(w, who) && !aloft(p)) baseFire(w, who, seen[p.side], hits) })
  separate(w)
  lay(w)
  parry(w)
  landShells(w, hits)
  burn(w, hits)
  wear(w, hits)
  crash(w, hits)
  bomb(w, hits)
  prick(w, hits)
  expire(w)
  melt(w)
  resolveHits(w, hits)
  swarm(w)
  heal(w)
  change(w)
  shed(w)
  roost(w)
  power(w)
  cloak(w)
  taunt(w)
  for (const u of w.units) if (u.stats.regen && !isTurret(u)) u.hp = Math.min(u.stats.hp, u.hp + u.stats.hp * u.stats.regen * TICK)
}
