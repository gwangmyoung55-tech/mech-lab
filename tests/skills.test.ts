import { expect, test } from 'vitest'
import { useSkill } from '../src/sim/skills.ts'
import { dist, put, run, SCOUT, world } from './helpers.ts'

test('즉시 충전은 와트를 채우고 채운 양만큼 오래 쉰다', () => {
  const w = world(), p = w.players[0]
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(true)
  expect(p).toMatchObject({ watt: 1000, sp: 20 })
  expect(p.wattPausedUntil).toBeCloseTo(78)
  p.watt = 100
  run(w, 100)
  expect(p.watt).toBe(100)
})
test('SP 한도를 넘는 스킬은 거부되고 아무것도 바뀌지 않는다', () => {
  const w = world(); w.players[0].sp = 190
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(false)
  expect(w.players[0]).toMatchObject({ watt: 400, sp: 190, wattPausedUntil: 0 })
})
test('SP 한도에 딱 맞으면 쓸 수 있다', () => {
  const w = world(); w.players[0].sp = 180
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(true)
})
test('환급은 와트의 60%를 돌려주고 1000을 넘지 않는다', () => {
  const w = world(), a = put(w, 0, SCOUT, { x: 9, y: 13 }), foe = put(w, 1, SCOUT, { x: 12, y: 13 })
  expect(useSkill(w, 0, { t: 'skill', skill: 'refund', units: [a.id, foe.id] })).toBe(true)
  expect(w.units).toEqual([foe])
  expect(w.players[0].watt).toBeCloseTo(400 + 126)
  const b = put(w, 0, SCOUT, { x: 9, y: 13 }); w.players[0].watt = 950
  useSkill(w, 0, { t: 'skill', skill: 'refund', units: [b.id] })
  expect(w.players[0].watt).toBe(1000)
})
test('환급할 유닛이 없으면 거부한다', () => {
  const w = world()
  expect(useSkill(w, 0, { t: 'skill', skill: 'refund', units: [] })).toBe(false)
  expect(w.players[0].sp).toBe(0)
})
test('소환은 범위 안의 내 유닛만 기지 앞으로 옮긴다', () => {
  const w = world(), a = put(w, 0, SCOUT, { x: 30, y: 13 }), far = put(w, 0, SCOUT, { x: 36, y: 13 }), foe = put(w, 1, SCOUT, { x: 31, y: 13 })
  expect(useSkill(w, 0, { t: 'skill', skill: 'recall', at: { x: 30, y: 13 } })).toBe(true)
  expect(dist(a.pos, w.map.bases[0])).toBeLessThan(8)
  expect(far.pos.x).toBe(36)
  expect(foe.pos.x).toBe(31)
  expect(w.players[0]).toMatchObject({ watt: 300, sp: 15 })
})
test('봉쇄는 적만 5초 동안 묶는다', () => {
  const w = world(), a = put(w, 0, SCOUT, { x: 20, y: 13 }), foe = put(w, 1, SCOUT, { x: 21, y: 13 })
  expect(useSkill(w, 0, { t: 'skill', skill: 'root', at: { x: 20, y: 13 } })).toBe(true)
  expect(foe.rootedUntil).toBeCloseTo(5)
  expect(a.rootedUntil).toBe(0)
  expect(w.players[0]).toMatchObject({ watt: 200, sp: 15 })
})
test('보이는 적이 없는 곳에는 봉쇄를 쓸 수 없다', () => {
  const w = world(); put(w, 1, SCOUT, { x: 40, y: 13 })
  expect(useSkill(w, 0, { t: 'skill', skill: 'root', at: { x: 40, y: 13 } })).toBe(false)
  expect(w.players[0].watt).toBe(400)
})
test('와트가 모자라면 거부한다', () => {
  const w = world(); put(w, 0, SCOUT, { x: 30, y: 13 }); w.players[0].watt = 99
  expect(useSkill(w, 0, { t: 'skill', skill: 'recall', at: { x: 30, y: 13 } })).toBe(false)
})
test('명령으로도 스킬이 나간다', () => {
  const w = run(world(), 1, [{ t: 'skill', skill: 'charge' }])
  expect(w.players[0].sp).toBe(20)
})
