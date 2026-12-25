import type { GameMap } from '../data/map.ts'
import type { Vec } from './world.ts'

export function isBlocked(map: GameMap, x: number, y: number): boolean {
  const tx = Math.floor(x), ty = Math.floor(y)
  return tx < 0 || ty < 0 || tx >= map.width || ty >= map.height || map.blocked[ty * map.width + tx]
}
export const clampToMap = (map: GameMap, p: Vec): Vec => ({
  x: Math.min(map.width - 0.5, Math.max(0.5, p.x)), y: Math.min(map.height - 0.5, Math.max(0.5, p.y)),
})

/** 폭 0.6의 유닛이 두 점 사이를 곧게 지날 수 있는지 */
export function clearLine(map: GameMap, a: Vec, b: Vec): boolean {
  const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / 0.2)
  if (n === 0) return true
  const ox = (-(b.y - a.y) / d) * 0.3, oy = ((b.x - a.x) / d) * 0.3
  for (let i = 1; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n
    if (isBlocked(map, x, y) || isBlocked(map, x + ox, y + oy) || isBlocked(map, x - ox, y - oy)) return false
  }
  return true
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]

export function findPath(map: GameMap, from: Vec, rawTo: Vec): Vec[] {
  const W = map.width, to = clampToMap(map, rawTo)
  if (!isBlocked(map, to.x, to.y) && clearLine(map, from, to)) return [to]
  const start = Math.floor(from.y) * W + Math.floor(from.x)
  const goal = Math.floor(to.y) * W + Math.floor(to.x)
  const h = (n: number) => Math.hypot((n % W) + 0.5 - to.x, Math.floor(n / W) + 0.5 - to.y)
  const cost = new Float64Array(map.blocked.length).fill(Infinity)
  const parent = new Int32Array(map.blocked.length).fill(-1)
  const heap: [number, number][] = [] // [추정 비용, 타일]
  const push = (f: number, n: number) => {
    let i = heap.push([f, n]) - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (heap[p][0] <= heap[i][0]) break
      ;[heap[p], heap[i]] = [heap[i], heap[p]]; i = p
    }
  }
  const pop = (): [number, number] => {
    const top = heap[0], last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ;) {
        let c = i * 2 + 1
        if (c >= heap.length) break
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++
        if (heap[i][0] <= heap[c][0]) break
        ;[heap[c], heap[i]] = [heap[i], heap[c]]; i = c
      }
    }
    return top
  }
  cost[start] = 0
  push(h(start), start)
  let best = start
  while (heap.length) {
    const [f, n] = pop()
    if (f > cost[n] + h(n) + 1e-9) continue
    if (h(n) < h(best)) best = n
    if (n === goal) break
    const x = n % W, y = Math.floor(n / W)
    for (const [dx, dy] of DIRS) {
      if (isBlocked(map, x + dx, y + dy)) continue
      if (dx && dy && (isBlocked(map, x + dx, y) || isBlocked(map, x, y + dy))) continue
      const m = (y + dy) * W + x + dx, c = cost[n] + (dx && dy ? Math.SQRT2 : 1)
      if (c < cost[m] - 1e-9) { cost[m] = c; parent[m] = n; push(c + h(m), m) }
    }
  }
  const tiles: Vec[] = []
  for (let n = best; n !== -1; n = parent[n]) tiles.push({ x: (n % W) + 0.5, y: Math.floor(n / W) + 0.5 })
  tiles.reverse()
  if (best === goal) tiles[tiles.length - 1] = to
  // 곧게 갈 수 있는 구간은 중간 지점을 생략한다.
  const path: Vec[] = []
  let at = from, i = 0
  while (i < tiles.length) {
    let j = tiles.length - 1
    while (j > i && !clearLine(map, at, tiles[j])) j--
    path.push(tiles[j]); at = tiles[j]; i = j + 1
  }
  return path
}
