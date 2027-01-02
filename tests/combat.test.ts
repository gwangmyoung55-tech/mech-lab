import { expect, test } from 'vitest'
import { WEAPONS, TRAITS, BODIES, LEGS } from '../src/data/parts.ts'
import { lossHints } from '../src/sim/combat.ts'
import { baseId, step, type Command, type Order } from '../src/sim/world.ts'
import { isVisible, visibleEnemies } from '../src/sim/vision.ts'
import { deck, dist, put, run, SCOUT, world } from './helpers.ts'

const SNIPER = { leg: 'biped', body: 'watchtower', weapon: 'sniper' }
const MORTAR = { leg: 'biped', body: 'watchtower', weapon: 'mortar' }
const DRILL = { leg: 'biped', body: 'sentry', weapon: 'drill' }
const FLAK = { leg: 'hopper', body: 'herald', weapon: 'flak' }
const FLYER = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
const WALL = { leg: 'track', body: 'shield', weapon: 'rapid' }, WALL_HP = LEGS.track.hp + BODIES.shield.hp
const order = (id: number, o: Order): Command[] => [{ t: 'order', units: [id], order: o }]

test('저격포는 시야 밖의 적을 쏘지 못하고, 아군이 비추면 쏜다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 30, y: 13 })
  put(w, 0, SNIPER, { x: 18, y: 13 }); foe.cooldown = 99
  run(w, 20)
  expect(foe.hp).toBe(200)
  put(w, 0, SCOUT, { x: 20, y: 13 })
  run(w, 1)
  expect(foe.hp).toBeCloseTo(200 - WEAPONS.sniper.attack)
})
test('최소 사거리 안의 적은 쏘지 못한다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 20, y: 13 })
  put(w, 0, SNIPER, { x: 18, y: 13 })
  run(w, 5)
  expect(foe.hp).toBe(200)
})
test('연사 간격대로 쏜다', () => {
  const w = world(), foe = put(w, 1, WALL, { x: 20, y: 13 })
  put(w, 0, SCOUT, { x: 15, y: 13 })
  run(w, 41) // 0.05초, 1.05초, 2.05초
  expect(WALL_HP - foe.hp).toBeCloseTo(3 * (WEAPONS.twin.attack - (LEGS.track.armor + BODIES.shield.armor - 5)))
})
test('드릴주먹은 공중을 공격하지 못하고 공격 명령도 무시한다', () => {
  const w = world(), a = put(w, 0, DRILL, { x: 20, y: 13 }), foe = put(w, 1, FLYER, { x: 21, y: 13 })
  run(w, 10, order(a.id, { t: 'attack', target: foe.id }))
  expect(foe.hp).toBe(200)
  expect(a.order.t).toBe('idle')
})
test('대공미사일은 지상과 기지를 공격하지 못한다', () => {
  const w = world(), a = put(w, 0, FLAK, { x: 38, y: 13 }), foe = put(w, 1, WALL, { x: 35, y: 13 })
  run(w, 3, order(a.id, { t: 'attack', target: baseId(1) }))
  expect(foe.hp).toBe(WALL_HP)
  expect(w.players[1].baseHp).toBe(4500)
  expect(a.order.t).toBe('idle')
})
test('박격포는 뭉친 지상 적을 감쇠로 때리고 공중과 아군은 때리지 않는다', () => {
  const w = world()
  put(w, 0, MORTAR, { x: 12, y: 13 })
  const near = put(w, 1, SCOUT, { x: 20, y: 13 }), side = put(w, 1, SCOUT, { x: 21, y: 13 })
  const air = put(w, 1, FLYER, { x: 20, y: 13.5 }), ally = put(w, 0, SCOUT, { x: 20, y: 12 })
  for (const u of [near, side, air, ally]) u.cooldown = 99
  run(w, 9) // 쏘고 0.4초 뒤에 떨어진다
  expect(200 - near.hp).toBeCloseTo(WEAPONS.mortar.attack + TRAITS.fireDps * 0.05) // 떨어진 순간부터 불에 탄다
  expect(200 - side.hp).toBeCloseTo(WEAPONS.mortar.attack * 0.75 + TRAITS.fireDps * 0.05)
  expect(air.hp).toBe(200)
  expect(ally.hp).toBe(200)
})
test('공격 이동은 적을 만나면 멈춰 싸우고, 이동은 지나친다', () => {
  for (const t of ['attackMove', 'move'] as const) {
    const w = world(), a = put(w, 0, SCOUT, { x: 12, y: 13 }), foe = put(w, 1, WALL, { x: 20, y: 13 })
    foe.cooldown = 99
    run(w, 60, order(a.id, { t, to: { x: 30, y: 13 } }))
    if (t === 'attackMove') { expect(foe.hp).toBeLessThan(WALL_HP); expect(a.pos.x).toBeLessThan(14) }
    else { expect(foe.hp).toBe(WALL_HP); expect(a.pos.x).toBeGreaterThan(20.5) }
  }
})
test('공격 이동은 적을 없앤 뒤 목적지까지 간다', () => {
  const w = world(), a = put(w, 0, SCOUT, { x: 12, y: 13 }), foe = put(w, 1, SCOUT, { x: 20, y: 13 })
  foe.hp = 1; foe.cooldown = 99
  run(w, 160, order(a.id, { t: 'attackMove', to: { x: 28, y: 13 } }))
  expect(w.units).toHaveLength(1)
  expect(dist(a.pos, { x: 28, y: 13 })).toBeLessThan(0.3)
})
test('공격 명령은 사거리 밖의 적을 쫓아간다', () => {
  const w = world(), a = put(w, 0, DRILL, { x: 14, y: 13 }), foe = put(w, 1, WALL, { x: 21, y: 13 })
  run(w, 80, order(a.id, { t: 'attack', target: foe.id }))
  expect(foe.hp).toBeLessThan(WALL_HP)
})
test('보이지 않는 적은 공격 대상으로 지정할 수 없다', () => {
  const w = world(), a = put(w, 0, SCOUT, { x: 10, y: 13 }), foe = put(w, 1, SCOUT, { x: 40, y: 13 })
  run(w, 1, order(a.id, { t: 'attack', target: foe.id }))
  expect(a.order.t).toBe('idle')
})
test('시야는 유닛과 기지에서 나온다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 30, y: 13 })
  expect(isVisible(w, 0, { x: 15, y: 16 })).toBe(true)
  expect(visibleEnemies(w, 0)).toEqual([])
  put(w, 0, SCOUT, { x: 18, y: 13 })
  expect(visibleEnemies(w, 0)).toEqual([foe])
})
test('기지는 다가온 적을 공격한다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 9, y: 13 })
  run(w, 2)
  expect(foe.hp).toBeCloseTo(180)
})
test('기지를 부수면 이기고 그 뒤로는 멈춘다', () => {
  const w = world(); w.players[1].baseHp = 5
  const a = put(w, 0, SCOUT, { x: 38, y: 16 })
  run(w, 5, order(a.id, { t: 'attack', target: baseId(1) }))
  expect(w.winner).toBe(0)
  const t = w.time
  step(w, [[], []])
  expect(w.time).toBe(t)
})
test('실제 전투에서도 기지가 동시에 부서지면 비긴다', () => {
  const w = world(); w.players[0].baseHp = 5; w.players[1].baseHp = 1
  const a = put(w, 0, SCOUT, { x: 38, y: 16 }), b = put(w, 1, SCOUT, { x: 10, y: 16 })
  step(w, [order(a.id, { t: 'attack', target: baseId(1) }), order(b.id, { t: 'attack', target: baseId(0) })])
  expect(w.players[0].baseHp).toBeLessThan(0)
  expect(w.winner).toBe('draw')
})
test('피해 기록은 실제로 깎인 체력만 센다', () => {
  const w = world(), foe = put(w, 1, SCOUT, { x: 20, y: 13 })
  put(w, 0, SCOUT, { x: 15, y: 13 }, 2); foe.hp = 10; foe.cooldown = 99
  run(w, 1)
  expect(w.players[0].tally.dealtBySlot[2]).toBeCloseTo(10)
  expect(w.players[1].tally.takenFromWeapon.twin).toBeCloseTo(10)
})
test('대공 수단 없이 공중에 당하면 알려 준다', () => {
  const w = world(deck(DRILL, MORTAR)), foe = put(w, 1, FLYER, { x: 20, y: 13 })
  put(w, 0, MORTAR, { x: 16, y: 13 }); void foe
  run(w, 40)
  expect(lossHints(w, 0)).toContain('공중을 공격할 수 있는 무기가 없었어요.')
  const ok = world(deck(DRILL, SCOUT)); ok.players[0].tally = structuredClone(w.players[0].tally)
  expect(lossHints(ok, 0)).not.toContain('공중을 공격할 수 있는 무기가 없었어요.')
})
test('한 무기에 집중적으로 당하면 무기 이름을 알려 준다', () => {
  const w = world(); w.players[0].tally.takenFromWeapon = { sniper: 60, twin: 40 }
  expect(lossHints(w, 0).join()).toContain('저격포')
  w.players[0].tally.takenFromWeapon = { sniper: 40, twin: 35, rapid: 25 }
  expect(lossHints(w, 0)).toEqual([])
})
