import { expect, test } from 'vitest'
import { MAP } from '../src/data/map.ts'
import { deck, put, run, SCOUT, world } from './helpers.ts'

test('와트는 1초에 10씩 찬다', () => {
  expect(run(world(), 20).players[0].watt).toBeCloseTo(410)
})
test('와트는 1000을 넘지 않는다', () => {
  const w = world(); w.players[0].watt = 999.9
  expect(run(w, 20).players[0].watt).toBe(1000)
})
test('생산하면 와트가 줄고 유닛이 생긴다', () => {
  const w = run(world(), 1, [{ t: 'produce', slot: 0 }])
  expect(w.units).toHaveLength(1)
  expect(w.units[0]).toMatchObject({ side: 0, slot: 0, hp: 200 })
  expect(w.players[0].watt).toBeCloseTo(400.5 - 210)
})
test('와트가 모자라면 생산하지 않는다', () => {
  const w = world(); w.players[0].watt = 100
  run(w, 1, [{ t: 'produce', slot: 0 }])
  expect(w.units).toHaveLength(0)
  expect(w.players[0].watt).toBeCloseTo(100.5)
})
test('빈 칸과 범위 밖 칸은 생산하지 않는다', () => {
  const w = run(world(), 1, [{ t: 'produce', slot: 3 }, { t: 'produce', slot: 99 }])
  expect(w.units).toHaveLength(0)
  expect(w.players[0].watt).toBeCloseTo(400.5)
})
test('한 진영은 20기까지만 가진다', () => {
  const w = world()
  for (let i = 0; i < 20; i++) put(w, 0, SCOUT, { x: 8 + (i % 5), y: 13 + Math.floor(i / 5) })
  run(w, 1, [{ t: 'produce', slot: 0 }], [{ t: 'produce', slot: 0 }])
  expect(w.units.filter(u => u.side === 0)).toHaveLength(20)
  expect(w.units.filter(u => u.side === 1)).toHaveLength(1)
})
test('상대 유닛에게는 명령할 수 없다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 40, y: 16 })
  run(w, 1, [{ t: 'order', units: [foe.id], order: { t: 'hold' } }])
  expect(foe.order.t).toBe('idle')
})
test('시드와 명령이 같으면 결과가 같다', () => {
  const play = () => {
    const w = world(deck(SCOUT), deck(SCOUT), 7)
    run(w, 1, [{ t: 'produce', slot: 0 }], [{ t: 'produce', slot: 0 }])
    run(w, 999, [{ t: 'order', units: [w.units[0].id], order: { t: 'attackMove', to: { x: 40, y: 16 } } }])
    return JSON.stringify([w.units, w.players, w.time])
  }
  expect(play()).toBe(play())
})
test('맵은 점대칭이라 양쪽 조건이 같다', () => {
  for (let y = 0; y < MAP.height; y++) for (let x = 0; x < MAP.width; x++)
    expect(MAP.blocked[y * MAP.width + x]).toBe(MAP.blocked[(MAP.height - 1 - y) * MAP.width + (MAP.width - 1 - x)])
})
