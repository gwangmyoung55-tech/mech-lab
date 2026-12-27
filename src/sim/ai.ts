import { ENEMIES, type EnemyId, type Style } from '../data/enemies.ts'
import { LEVELS, type Brain } from '../data/modes.ts'
import { commanded } from './bodies.ts'
import { assemble, type UnitStats } from './assembly.ts'
import { damage } from './damage.ts'
import { costProblem, SKILLS } from './skills.ts'
import { visibleEnemies } from './vision.ts'
import { BASE_ARMOR, other, SP_LIMIT, TICK, WATT_MAX, type Command, type Side, type Unit, type Vec, type World, seats } from './world.ts'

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
export function createController(style: Style, side: Side, brain: Brain = LEVELS.normal): (w: World) => Command[] {
  let slot = -1, wave = style.wave, thinkAt = 0, rootAt = 15, waves = 0, wary = false
  /** 출정한 유닛과 그 부대가 다음에 들를 곳 */
  const marching = new Map<number, Vec[]>()
  const met = new Map<number, { stats: UnitStats; at: number }>()

  const choose = (w: World): number => {
    const { deck } = w.players[side]
    // 네 번에 한 번은 평소 비율대로 만들어 정찰병 같은 역할이 사라지지 않게 한다.
    if (!brain.smart || !met.size || w.rng() < 0.25) return style.cycle[Math.floor(w.rng() * style.cycle.length)]
    const foes = [...met.values()].map(m => m.stats)
    const odds = deck.map(b => { const r = b && assemble(b); return r?.ok ? worth(r.stats, foes) ** 3 : 0 })
    let roll = w.rng() * odds.reduce((a, b) => a + b, 0)
    return Math.max(0, odds.findIndex(o => o > 0 && (roll -= o) <= 0))
  }

  return w => {
    if (w.time + TICK / 2 < thinkAt) return []
    thinkAt = w.time + THINK
    const p = w.players[side], home = w.map.bases[side], goal = w.map.bases[other(side)]
    const mine = w.units.filter(u => u.side === side && commanded(u)), foes = visibleEnemies(w, side)
    const out: Command[] = [], skills = brain.skills && w.rules.skills
    const send = (us: Unit[], to: Vec) => { if (us.length) out.push({ t: 'order', units: us.map(u => u.id), order: { t: 'attackMove', to } }) }
    const flip = (v: Vec): Vec => (side === 0 ? v : { x: w.map.width - v.x, y: v.y })
    let watt = p.watt

    if (brain.smart) {
      for (const f of foes) { if (f.hive !== null) continue; met.set(f.id, { stats: f.stats, at: w.time }); wary ||= f.stats.splash > 0 && f.stats.hitsGround }
      for (const [id, m] of met) if (w.time - m.at > MEMORY) met.delete(id)
    }

    // 생산
    for (let n = Math.ceil(seats(mine)); n < w.rules.unitCap; n++) {
      if (slot < 0) slot = choose(w)
      const build = p.deck[slot], r = build && assemble(build)
      if (!r || !r.ok || r.stats.watt > watt) break
      watt -= r.stats.watt
      out.push({ t: 'produce', slot })
      slot = -1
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
    const hurt = brain.smart ? mine.filter(u => u.hp <= u.stats.hp * HURT) : []
    const flee = hurt.filter(u => gap(u.pos, home) > 9 && gap(u.pos, goal) > 12 && u.order.t !== 'move' && foes.some(f => gap(f.pos, u.pos) < 14))
    for (const u of flee) marching.delete(u.id)
    if (flee.length) out.push({ t: 'order', units: flee.map(u => u.id), order: { t: 'move', to: { x: home.x + (goal.x > home.x ? 5 : -5), y: home.y } } })
    const spent = hurt.filter(u => gap(u.pos, home) <= 9)
    if (skills && spent.reduce((n, u) => n + u.stats.watt, 0) >= 500 && !costProblem(w, side, 'refund')) out.push({ t: 'skill', skill: 'refund', units: spent.map(u => u.id) })

    // 방어와 출정
    const alive = new Set(mine.map(u => u.id)), away = new Set(flee.map(u => u.id))
    for (const id of marching.keys()) if (!alive.has(id)) marching.delete(id)
    const idleHome = mine.filter(u => !marching.has(u.id) && !away.has(u.id) && u.order.t !== 'move')
    const threat = foes.filter(f => gap(f.pos, home) < 15).sort((a, b) => gap(a.pos, home) - gap(b.pos, home))[0]
    if (threat) send(idleHome.filter(u => u.order.t === 'idle'), threat.pos)
    // 첫 부대로 떠본 뒤, 범위 공격을 본 적이 없으면 더 크게 모아서 간다.
    else if (seats(idleHome) >= wave + (brain.smart && !wary && waves > 0 ? 3 : 0) && w.time >= brain.marchFrom) {
      const via = style.via?.length ? [flip(style.via[waves % style.via.length])] : []
      const route = [...via, goal]
      waves++
      wave = Math.min(w.rules.unitCap - 1, style.wave + Math.floor(w.rng() * 3) - 1)
      for (const u of idleHome) marching.set(u.id, route.slice(1))
      send(idleHome, route[0])
    }
    // 도착해서 할 일이 없어진 유닛은 다음 목적지로
    const stalled = mine.filter(u => marching.has(u.id) && u.order.t === 'idle')
    for (const u of stalled) {
      const rest = marching.get(u.id)!
      if (rest.length) { send([u], rest[0]); marching.set(u.id, rest.length > 1 ? rest.slice(1) : rest) }
      else if (gap(u.pos, goal) > 4) send([u], goal)
    }
    return out
  }
}
export const createAi = (id: EnemyId, side: Side): ((w: World) => Command[]) => createController(ENEMIES[id], side)
