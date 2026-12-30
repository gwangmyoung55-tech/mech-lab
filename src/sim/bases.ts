import { aloft } from './flight.ts'
import { commanded } from './bodies.ts'
import type { Hit } from './combat.ts'
import { damage } from './damage.ts'
import { isBlocked } from './path.ts'
import { BARRIER_TIME, CHEER_REACH, DRONE_HEAL, DRONE_REACH, MINE, REPAIR_AFTER } from '../data/baseParts.ts'
import { hasBase, maxBaseHp, sideOf, TICK, wattMax, type Unit, type Vec, type Who, type World } from './world.ts'

/** 각개전투의 마지막 결판: 이 시각(초)부터 모든 기지가 1초에 이 비율씩 녹는다. */
export const MELT_AT = 720
const MELT = 0.01
/** 각개전투에서 부서진 기지를 가장 많이 때린 지휘관이 얻는 와트 */
export const BOUNTY = 400

export function melt(w: World): void {
  if (!w.rules.ffa || w.time < MELT_AT) return
  w.players.forEach((p, who) => { if (!p.out) p.baseHp -= maxBaseHp(w, who) * MELT * TICK })
}

/** 방어막을 새로 채우고, 한동안 맞지 않은 기지를 고친다. */
export function tend(w: World): void {
  w.players.forEach((p, who) => {
    if (p.out) return
    if (p.kit.barrier && w.time >= p.barrierAt + BARRIER_TIME) { p.barrier = p.kit.barrier; p.barrierAt = w.time }
    const most = maxBaseHp(w, who)
    if (p.kit.repair && p.baseHp > 0 && p.baseHp < most && w.time - Math.max(...p.struckAt) >= REPAIR_AFTER) p.baseHp = Math.min(most, p.baseHp + p.kit.repair * TICK)
  })
}
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
const grounded = (u: Unit): boolean => (!u.stats.air || u.perched) && !u.hop

/** 지뢰를 하나씩 깐다. 바위와 다른 지뢰를 피해 기지를 빙 둘러 놓는다. */
function layMine(w: World, who: Who): void {
  const p = w.players[who], base = w.map.bases[who]
  if (!p.kit.mines || aloft(p) || p.flight || w.time < p.mineAt) return
  p.mineAt = w.time + MINE.every
  const mine = w.mines.filter(m => m.from === who)
  if (mine.length >= p.kit.mines) {
    const old = mine.reduce((a, b) => (gap(b.pos, base) > gap(a.pos, base) ? b : a))
    if (gap(old.pos, base) <= MINE.far) return
    w.mines = w.mines.filter(m => m !== old)
  }
  for (let i = 0; i < 16; i++) {
    const n = p.minesLaid++, a = Math.atan2(base.face.y, base.face.x) + n * 2.4, r = 4.6 + (n % 3) * 0.9, pos = { x: base.x + Math.cos(a) * r, y: base.y + Math.sin(a) * r }
    if (pos.x < 1 || pos.y < 1 || pos.x > w.map.width - 1 || pos.y > w.map.height - 1 || isBlocked(w.map, pos.x, pos.y) || w.mines.some(m => gap(m.pos, pos) < 1.6)) continue
    w.mines.push({ id: w.nextId++, from: who, pos }); w.events.push({ t: 'mine', act: 'lay', side: p.side, pos: { ...pos } })
    return
  }
}
/** 밟힌 지뢰를 터뜨린다. */
function stepMines(w: World, hits: Hit[]): void {
  if (!w.mines.length) return
  w.mines = w.mines.filter(m => {
    const side = sideOf(w, m.from), foes = w.units.filter(u => u.side !== side && u.hive === null && grounded(u))
    if (!foes.some(u => gap(u.pos, m.pos) <= MINE.touch)) return !w.players[m.from].out
    for (const u of foes) if (gap(u.pos, m.pos) <= MINE.blast) hits.push({ from: m.from, slot: null, weapon: 'mine', air: false, target: u, direct: false, amount: damage(MINE.attack, MINE.pierce, u.stats.armor), origin: { ...m.pos }, bounced: false })
    w.events.push({ t: 'mine', act: 'boom', side, pos: { ...m.pos } })
    return false
  })
}
/** 지뢰, 지휘 안테나, 수리 드론 */
export function serve(w: World, hits: Hit[]): void {
  w.players.forEach((p, who) => { if (hasBase(w, who)) layMine(w, who) })
  stepMines(w, hits)
  const near = (u: Unit, who: Who, reach: number): boolean => gap(u.pos, w.map.bases[who]) <= reach
  const towers = w.players.flatMap((p, who) => (p.kit.cheer && hasBase(w, who) && !aloft(p) ? [who] : []))
  for (const u of w.units) {
    u.cheered = 0
    for (const who of towers) if (u.side === sideOf(w, who) && near(u, who, CHEER_REACH)) u.cheered = Math.max(u.cheered, w.players[who].kit.cheer)
  }
  w.players.forEach((p, who) => {
    if (!p.kit.drones) return
    const was = p.mending
    p.mending = []
    if (!hasBase(w, who) || aloft(p)) return
    const score = (u: Unit): number => u.hp / u.stats.hp - (was.includes(u.id) ? 0.05 : 0) // 비슷하게 다친 유닛 사이를 오가지 않는다
    const hurt = w.units.filter(u => u.side === p.side && commanded(u) && u.hp > 0 && u.hp < u.stats.hp && near(u, who, DRONE_REACH)).sort((a, b) => score(a) - score(b) || a.id - b.id).slice(0, p.kit.drones)
    for (const u of hurt) { u.hp = Math.min(u.stats.hp, u.hp + DRONE_HEAL * TICK); p.mending.push(u.id) }
  })
}
/** 기지가 실제로 입는 피해. 장갑 엔진이 줄이고 방어막이 먼저 막는다. */
export function baseHurt(w: World, who: Who, amount: number): number {
  const p = w.players[who], hurt = aloft(p) ? amount * p.kit.flyHurt : amount, held = Math.min(p.barrier, hurt)
  p.barrier -= held
  return hurt - held
}

/** 부서진 기지를 치우고 순위와 승패를 정한다. 한 틱에 부서진 기지는 모두 함께 센다. */
export function settleBases(w: World): void {
  const down = w.players.flatMap((p, i) => (hasBase(w, i) && p.baseHp <= 0 ? [i] : []))
  if (!down.length) return
  for (const i of down) { w.players[i].out = true; w.players[i].flight = null }
  const left = new Set(w.players.filter(p => !p.out).map(p => p.side))
  for (const i of down) {
    const p = w.players[i], most = Math.max(...p.hitBy), top = p.hitBy.indexOf(most)
    let bounty = null
    if (w.rules.ffa) {
      p.place = left.size + 1
      if (most > 0 && !w.players[top].out) {
        const q = w.players[top], amount = Math.min(BOUNTY, wattMax(w, top) - q.watt)
        q.watt += amount; bounty = { who: top, amount }
      }
      for (const u of w.units) if (u.owner === i) w.events.push({ t: 'death', id: u.id, side: u.side, pos: { ...u.pos }, air: u.stats.air, watt: u.stats.watt, leg: u.leg, marked: false })
      w.units = w.units.filter(u => u.owner !== i)
    }
    w.events.push({ t: 'fall', who: i, side: p.side, at: { ...w.map.bases[i] }, bounty })
  }
  if (left.size > 1) return
  w.winner = left.size ? [...left][0] : 'draw'
  if (w.rules.ffa) for (const p of w.players) if (!p.out) p.place = 1
}
