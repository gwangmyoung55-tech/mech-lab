import type { GameMap } from '../data/map.ts'
import { goTo } from './movement.ts'
import { clampToMap, isBlocked } from './path.ts'
import { PLANT_RADIUS } from './power.ts'
import { SLAM_REACH } from '../data/baseParts.ts'
import type { Hit } from './combat.ts'
import { damage } from './damage.ts'
import { BASE_RADIUS, nearestFoeBase, sideOf, TICK, type Player, type Vec, type Who, type World } from './world.ts'

/** 이동 속도(칸/초)는 가장 느린 달팽이와 같다. */
export const FLY_SPEED = 1.5
/** 다른 기지에서 떨어져야 하는 거리. 적 기지는 기지 포탑끼리 닿지 않을 만큼 멀어야 한다. */
const FOE_GAP = 10, ALLY_GAP = 6, MIN_TRIP = 4, MIN_ROLL = 2

/** roll은 땅을 굴러가는 중. route는 앞으로 지날 자리들 */
export type Flight = { phase: 'rise' | 'fly' | 'land' | 'roll'; /** 이 단계가 시작된 시각 */ since: number; to: Vec; route: Vec[] }

const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
/** 기지는 칸에 맞춰 네 칸씩 차지한다. */
export const landingSpot = (at: Vec): Vec => ({ x: Math.round(at.x), y: Math.round(at.y) })
const tiles = (at: Vec): [number, number][] => Array.from({ length: 4 * BASE_RADIUS ** 2 }, (_, i) => [at.x - BASE_RADIUS + (i % (2 * BASE_RADIUS)), at.y - BASE_RADIUS + Math.floor(i / (2 * BASE_RADIUS))])
const mark = (map: GameMap, at: Vec, on: boolean): void => { for (const [x, y] of tiles(at)) map.blocked[y * map.width + x] = on }

/** 걸어 다닐 수 있는 땅이 몇 덩이로 나뉘어 있는지 */
function regions({ width: W, height: H }: GameMap, blocked: boolean[]): number {
  const seen = blocked.slice(), stack: number[] = []
  let n = 0
  for (let s = 0; s < seen.length; s++) {
    if (seen[s]) continue
    n++; seen[s] = true; stack.push(s)
    while (stack.length) {
      const i = stack.pop()!, x = i % W, y = (i - x) / W
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) if (j >= 0 && !seen[j]) { seen[j] = true; stack.push(j) }
    }
  }
  return n
}

/** 공중에 떠 있어서 쏘지도 만들지도 못하는 기지인지. 굴러가는 기지는 땅에 있다. */
export const aloft = (p: Player): boolean => !!p.flight && p.flight.phase !== 'roll'

/** 굴러가는 기지가 그 자리에 설 만큼 비어 있는지. own은 막힌 칸으로 치지 않을 내 자리 */
function roomy(w: World, who: Who, at: Vec, own: Set<number>): boolean {
  const { map } = w
  if (at.x < BASE_RADIUS || at.y < BASE_RADIUS || at.x > map.width - BASE_RADIUS || at.y > map.height - BASE_RADIUS) return false
  if (tiles(at).some(([x, y]) => map.blocked[y * map.width + x] && !own.has(y * map.width + x))) return false
  if (w.plants.some(p => gap(p.at, at) < BASE_RADIUS + 1)) return false
  return !w.players.some((p, i) => i !== who && !p.out && p.flight?.phase !== 'fly' && Math.max(Math.abs(map.bases[i].x - at.x), Math.abs(map.bases[i].y - at.y)) < 2 * BASE_RADIUS)
}
/** 지금 자리에서 굴러서 갈 수 있는 자리들. 가까운 것이 앞에 있고, back으로 온 길을 되짚는다. */
function rollable(w: World, who: Who, until?: Vec): { at: Vec; back: number }[] {
  const { map } = w, start = landingSpot(map.bases[who]), own = new Set(w.players[who].flight ? [] : tiles(start).map(([x, y]) => y * map.width + x))
  const W = map.width + 1, room = new Map<number, boolean>(), ok = (x: number, y: number): boolean => {
    const i = y * W + x; let v = room.get(i)
    if (v === undefined) { v = roomy(w, who, { x, y }, own); room.set(i, v) }
    return v
  }
  const out = [{ at: start, back: -1 }], seen = new Set([start.y * W + start.x])
  for (let i = 0; i < out.length; i++) {
    const { x, y } = out[i].at
    if (until && x === until.x && y === until.y) break
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const key = (y + dy) * W + x + dx
      if (seen.has(key) || !ok(x + dx, y + dy) || (dx && dy && !(ok(x + dx, y) && ok(x, y + dy)))) continue
      seen.add(key); out.push({ at: { x: x + dx, y: y + dy }, back: i })
    }
  }
  return out
}
/** 굴러갈 길. 막혔으면 null */
export function rollRoute(w: World, who: Who, to: Vec): Vec[] | null {
  const all = rollable(w, who, to), route: Vec[] = []
  let i = all.findIndex(n => n.at.x === to.x && n.at.y === to.y)
  if (i < 0) return null
  for (; i > 0; i = all[i].back) route.unshift(all[i].at)
  return route
}

/** 지금 날아오를 수 없는 이유. 날 수 있으면 null */
export function flyProblem(w: World, who: Who): string | null {
  const p = w.players[who]
  if (p.out) return '기지가 부서졌어요.'
  if (!p.kit.fly) return '고정 닻을 단 기지는 움직일 수 없어요.'
  if (p.flight) return '기지가 이미 이동하고 있어요.'
  return w.time < p.flyReady ? `${Math.ceil(p.flyReady - w.time)}초 뒤에 다시 ${p.kit.way === 'fly' ? '날' : p.kit.way === 'roll' ? '굴러갈' : '뛸'} 수 있어요.` : null
}

/** 그 자리로 옮길 수 없는 이유. 옮길 수 있으면 null */
export function landProblem(w: World, who: Who, where: Vec): string | null {
  const why = moveProblem(w, who, where)
  return w.players[who].kit.way === 'roll' ? why?.replace('내릴 수', '갈 수') ?? null : why
}
function moveProblem(w: World, who: Who, where: Vec): string | null {
  const { map } = w, at = landingSpot(where), home = map.bases[who]
  if (at.x < BASE_RADIUS || at.y < BASE_RADIUS || at.x > map.width - BASE_RADIUS || at.y > map.height - BASE_RADIUS) return '맵 밖에는 내릴 수 없어요.'
  const { way, far: most } = w.players[who].kit
  if (gap(at, home) < (way === 'roll' ? MIN_ROLL : MIN_TRIP)) return '지금 자리와 너무 가까워요.'
  if (gap(at, home) > most) return `한 번에 ${most}칸까지만 뛸 수 있어요.`
  return parkProblem(w, who, at) ?? (way === 'roll' && !rollRoute(w, who, at) ? '굴러갈 길이 없어요. 바위와 구덩이는 넘지 못해요.' : null)
}
/** 그 자리에 자리 잡을 수 없는 이유 */
function parkProblem(w: World, who: Who, at: Vec): string | null {
  const { map } = w, home = landingSpot(map.bases[who])
  for (let i = 0; i < w.players.length; i++) {
    if (i === who || w.players[i].out) continue
    const far = w.players[i].side === sideOf(w, who) ? ALLY_GAP : FOE_GAP, to = w.players[i].flight?.to
    if (gap(at, map.bases[i]) < far || (to && gap(at, to) < far)) return '다른 기지와 너무 가까워요.'
  }
  if (w.plants.some(p => gap(p.at, at) < PLANT_RADIUS + BASE_RADIUS)) return '발전소 바로 옆에는 내릴 수 없어요.'
  const open = map.blocked.slice()
  if (!w.players[who].flight) for (const [x, y] of tiles(home)) open[y * map.width + x] = false
  if (tiles(at).some(([x, y]) => open[y * map.width + x])) return '바위나 구덩이가 있어서 내릴 수 없어요.'
  const before = regions(map, open)
  for (const [x, y] of tiles(at)) open[y * map.width + x] = true
  return regions(map, open) > before ? '길을 막는 자리에는 내릴 수 없어요.' : null
}

/** 날 수 없거나 내릴 수 없는 자리면 아무것도 바꾸지 않는다. */
export function takeOff(w: World, who: Who, where: Vec): boolean {
  if (flyProblem(w, who) || landProblem(w, who, where)) return false
  const p = w.players[who], to = landingSpot(where), at = { ...w.map.bases[who] }
  if (p.kit.way === 'roll') {
    const route = rollRoute(w, who, to)!
    p.flight = { phase: 'roll', since: w.time, to, route }; mark(w.map, at, false)
  } else p.flight = { phase: 'rise', since: w.time, to, route: [] }
  w.events.push({ t: 'base', act: p.kit.way === 'roll' ? 'roll' : 'rise', who, side: sideOf(w, who), at })
  return true
}

/** 적 기지 쪽에 가장 가까우면서 앞마당이 트인 쪽 */
function outlook(w: World, who: Who, at: Vec): Vec {
  const foe = nearestFoeBase(w, sideOf(w, who), at), d = gap(foe, at) || 1, aim = { x: (foe.x - at.x) / d, y: (foe.y - at.y) / d }
  let best = aim, score = -Infinity
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, f = { x: Math.cos(a), y: Math.sin(a) }
    let open = 0
    for (const out of [3, 4, 5]) for (const side of [-2, 0, 2]) if (!isBlocked(w.map, at.x + f.x * out - f.y * side, at.y + f.y * out + f.x * side)) open++
    const s = open + (f.x * aim.x + f.y * aim.y) * 3
    if (s > score + 1e-9) { score = s; best = f }
  }
  return best
}

/** 막히지 않은 가장 가까운 칸의 가운데 */
export function freeSpot(map: GameMap, p: Vec): Vec {
  const c = clampToMap(map, p)
  if (!isBlocked(map, c.x, c.y)) return c
  let best = c, bd = Infinity
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) {
    const q = { x: x + 0.5, y: y + 0.5 }, d = gap(q, c)
    if (d < bd && !map.blocked[y * map.width + x]) { best = q; bd = d }
  }
  return best
}

/** 기지가 내려오는 자리의 지상 유닛을 옆으로 비켜 세우고, 막힌 길은 다시 찾게 한다. */
function clearGround(w: World, at: Vec, repath: boolean): void {
  for (const u of w.units) {
    if ((u.stats.air && !u.perched) || u.hop) continue
    if (Math.abs(u.pos.x - at.x) <= BASE_RADIUS && Math.abs(u.pos.y - at.y) <= BASE_RADIUS && isBlocked(w.map, u.pos.x, u.pos.y)) {
      u.pos = freeSpot(w.map, u.pos)
      if (u.path.length) goTo(w, u, u.path[u.path.length - 1])
    } else if (repath && u.path.length) goTo(w, u, u.path[u.path.length - 1])
  }
}

/** 굴러가는 기지가 밑에 깔릴 지상 유닛을 가까운 옆으로 밀어낸다. */
function plough(w: World, at: Vec): void {
  const inside = (p: Vec, r: number): boolean => Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y)) < BASE_RADIUS + r
  for (const u of w.units) {
    if ((u.stats.air && !u.perched) || u.hop || !inside(u.pos, 0.2)) continue
    let best: Vec | null = null, bd = Infinity
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12, k = (BASE_RADIUS + 0.3) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))), q = clampToMap(w.map, { x: at.x + Math.cos(a) * k, y: at.y + Math.sin(a) * k }), d = gap(q, u.pos)
      if (d < bd && !inside(q, 0.2) && !isBlocked(w.map, q.x, q.y)) { best = q; bd = d }
    }
    if (!best) continue
    u.pos = best
    if (u.path.length) goTo(w, u, u.path[u.path.length - 1])
  }
}
/** 굴러가는 기지를 한 틱 움직인다. 길이 막히면 돌아가고, 못 가면 갈 수 있는 가까운 곳에 선다. */
function roll(w: World, who: Who, f: Flight): void {
  const p = w.players[who], base = w.map.bases[who]
  let left = FLY_SPEED * p.kit.speed * TICK
  while (left > 0 && f.route.length) {
    const next = f.route[0], d = gap(base, next)
    if (d < 1e-6) { f.route.shift(); continue }
    if (Number.isInteger(base.x) && Number.isInteger(base.y) && !roomy(w, who, next, new Set())) {
      const route = rollRoute(w, who, f.to)
      if (route) { f.route = route; continue }
      const stop = rollable(w, who).slice(0, 200).find(n => !parkProblem(w, who, n.at))?.at ?? { x: base.x, y: base.y }
      f.to = stop; f.route = rollRoute(w, who, stop) ?? []
      continue
    }
    base.face = { x: (next.x - base.x) / d, y: (next.y - base.y) / d }
    const go = Math.min(d, left); left -= go
    if (go === d) { base.x = next.x; base.y = next.y; f.route.shift() } else { base.x += base.face.x * go; base.y += base.face.y * go }
  }
  plough(w, base)
  if (f.route.length) return
  mark(w.map, base, true); base.face = outlook(w, who, base); clearGround(w, base, true)
  p.flight = null; p.flyReady = w.time + p.kit.rest
  w.events.push({ t: 'base', act: 'park', who, side: p.side, at: { x: base.x, y: base.y } })
}
/** 뛰어내린 기지가 둘레의 지상 적을 내리찍는다. */
function slam(w: World, who: Who, hits: Hit[]): void {
  const p = w.players[who], { x, y } = w.map.bases[who]
  for (const u of w.units) {
    if (u.side === p.side || (u.stats.air && !u.perched) || u.hop || gap(u.pos, { x, y }) > SLAM_REACH) continue
    const amount = damage(p.kit.slam, 10, u.stats.armor)
    hits.push({ from: who, slot: null, weapon: 'stomp', air: false, target: u, direct: false, amount, origin: { x, y }, bounced: false })
  }
  w.events.push({ t: 'base', act: 'slam', who, side: p.side, at: { x, y } })
}

/** 옮겨 가는 기지를 한 틱 움직인다. */
export function flyBases(w: World, hits: Hit[]): void {
  w.players.forEach((p, who) => {
    const f = p.flight
    if (!f) return
    if (f.phase === 'roll') return roll(w, who, f)
    const base = w.map.bases[who], took = w.time - f.since + 1e-9, next = (phase: Flight['phase']) => { f.phase = phase; f.since = w.time }
    if (f.phase === 'rise') {
      if (took < p.kit.rise) return
      mark(w.map, base, false)
      const d = gap(base, f.to)
      base.face = { x: (f.to.x - base.x) / d, y: (f.to.y - base.y) / d }
      next('fly')
    } else if (f.phase === 'fly') {
      const d = gap(base, f.to), step = FLY_SPEED * p.kit.speed * TICK
      if (d > step) { base.x += ((f.to.x - base.x) / d) * step; base.y += ((f.to.y - base.y) / d) * step; return }
      base.x = f.to.x; base.y = f.to.y
      mark(w.map, base, true); base.face = outlook(w, who, base); clearGround(w, base, true)
      w.events.push({ t: 'base', act: 'down', who, side: p.side, at: { x: base.x, y: base.y } })
      next('land')
    } else {
      clearGround(w, base, false) // 뛰어넘던 메뚜기가 밑에 내릴 수 있다
      if (took < p.kit.land) return
      if (p.kit.slam) slam(w, who, hits)
      p.flight = null; p.flyReady = w.time + p.kit.rest
      w.events.push({ t: 'base', act: 'land', who, side: p.side, at: { x: base.x, y: base.y } })
    }
  })
}
