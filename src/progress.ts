import { BASE_KINDS, BASE_PARTS, BASE_SHOP, BASE_STARTING, DEFAULT_BASE, type BaseBuild } from './data/baseParts.ts'
import { FIELDS, fieldOf, keyOf, LEVEL_IDS, MODE_IDS, RULE_IDS, type FieldKey, type LevelId, type Match, type RuleId } from './data/modes.ts'
import { STARTING_PARTS, UNLOCK_ORDER } from './data/parts.ts'
import { PAY } from './shop.ts'
import { assemble, type Build } from './sim/assembly.ts'
import { DECK_SIZE, type World } from './sim/world.ts'

export type Save = {
  v: 1; owned: string[]; deck: (Build | null)[]
  /** 가진 기지 부품과 지금 단 것 */
  baseOwned: string[]; base: BaseBuild
  /** 상점에서 쓰는 크레딧 */
  coins: number
  /** 기지전에서 이긴 난이도 */
  won: LevelId[]
  /** 버티기에서 막아 낸 최고 횟수 */
  best: Record<LevelId, number>
  /** 이겨 본 특별 규칙 */
  rules: RuleId[]
  /** 팀전과 각개전투에서 맵별로 이긴 난이도 */
  big: Partial<Record<FieldKey, LevelId[]>>
  /** 마지막에 고른 전투 */
  last: Match
  /** 첫 전투의 연습을 마쳤거나 그만 보기로 했는지 */
  taught: boolean
}
/** 상대가 셋이던 때의 저장에 적힌 이름 */
const OLD_FOES = ['air', 'sniper', 'swarm']
const KEY = 'mech-lab'

export const defaultSave = (): Save => ({
  v: 1, owned: [...STARTING_PARTS], baseOwned: [...BASE_STARTING], base: { ...DEFAULT_BASE }, coins: 0, won: [], best: { easy: 0, normal: 0, hard: 0, nightmare: 0 }, rules: [], big: {},
  last: { mode: 'siege', level: 'easy', rule: 'rich' }, taught: false,
  deck: [
    { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'saver' },
    { leg: 'biped', body: 'porter', weapon: 'twin' },
    { leg: 'biped', body: 'watchtower', weapon: 'mortar' },
    null, null, null,
  ],
})

function cleanBuild(x: unknown, owned: string[]): Build | null {
  if (typeof x !== 'object' || x === null) return null
  const { leg, body, weapon, support, support2 } = x as Record<string, unknown>
  if (typeof leg !== 'string' || typeof body !== 'string' || typeof weapon !== 'string') return null
  const b: Build = { leg, body, weapon }
  if (typeof support === 'string') b.support = support
  if (typeof support2 === 'string' && owned.includes(support2) && assemble({ ...b, support2 }).ok) b.support2 = support2
  return Object.values(b).every(id => owned.includes(id)) && assemble(b).ok ? b : null
}

const pick = <T extends string>(all: readonly T[], x: unknown): T[] => (Array.isArray(x) ? all.filter(id => x.includes(id)) : [])
const field = (x: unknown, key: string): unknown => (typeof x === 'object' && x !== null && Object.hasOwn(x, key) ? (x as Record<string, unknown>)[key] : undefined)

/** 기지 조립이 없던 때의 저장은 기본 기지로 시작한다. */
function cleanBase(x: unknown, owned: string[]): BaseBuild {
  const out = { ...DEFAULT_BASE }
  for (const [k] of BASE_KINDS) { const id = field(x, k); if (typeof id === 'string' && Object.hasOwn(BASE_PARTS[k], id) && owned.includes(id)) out[k] = id }
  return out
}

function cleanLast(x: unknown): Match {
  const base = defaultSave().last
  const one = <T extends string>(all: readonly T[], key: string, or: T): T => all.find(id => id === field(x, key)) ?? or
  const m: Match = { mode: one(MODE_IDS, 'mode', 'siege'), level: one(LEVEL_IDS, 'level', base.level), rule: one(RULE_IDS, 'rule', base.rule) }
  const map = FIELDS.find(f => f.map === field(x, 'map'))?.map
  if (map) m.map = map
  return m
}

export function loadSave(s: Storage): Save {
  try {
    const x: unknown = JSON.parse(s.getItem(KEY) ?? 'null'), saved = field(x, 'owned'), deck = field(x, 'deck')
    if (field(x, 'v') !== 1 || !Array.isArray(saved) || !Array.isArray(deck)) return defaultSave()
    const owned = [...STARTING_PARTS, ...pick(UNLOCK_ORDER, saved)]
    // 상대가 셋이던 때의 별은 하나로 합친다. 난이도가 없던 때의 저장에는 이긴 상대 이름만 있어 보통으로 이긴 것으로 옮긴다.
    const won = pick(LEVEL_IDS, [field(x, 'won'), ...OLD_FOES.map(id => field(field(x, 'stars'), id)), pick(OLD_FOES, field(x, 'beaten')).length ? ['normal'] : []].flat())
    const best = Object.fromEntries(LEVEL_IDS.map(id => {
      const n = field(field(x, 'best'), id)
      return [id, Number.isSafeInteger(n) && (n as number) > 0 ? n : 0]
    })) as Save['best']
    const big: Save['big'] = {}
    for (const k of FIELDS.map(keyOf)) { const won = pick(LEVEL_IDS, field(field(x, 'big'), k)); if (won.length) big[k] = won }
    const coins = field(x, 'coins'), baseOwned = [...BASE_STARTING, ...pick(BASE_SHOP, field(x, 'baseOwned'))]
    // 연습이 없던 때의 저장은 조금이라도 해 본 흔적이 있으면 마친 것으로 본다
    const mark = field(x, 'taught'), taught = typeof mark === 'boolean' ? mark : won.length > 0 || Number(coins) > 0 || owned.length > STARTING_PARTS.length || baseOwned.length > BASE_STARTING.length || Object.values(best).some(n => n > 0)
    return { v: 1, taught, owned, baseOwned, base: cleanBase(field(x, 'base'), baseOwned), coins: Number.isSafeInteger(coins) && (coins as number) > 0 ? coins as number : 0, deck: Array.from({ length: DECK_SIZE }, (_, i) => cleanBuild(deck[i], owned)), won, best, rules: pick(RULE_IDS, field(x, 'rules')), big, last: cleanLast(field(x, 'last')) }
  } catch {
    return defaultSave()
  }
}

/** 저장소를 연다. 막힌 브라우저에서도 이번 접속 동안은 놀 수 있게 메모리로 대신한다. */
export function openStorage(get: () => Storage): { store: Storage; works: boolean } {
  let store: Storage
  try { store = get() } catch {
    const m = new Map<string, string>()
    return { store: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage, works: false }
  }
  try { store.setItem(`${KEY}-test`, '1'); store.removeItem(`${KEY}-test`); return { store, works: true } } catch { return { store, works: false } }
}

export function writeSave(s: Storage, x: Save): boolean {
  try { s.setItem(KEY, JSON.stringify(x)); return true } catch { return false }
}

/** 이번 전투로 얻은 크레딧. first는 처음 이겨서 더 받은 몫 */
export type Earned = { pay: number; first: number }

/** 전투 결과를 저장에 반영한다. record는 새 기록인지. */
export function applyResult(x: Save, m: Match, w: Pick<World, 'winner'> & Partial<Pick<World, 'survival' | 'time' | 'players'>>): { save: Save; earned: Earned; record: boolean } {
  const done = (change: Partial<Save>, pay: number, first: number, record: boolean) => ({ save: { ...x, ...change, coins: x.coins + pay + first }, earned: { pay, first }, record })
  if (w.survival) {
    const { cleared } = w.survival, record = cleared > x.best[m.level]
    return done(record ? { best: { ...x.best, [m.level]: cleared } } : {}, Math.round(cleared * PAY.wave[m.level]), 0, record)
  }
  const f = fieldOf(m), lost = (w.time ?? 0) >= PAY.loseAfter ? PAY.lose : 0
  if (f) {
    const pay = PAY.win[m.level] * PAY.big, won = x.big[keyOf(f)] ?? [], record = w.winner === 0 && !won.includes(m.level)
    if (w.winner === 0) return done({ big: { ...x.big, [keyOf(f)]: pick(LEVEL_IDS, [...won, m.level]) } }, pay, record ? PAY.first : 0, record)
    // 함께 1등이면(비김) 2등과 같이 친다
    const place = Math.max(2, w.players?.[0].place ?? 0), share = f.mode === 'ffa' && w.players?.[0].place ? PAY.place[f.sides.length][place - 2] : undefined
    return done({}, share ? Math.round(pay * share) : lost, 0, false)
  }
  if (w.winner !== 0) return done({}, lost, 0, false)
  const pay = PAY.win[m.level]
  if (m.mode === 'special') {
    const record = !x.rules.includes(m.rule)
    return done({ rules: pick(RULE_IDS, [...x.rules, m.rule]) }, pay, record ? PAY.first : 0, record)
  }
  const record = !x.won.includes(m.level)
  return done({ won: pick(LEVEL_IDS, [...x.won, m.level]) }, pay, record ? PAY.first : 0, record)
}
