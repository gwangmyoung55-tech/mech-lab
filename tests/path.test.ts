import { expect, test } from 'vitest'
import { MAP } from '../src/data/map.ts'
import { findPath } from '../src/sim/path.ts'
import type { Command } from '../src/sim/world.ts'
import { dist, put, run, SCOUT, world } from './helpers.ts'

const blockedAt = (x: number, y: number) => MAP.blocked[Math.floor(y) * MAP.width + Math.floor(x)]
const FLYER = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
const move = (ids: number[], x: number, y: number): Command[] => [{ t: 'order', units: ids, order: { t: 'move', to: { x, y } } }]

test('벽을 돌아가며 막힌 타일을 밟지 않는다', () => {
  const w = world(), u = put(w, 0, { leg: 'biped', body: 'porter', weapon: 'twin' }, { x: 24, y: 5 })
  run(w, 1, move([u.id], 24, 12.5))
  for (let i = 0; i < 400; i++) { run(w, 1); expect(blockedAt(u.pos.x, u.pos.y)).toBe(false) }
  expect(dist(u.pos, { x: 24, y: 12.5 })).toBeLessThan(0.3)
  expect(u.order.t).toBe('idle')
})
test('장애물 안을 찍으면 가장 가까운 갈 수 있는 곳에서 끝난다', () => {
  const p = findPath(MAP, { x: 24, y: 5 }, { x: 24, y: 8.6 }), end = p[p.length - 1]
  expect(blockedAt(end.x, end.y)).toBe(false)
  expect(dist(end, { x: 24, y: 8.6 })).toBeLessThan(1.6)
})
test('사방이 막힌 곳으로는 가장 가까운 바깥까지 간다', () => {
  const blocked = new Array(100).fill(false)
  for (const [x, y] of [[6,4],[7,4],[8,4],[6,5],[8,5],[6,6],[7,6],[8,6]]) blocked[y * 10 + x] = true
  const p = findPath({ ...MAP, width: 10, height: 10, blocked, bases: MAP.bases }, { x: 1.5, y: 5.5 }, { x: 7.5, y: 5.5 })
  expect(dist(p[p.length - 1], { x: 7.5, y: 5.5 })).toBeLessThan(2.3)
})
test('맵 밖을 찍어도 맵 안에 머문다', () => {
  const w = world(), g = put(w, 0, SCOUT, { x: 8, y: 2 }), a = put(w, 0, FLYER, { x: 8, y: 3 })
  run(w, 200, move([g.id, a.id], -20, -20))
  for (const u of [g, a]) { expect(u.pos.x).toBeGreaterThanOrEqual(0); expect(u.pos.y).toBeGreaterThanOrEqual(0) }
})
test('공중 유닛은 벽 위를 곧게 지난다', () => {
  const w = world(), u = put(w, 0, FLYER, { x: 24, y: 5 })
  run(w, 40, move([u.id], 24, 13))
  expect(u.pos.x).toBeCloseTo(24)
  expect(u.pos.y).toBeCloseTo(13)
})
test('속도 100은 1초에 4타일이다', () => {
  const w = world(), u = put(w, 0, SCOUT, { x: 8, y: 12.5 })
  run(w, 20, move([u.id], 20, 12.5))
  expect(u.pos.x).toBeCloseTo(12, 1)
})
test('여러 기가 한 점으로 가도 겹치지 않는다', () => {
  const w = world(), us = Array.from({ length: 10 }, (_, i) => put(w, 0, SCOUT, { x: 8 + (i % 5), y: 12 + Math.floor(i / 5) }))
  run(w, 200, move(us.map(u => u.id), 18, 16))
  for (const a of us) for (const b of us) if (a !== b) expect(dist(a.pos, b.pos)).toBeGreaterThanOrEqual(0.6)
  for (const u of us) expect(dist(u.pos, { x: 18, y: 16 })).toBeLessThan(3)
})
test('묶인 유닛은 움직이지 않고, 풀리면 다시 간다', () => {
  const w = world(), u = put(w, 0, SCOUT, { x: 8, y: 12.5 })
  u.rootedUntil = 1
  run(w, 19, move([u.id], 14, 12.5))
  expect(u.pos.x).toBe(8)
  run(w, 40)
  expect(u.pos.x).toBeGreaterThan(12)
})
