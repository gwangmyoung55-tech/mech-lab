import { ENEMIES, type EnemyId, type Style } from '../data/enemies.ts'
import { LEVELS, type Brain } from '../data/modes.ts'
import { commanded } from './bodies.ts'
import { assemble, type UnitStats } from './assembly.ts'
import { damage } from './damage.ts'
import { costProblem, SKILLS } from './skills.ts'
import { flyProblem, landProblem } from './flight.ts'
import { holds, onPlant } from './power.ts'
import { SIGNALS, type Reply } from './signals.ts'
import { visibleEnemies } from './vision.ts'
import { BASE_ARMOR, BASE_HP, foeBases, hasBase, nearestFoeBase, SP_LIMIT, TICK, WATT_MAX, type Command, type Unit, type Vec, type Who, type World, seats } from './world.ts'

const THINK = 0.5
/** 이만큼(초) 지난 정찰 기록은 잊는다. */
const MEMORY = 60
const HURT = 0.35
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)

/** 지금까지 본 적을 상대로 와트당 얼마나 잘 싸울지. 상대 기지도 표적 하나로 친다. */
function worth(s: UnitStats, foes: UnitStats[]): number {
  const rate = (x: UnitStats) => (x.salvo * 3) / (x.interval + x.fastest * 2) // 속사포는 대체로 달아오른 채 싸운다
  const dps = (armor: number, air: boolean) => ((air ? s.hitsAir : s.hitsGround) ? damage(s.attack, s.pierce, armor) * rate(s) * (s.splash ? 1.6 : 1) : 0)
  const deal = (dps(BASE_ARMOR, false) + foes.reduce((n, f) => n + dps(f.armor, f.air), 0)) / (foes.length + 1)
  const take = foes.reduce((n, f) => n + ((s.air ? f.hitsAir : f.hitsGround) ? damage(f.attack, f.pierce, s.armor) * rate(f) * (f.splash ? 1.6 : 1) : 0), 4) / (foes.length + 1)
  return Math.sqrt((deal * (s.hp + s.shield)) / take) * (1 + s.range / 20) / s.watt
}

/** 플레이어와 같은 정보(자기 상태, 보이는 적, 기지 위치)만 보고 명령을 만든다. */
export function createController(style: Style, who: Who, brain: Brain = LEVELS.normal): (w: World) => Command[] {
  /** 협곡의 오른쪽에서 시작했는지. 기지가 옮겨 가도 들르는 길은 바뀌지 않는다. */
  let east: boolean | null = null
  let slot = -1, wave = style.wave, thinkAt = 0, rootAt = 15, waves = 0, wary = false
  /** 출정한 유닛과 그 부대가 다음에 들를 곳 */
  const marching = new Map<number, Vec[]>()
  /** 출정한 유닛이 노리는 기지의 주인 */
  const aims = new Map<number, Who>()
  /** 동료의 신호: 어디까지 들었는지, 공격할 곳, 지키러 간 유닛과 돌아올 시각 */
  let heard = -1, push: { at: Vec; until: number } | null = null
  const guards = new Map<number, number>()
  const met = new Map<number, { stats: UnitStats; at: number }>()

  const choose = (w: World): number => {
    const { deck } = w.players[who]
    // 네 번에 한 번은 평소 비율대로 만들어 정찰병 같은 역할이 사라지지 않게 한다.
    if (!brain.smart || !met.size || w.rng() < 0.25) return style.cycle[Math.floor(w.rng() * style.cycle.length)]
    const foes = [...met.values()].map(m => m.stats)
    const odds = deck.map(b => { const r = b && assemble(b); return r?.ok ? worth(r.stats, foes) ** 3 : 0 })
    let roll = w.rng() * odds.reduce((a, b) => a + b, 0)
    return Math.max(0, odds.findIndex(o => o > 0 && (roll -= o) <= 0))
  }

  /** 칠 기지. 가깝고 약한 곳을, 각개전투에서는 나를 때린 곳도 노린다. 상대가 사람인지는 모른다. */
  const pickBase = (w: World): Who => {
    const p = w.players[who], home = w.map.bases[who], up = foeBases(w, p.side)
    if (up.length <= 1) return up[0] ?? w.players.findIndex(q => q.side !== p.side)
    const score = (i: Who): number => {
      const q = w.players[i], crowd = q.struckAt.filter((t, by) => by !== who && w.time - t < 15).length
      return gap(home, w.map.bases[i]) * (0.45 + (0.55 * q.baseHp) / (BASE_HP * w.rules.baseHp)) * (0.85 + w.rng() * 0.3)
        * (w.rules.ffa ? (w.time - p.hurtAt[i] < 60 ? 0.7 : 1) * (crowd >= 2 ? 1.6 : 1) : 1)
    }
    return up.map(i => ({ i, s: score(i) })).reduce((a, b) => (b.s < a.s ? b : a)).i
  }

  /** 기지가 위험한 동료가 있으면 그 기지에 들러서 간다. */
  const helpAlly = (w: World, foes: Unit[]): Vec[] => {
    const at = w.players.findIndex((q, i) => i !== who && q.side === w.players[who].side && hasBase(w, i) && seats(foes.filter(f => gap(f.pos, w.map.bases[i]) < 12)) >= 2)
    return at < 0 ? [] : [{ x: w.map.bases[at].x + w.map.bases[at].face.x * 4, y: w.map.bases[at].y + w.map.bases[at].face.y * 4 }]
  }

  /** 세 번에 한 번은 우리 것이 아닌 가까운 발전소에 들러 간다. 차지할 지상 유닛이 있어야 한다. */
  const seize = (w: World, us: Unit[]): Vec[] => {
    const open = w.plants.filter(p => p.side !== w.players[who].side)
    if (waves % 3 || !open.length || us.filter(holds).length < 2) return []
    return [open.reduce((a, b) => (gap(b.at, us[0].pos) < gap(a.at, us[0].pos) ? b : a)).at]
  }

  /** 상대 기지와 보이는 적에게서 멀고, 가까이 날아가 내릴 수 있는 곳. 지금 자리보다 앞으로는 나가지 않는다. */
  const refuge = (w: World, home: Vec, goal: Vec, foes: Unit[]): Vec | null => {
    const spots: { at: Vec; s: number }[] = [], from = gap(home, goal)
    for (let y = 3; y < w.map.height - 2; y += 3) for (let x = 3; x < w.map.width - 2; x += 3) {
      const at = { x, y }, trip = gap(at, home), far = gap(at, goal), safe = Math.min(16, ...foes.map(f => gap(f.pos, at)))
      if (trip >= 7 && trip <= 22 && far >= from - 2 && safe >= 12) spots.push({ at, s: far + safe - trip * 0.5 })
    }
    return spots.sort((a, b) => b.s - a.s).find(p => !landProblem(w, who, p.at))?.at ?? null
  }

  return w => {
    if (w.time + TICK / 2 < thinkAt) return []
    thinkAt = w.time + THINK
    const p = w.players[who], { side } = p, home = w.map.bases[who], goal = nearestFoeBase(w, side, home)
    if (p.out && w.rules.ffa) return []
    const mine = w.units.filter(u => u.owner === who && commanded(u)), foes = visibleEnemies(w, side)
    const out: Command[] = [], skills = brain.skills && w.rules.skills
    const send = (us: Unit[], to: Vec) => { if (us.length) out.push({ t: 'order', units: us.map(u => u.id), order: { t: 'attackMove', to } }) }
    east ??= home.face.x < 0
    const flip = (v: Vec): Vec => (!east ? v : { x: w.map.width - v.x, y: v.y })
    let watt = p.watt

    if (brain.smart) {
      for (const f of foes) { if (f.hive !== null) continue; met.set(f.id, { stats: f.stats, at: w.time }); wary ||= f.stats.splash > 0 && f.stats.hitsGround }
      for (const [id, m] of met) if (w.time - m.at > MEMORY) met.delete(id)
    }

    // 생산
    for (let n = Math.ceil(seats(mine)); n < w.rules.unitCap && !p.flight; n++) {
      if (slot < 0) slot = choose(w)
      const build = p.deck[slot], r = build && assemble(build)
      if (!r || !r.ok || r.stats.watt > watt) break
      watt -= r.stats.watt
      out.push({ t: 'produce', slot })
      slot = -1
    }

    // 피난: 기지가 반 넘게 부서진 뒤 공격이 멎은 틈에 더 외진 곳으로 옮긴다. 둘러싸인 채 뜨면 쏘지도 만들지도 못해 오히려 진다.
    if (brain.skills && p.baseHp < BASE_HP * w.rules.baseHp * 0.5 && w.time - Math.max(...p.struckAt) < 40 && !flyProblem(w, who) && !foes.some(f => gap(f.pos, home) < 16)) {
      const to = refuge(w, home, goal, foes)
      if (to) out.push({ t: 'fly', to })
    }

    // 봉쇄: 교전 중 뭉친 적에게
    if (skills && w.time >= rootAt && watt >= SKILLS.root.watt && p.sp + SKILLS.root.sp <= SP_LIMIT) {
      const hot = foes.find(f => seats(foes.filter(g => gap(f.pos, g.pos) <= SKILLS.root.radius)) >= 3 && seats(mine.filter(m => gap(m.pos, f.pos) < 9)) >= 3)
      if (hot) { out.push({ t: 'skill', skill: 'root', at: { ...hot.pos } }); watt -= SKILLS.root.watt; rootAt = w.time + 25 }
    }
    // 즉시 충전: 와트가 바닥났고 이미 쉬는 중이 아닐 때, SP의 절반까지만
    if (skills && watt < 120 && w.time > 80 && w.time >= p.wattPausedUntil && p.sp <= SP_LIMIT / 2 && WATT_MAX - watt > 800)
      out.push({ t: 'skill', skill: 'charge' })

    // 후퇴: 크게 다친 유닛은 기지로 물러났다가 모이면 와트로 되돌린다.
    const hurt = brain.smart && !p.out ? mine.filter(u => u.hp <= u.stats.hp * HURT) : []
    const flee = hurt.filter(u => gap(u.pos, home) > 9 && gap(u.pos, goal) > 12 && u.order.t !== 'move' && foes.some(f => gap(f.pos, u.pos) < 14))
    for (const u of flee) marching.delete(u.id)
    if (flee.length) out.push({ t: 'order', units: flee.map(u => u.id), order: { t: 'move', to: { x: home.x + home.face.x * 5, y: home.y + home.face.y * 5 } } })
    const spent = hurt.filter(u => gap(u.pos, home) <= 9)
    if (skills && spent.reduce((n, u) => n + u.stats.watt, 0) >= 500 && !costProblem(w, who, 'refund')) out.push({ t: 'skill', skill: 'refund', units: spent.map(u => u.id) })

    // 방어와 출정
    const alive = new Set(mine.map(u => u.id)), away = new Set(flee.map(u => u.id))
    for (const m of [marching, aims, guards]) for (const id of m.keys()) if (!alive.has(id)) m.delete(id)
    for (const [id, until] of guards) if (w.time >= until) { guards.delete(id); send(mine.filter(u => u.id === id), { x: home.x + home.face.x * 5, y: home.y + home.face.y * 5 }) }
    const idleHome = mine.filter(u => !marching.has(u.id) && !away.has(u.id) && !guards.has(u.id) && u.order.t !== 'move')
    const threat = foes.filter(f => gap(f.pos, home) < 15).sort((a, b) => gap(a.pos, home) - gap(b.pos, home))[0]

    // 동료의 신호에 답하고 따른다. 답은 실제로 할 일과 같다.
    for (const s of w.signals) {
      if (s.time <= heard || s.by === who || w.players[s.by].side !== side) continue
      heard = s.time
      const field = mine.filter(u => marching.has(u.id) && !away.has(u.id))
      let say: Reply = 'busy'
      if (!threat && s.kind === 'attack') {
        say = field.length || idleHome.length > 1 ? 'go' : 'soon'
        push = { at: s.at, until: w.time + (say === 'go' ? SIGNALS.attack.time : 60) }
        for (const u of field) marching.set(u.id, [w.map.bases[aims.get(u.id) ?? pickBase(w)]])
        send(field, s.at)
      } else if (!threat) {
        say = idleHome.length ? 'go' : 'none'
        for (const u of idleHome) guards.set(u.id, w.time + SIGNALS.guard.time)
        send(idleHome, s.at)
      }
      out.push({ t: 'reply', say })
    }
    if (push && w.time > push.until) push = null
    const free = idleHome.filter(u => !guards.has(u.id))
    if (threat) send(free.filter(u => u.order.t === 'idle'), threat.pos)
    // 첫 부대로 떠본 뒤, 범위 공격을 본 적이 없으면 더 크게 모아서 간다.
    else if (free.length && seats(free) >= (p.out ? 0 : push ? 2 : wave + (brain.smart && !wary && waves > 0 ? 3 : 0)) && w.time >= brain.marchFrom) {
      const aim = pickBase(w), help = helpAlly(w, foes), via = push ? [push.at] : w.map.id === 'canyon' && style.via?.length ? [flip(style.via[waves % style.via.length])] : help.length ? help : seize(w, free)
      const route = [...via, w.map.bases[aim]]
      waves++
      wave = Math.min(w.rules.unitCap - 1, style.wave + Math.floor(w.rng() * 3) - 1)
      for (const u of free) { marching.set(u.id, route.slice(1)); aims.set(u.id, aim) }
      send(free, route[0])
    }
    // 노리던 기지가 무너진 부대는 다른 기지로 돌린다.
    const lost = mine.filter(u => aims.has(u.id) && marching.has(u.id) && !hasBase(w, aims.get(u.id)!))
    if (lost.length && foeBases(w, side).length) {
      const aim = pickBase(w), to = w.map.bases[aim]
      for (const u of lost) { aims.set(u.id, aim); marching.set(u.id, [to]) }
      send(lost, to)
    }
    // 방금 떠난 부대는 아직 명령이 닿지 않아 쉬는 것처럼 보인다. 협곡에서는 이 틈에 들를 곳을 건너뛰어 왔고, 지금의 기지전 균형이 거기에 맞춰져 있어 그대로 둔다.
    const leaving = new Set(w.map.id === 'canyon' ? [] : out.flatMap(c => (c.t === 'order' ? c.units : [])))
    // 도착해서 할 일이 없어진 유닛은 다음 목적지로
    const stalled = mine.filter(u => marching.has(u.id) && u.order.t === 'idle' && !leaving.has(u.id))
    // 발전소에 닿은 부대는 차지할 때까지 머문다.
    const taking = w.plants.filter(p => p.side !== side && mine.some(u => holds(u) && onPlant(p, u.pos)))
    for (const u of stalled) {
      if (taking.some(p => onPlant(p, u.pos))) continue
      const rest = marching.get(u.id)!, end = aims.has(u.id) ? w.map.bases[aims.get(u.id)!] : goal
      if (rest.length) { send([u], rest[0]); marching.set(u.id, rest.length > 1 ? rest.slice(1) : rest) }
      else if (gap(u.pos, end) > 4) send([u], end)
    }
    return out
  }
}
export const createAi = (id: EnemyId, who: Who): ((w: World) => Command[]) => createController(ENEMIES[id], who)
