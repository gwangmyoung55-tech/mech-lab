import { expect, test } from 'vitest'
import { MAPS } from '../src/data/map.ts'
import { FIELDS } from '../src/data/modes.ts'
import { clearLine, findPath, isBlocked } from '../src/sim/path.ts'
import { dist } from './helpers.ts'

const { front, factory } = MAPS
const yard = (b: { x: number; y: number; face: { x: number; y: number } }) => ({ x: b.x + b.face.x * 5, y: b.y + b.face.y * 5 })

test('긴 전선은 반 바퀴 돌리면 겹치고 기지와 발전소도 서로 자리를 바꾼다', () => {
  const { width: W, height: H, blocked, bases, plants } = front
  expect([W, H]).toEqual([104, 56]); expect(bases).toHaveLength(6); expect(plants).toHaveLength(3)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) expect(blocked[y * W + x]).toBe(blocked[(H - 1 - y) * W + W - 1 - x])
  const turned = (list: { x: number; y: number }[]) => list.map(p => `${W - p.x},${H - p.y}`).sort(), here = (list: { x: number; y: number }[]) => list.map(p => `${p.x},${p.y}`).sort()
  expect(turned(bases.slice(0, 3))).toEqual(here(bases.slice(3))); expect(turned(plants)).toEqual(here(plants))
  expect(bases[0].x).toBeGreaterThan(Math.max(bases[1].x, bases[2].x)) // 나는 앞 기지
})
test('긴 전선의 세 길 사이에는 능선이 있고 옆으로 새는 틈이 둘씩 있다', () => {
  for (const y of [18, 37]) {
    let gaps = 0, open = false
    for (let x = 32; x < 72; x++) { const now = !isBlocked(front, x + 0.5, y + 0.5); if (now && !open) gaps++; open = now }
    expect(gaps).toBe(2)
  }
})
test('뒤섞인 공장은 좌우로 접으면 편이 바뀌고, 여섯 기지는 광장에서 같은 거리다', () => {
  const { width: W, height: H, blocked, bases, plants } = factory, sides = FIELDS.find(f => f.map === 'factory' && f.mode === 'team')!.sides
  expect([W, H]).toEqual([88, 72]); expect(bases).toHaveLength(6); expect(plants).toEqual([{ x: 44, y: 36 }])
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { expect(blocked[y * W + x]).toBe(blocked[y * W + W - 1 - x]); expect(blocked[y * W + x]).toBe(blocked[(H - 1 - y) * W + x]) }
  bases.forEach((b, i) => {
    expect(Math.abs(dist(b, plants[0]) - 36)).toBeLessThan(0.5)
    const near = bases.map((o, j) => ({ j, d: dist(o, b) })).filter(o => o.j !== i).sort((p, q) => p.d - q.d).slice(0, 2)
    for (const { j, d } of near) { expect(Math.abs(d - 36)).toBeLessThan(0.5); expect(sides[j]).not.toBe(sides[i]); expect(clearLine(factory, yard(b), yard(bases[j]))).toBe(false) }
    const m = bases.findIndex(o => o.x === W - b.x && o.y === b.y); expect(sides[m]).not.toBe(sides[i])
  })
})
test('지상 유닛은 모든 기지에서 모든 기지와 발전소에 갈 수 있고, 발전소 둘레는 비어 있다', () => {
  for (const map of [front, factory]) {
    const goals = [...map.bases.map(yard), ...map.plants]
    for (const b of map.bases) for (const g of goals) { const p = findPath(map, yard(b), g); expect(dist(p[p.length - 1], g)).toBeLessThan(1) }
    for (const p of map.plants) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (Math.hypot(x, y) <= 4) expect(isBlocked(map, p.x + x, p.y + y)).toBe(false)
  }
})
test('맵마다 할 수 있는 전투', () => {
  expect(FIELDS.map(f => `${f.mode}:${f.map}:${f.sides.length}:${f.unitCap}`)).toEqual(['team:pit:4:15', 'team:front:6:12', 'team:factory:6:12', 'ffa:pit:4:15', 'ffa:factory:6:12'])
  for (const f of FIELDS) expect(MAPS[f.map].bases).toHaveLength(f.sides.length)
  expect(MAPS.canyon.plants).toEqual([]); expect(MAPS.pit.plants).toEqual([])
})
