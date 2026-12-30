import type { GameMap } from '../data/map.ts'
import { goTo } from './movement.ts'
import { clampToMap, isBlocked } from './path.ts'
import { PLANT_RADIUS } from './power.ts'
import { BASE_RADIUS, nearestFoeBase, sideOf, TICK, type Vec, type Who, type World } from './world.ts'

/** 기지가 떠서 변신하는 시간, 내려앉는 시간(초). 이동 속도(칸/초)는 가장 느린 달팽이와 같다. */
export const RISE_TIME = 3, LAND_TIME = 2, FLY_SPEED = 1.5
/** 다른 기지에서 떨어져야 하는 거리. 적 기지는 기지 포탑끼리 닿지 않을 만큼 멀어야 한다. */
const FOE_GAP = 10, ALLY_GAP = 6, MIN_TRIP = 4

export type Flight = { phase: 'rise' | 'fly' | 'land'; /** 이 단계가 시작된 시각 */ since: number; to: Vec }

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

/** 지금 날아오를 수 없는 이유. 날 수 있으면 null */
export function flyProblem(w: World, who: Who): string | null {
  const p = w.players[who]
  if (p.out) return '기지가 부서졌어요.'
  if (!p.kit.fly) return '고정 닻을 단 기지는 움직일 수 없어요.'
  if (p.flight) return '기지가 이미 이동하고 있어요.'
  return w.time < p.flyReady ? `${Math.ceil(p.flyReady - w.time)}초 뒤에 다시 날 수 있어요.` : null
}

/** 그 자리에 내릴 수 없는 이유. 내릴 수 있으면 null */
export function landProblem(w: World, who: Who, where: Vec): string | null {
  const { map } = w, at = landingSpot(where), home = map.bases[who]
  if (at.x < BASE_RADIUS || at.y < BASE_RADIUS || at.x > map.width - BASE_RADIUS || at.y > map.height - BASE_RADIUS) return '맵 밖에는 내릴 수 없어요.'
  if (gap(at, home) < MIN_TRIP) return '지금 자리와 너무 가까워요.'
  for (let i = 0; i < w.players.length; i++) {
    if (i === who || w.players[i].out) continue
    const far = w.players[i].side === sideOf(w, who) ? ALLY_GAP : FOE_GAP, to = w.players[i].flight?.to
    if (gap(at, map.bases[i]) < far || (to && gap(at, to) < far)) return '다른 기지와 너무 가까워요.'
  }
  if (w.plants.some(p => gap(p.at, at) < PLANT_RADIUS + BASE_RADIUS)) return '발전소 바로 옆에는 내릴 수 없어요.'
  const open = map.blocked.slice()
  for (const [x, y] of tiles(home)) open[y * map.width + x] = false
  if (tiles(at).some(([x, y]) => open[y * map.width + x])) return '바위나 구덩이가 있어서 내릴 수 없어요.'
  const before = regions(map, open)
  for (const [x, y] of tiles(at)) open[y * map.width + x] = true
  return regions(map, open) > before ? '길을 막는 자리에는 내릴 수 없어요.' : null
}

/** 날 수 없거나 내릴 수 없는 자리면 아무것도 바꾸지 않는다. */
export function takeOff(w: World, who: Who, where: Vec): boolean {
  if (flyProblem(w, who) || landProblem(w, who, where)) return false
  w.players[who].flight = { phase: 'rise', since: w.time, to: landingSpot(where) }
  w.events.push({ t: 'base', act: 'rise', who, side: sideOf(w, who), at: { ...w.map.bases[who] } })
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

/** 날고 있는 기지를 한 틱 움직인다. */
export function flyBases(w: World): void {
  w.players.forEach((p, who) => {
    const f = p.flight
    if (!f) return
    const base = w.map.bases[who], took = w.time - f.since + 1e-9, next = (phase: Flight['phase']) => { f.phase = phase; f.since = w.time }
    if (f.phase === 'rise') {
      if (took < RISE_TIME) return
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
      if (took < LAND_TIME) return
      p.flight = null; p.flyReady = w.time + p.kit.rest
      w.events.push({ t: 'base', act: 'land', who, side: p.side, at: { x: base.x, y: base.y } })
    }
  })
}
