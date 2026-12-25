import { ENEMIES, type EnemyId, type Style } from '../data/enemies.ts'
import { assemble } from './assembly.ts'
import { SKILLS } from './skills.ts'
import { visibleEnemies } from './vision.ts'
import { other, SP_LIMIT, TICK, UNIT_CAP, WATT_MAX, type Command, type Side, type Unit, type Vec, type World } from './world.ts'

const THINK = 0.5
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)

/** 플레이어와 같은 정보(자기 상태, 보이는 적, 기지 위치)만 보고 명령을 만든다. */
export function createController(style: Style, side: Side): (w: World) => Command[] {
  let slot = -1, wave = style.wave, thinkAt = 0, rootAt = 15, waves = 0
  /** 출정한 유닛과 그 부대가 다음에 들를 곳 */
  const marching = new Map<number, Vec[]>()

  return w => {
    if (w.time + TICK / 2 < thinkAt) return []
    thinkAt = w.time + THINK
    const p = w.players[side], home = w.map.bases[side], goal = w.map.bases[other(side)]
    const mine = w.units.filter(u => u.side === side), foes = visibleEnemies(w, side)
    const out: Command[] = []
    const send = (us: Unit[], to: Vec) => { if (us.length) out.push({ t: 'order', units: us.map(u => u.id), order: { t: 'attackMove', to } }) }
    const flip = (v: Vec): Vec => (side === 0 ? v : { x: w.map.width - v.x, y: v.y })
    let watt = p.watt

    // 생산
    for (let n = mine.length; n < UNIT_CAP; n++) {
      if (slot < 0) slot = style.cycle[Math.floor(w.rng() * style.cycle.length)]
      const build = p.deck[slot], r = build && assemble(build)
      if (!r || !r.ok || r.stats.watt > watt) break
      watt -= r.stats.watt
      out.push({ t: 'produce', slot })
      slot = -1
    }

    // 봉쇄: 교전 중 뭉친 적에게
    if (w.time >= rootAt && watt >= SKILLS.root.watt && p.sp + SKILLS.root.sp <= SP_LIMIT) {
      const hot = foes.find(f => foes.filter(g => gap(f.pos, g.pos) <= SKILLS.root.radius).length >= 3 && mine.filter(m => gap(m.pos, f.pos) < 9).length >= 3)
      if (hot) { out.push({ t: 'skill', skill: 'root', at: { ...hot.pos } }); watt -= SKILLS.root.watt; rootAt = w.time + 25 }
    }
    // 즉시 충전: 와트가 바닥났고 이미 쉬는 중이 아닐 때, SP의 절반까지만
    if (watt < 120 && w.time > 80 && w.time >= p.wattPausedUntil && p.sp <= SP_LIMIT / 2 && WATT_MAX - watt > 800)
      out.push({ t: 'skill', skill: 'charge' })

    // 방어와 출정
    const alive = new Set(mine.map(u => u.id))
    for (const id of marching.keys()) if (!alive.has(id)) marching.delete(id)
    const idleHome = mine.filter(u => !marching.has(u.id))
    const threat = foes.filter(f => gap(f.pos, home) < 15).sort((a, b) => gap(a.pos, home) - gap(b.pos, home))[0]
    if (threat) send(idleHome.filter(u => u.order.t === 'idle'), threat.pos)
    else if (idleHome.length >= wave) {
      const via = style.via?.length ? [flip(style.via[waves % style.via.length])] : []
      const route = [...via, goal]
      waves++
      wave = style.wave + Math.floor(w.rng() * 3) - 1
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
