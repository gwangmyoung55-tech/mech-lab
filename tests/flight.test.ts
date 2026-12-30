import { expect, test } from 'vitest'
import { MAP } from '../src/data/map.ts'
import { LEVELS } from '../src/data/modes.ts'
import { ENEMIES } from '../src/data/enemies.ts'
import { createController } from '../src/sim/ai.ts'
import { FLY_REST, FLY_SPEED, LAND_TIME, landProblem, RISE_TIME } from '../src/sim/flight.ts'
import { findPath, isBlocked } from '../src/sim/path.ts'
import { baseId, BASE_HP, createWorld, step, TICK, type Command, type World } from '../src/sim/world.ts'
import { deck, dist, put, run, world } from './helpers.ts'

const fly = (x: number, y: number): Command[] => [{ t: 'fly', to: { x, y } }]
const secs = (s: number): number => Math.round(s / TICK)
/** 다 내릴 때까지 돌린다 */
const settle = (w: World): number => { const t = w.time; for (let i = 0; i < 3000 && w.players[0].flight; i++) step(w, [[], []]); return w.time - t }
const flying = (w: World): World => { run(w, secs(RISE_TIME) + 3, fly(12, 18)); expect(w.players[0].flight!.phase).toBe('fly'); return w }

test('기지는 떠올라 느리게 날아가 새 자리에 내리고, 45초를 쉬어야 다시 난다', () => {
  const w = world()
  run(w, 1, fly(12, 18))
  expect(w.events.some(e => e.t === 'base' && e.act === 'rise')).toBe(true)
  run(w, secs(RISE_TIME) - 2)
  expect(w.map.bases[0]).toMatchObject({ x: 4, y: 16 })
  const took = settle(w)
  expect(w.map.bases[0]).toMatchObject({ x: 12, y: 18 })
  expect(took).toBeCloseTo(Math.hypot(8, 2) / FLY_SPEED + LAND_TIME, 0)
  run(w, 1, fly(4, 16))
  expect(w.players[0].flight).toBeNull()
  run(w, secs(FLY_REST))
  run(w, 1, fly(4, 16))
  expect(w.players[0].flight).not.toBeNull()
})

test('지나간 자리는 길이 되고 새 자리는 막힌다. 다른 판의 맵은 그대로다', () => {
  const w = world(), before = MAP.blocked.slice()
  run(w, 1, fly(12, 18)); settle(w)
  expect(isBlocked(w.map, 4, 16)).toBe(false)
  for (const [x, y] of [[10.5, 16.5], [13.5, 19.5]]) expect(isBlocked(w.map, x, y)).toBe(true)
  expect(isBlocked(w.map, 14.5, 18)).toBe(false)
  expect(MAP.blocked).toEqual(before)
  expect(MAP.bases[0]).toMatchObject({ x: 4, y: 16 })
})

test('나는 동안은 만들지도 쏘지도 못하고, 내린 뒤에는 새 앞마당에 나온다', () => {
  const w = flying(world()), watt = w.players[0].watt
  const foe = put(w, 1, { leg: 'hopper', body: 'herald', weapon: 'twin' }, { x: w.map.bases[0].x + 3, y: w.map.bases[0].y })
  step(w, [[{ t: 'produce', slot: 0 }], []])
  expect(w.units.filter(u => u.owner === 0)).toHaveLength(0)
  expect(w.players[0].watt).toBeGreaterThan(watt)
  run(w, 20)
  expect(foe.hp).toBe(foe.stats.hp)
  w.units = []
  settle(w)
  step(w, [[{ t: 'produce', slot: 0 }], []])
  const u = w.units.find(x => x.owner === 0)!
  expect(dist(u.pos, w.map.bases[0])).toBeLessThan(8)
  expect(isBlocked(w.map, u.pos.x, u.pos.y)).toBe(false)
})

test('나는 기지는 지상 무기에도 대공 무기에도 맞는다. 서 있을 때는 대공 무기에 맞지 않는다', () => {
  for (const weapon of ['twin', 'flak']) for (const up of [false, true]) {
    const w = up ? flying(world()) : world(), b = w.map.bases[0]
    const u = put(w, 1, { leg: 'biped', body: 'herald', weapon }, { x: b.x + 4, y: b.y })
    if (weapon === 'flak') { expect(u.stats.hitsGround).toBe(false); expect(u.stats.hitsAir).toBe(true) }
    run(w, 80, [], [{ t: 'order', units: [u.id], order: { t: 'attack', target: baseId(0) } }])
    expect(w.players[0].baseHp < BASE_HP, `${weapon} ${up}`).toBe(weapon === 'twin' || up)
  }
})

test('바위, 맵 밖, 다른 기지 근처, 바로 옆, 길을 막는 자리에는 내릴 수 없다', () => {
  const w = world()
  expect(landProblem(w, 0, { x: 20, y: 9 })).toMatch('바위')
  expect(landProblem(w, 0, { x: 1, y: 5 })).toMatch('맵 밖')
  expect(landProblem(w, 0, { x: 38, y: 16 })).toMatch('다른 기지')
  expect(landProblem(w, 0, { x: 6, y: 17 })).toMatch('가까워요')
  expect(landProblem(w, 0, { x: 12, y: 18 })).toBeNull()
  // 벽 하나를 세워 폭 네 칸짜리 외길로 만들면 그 길에는 못 내린다
  for (let y = 0; y < w.map.height; y++) if (y < 14 || y > 17) w.map.blocked[y * w.map.width + 13] = true
  expect(landProblem(w, 0, { x: 13, y: 16 })).toMatch('길을 막는')
  run(w, 1, fly(13, 16))
  expect(w.players[0].flight).toBeNull()
})

test('내리는 자리에 있던 유닛은 비켜서고, 그 길을 지나던 유닛은 돌아간다', () => {
  const w = world()
  run(w, 1, fly(12, 18))
  const under = put(w, 0, { leg: 'biped', body: 'herald', weapon: 'twin' }, { x: 12, y: 18 })
  settle(w)
  expect(isBlocked(w.map, under.pos.x, under.pos.y)).toBe(false)
  expect(findPath(w.map, { x: 7, y: 18 }, { x: 18, y: 18 }).length).toBeGreaterThan(1)
  run(w, secs(16), [{ t: 'order', units: [under.id], order: { t: 'move', to: { x: 18, y: 18 } } }])
  expect(dist(under.pos, { x: 18, y: 18 })).toBeLessThan(2)
})

test('날다가 부서지면 그대로 진다', () => {
  const w = flying(world()), u = put(w, 1, { leg: 'biped', body: 'herald', weapon: 'twin' }, { x: w.map.bases[0].x + 4, y: w.map.bases[0].y })
  w.players[0].baseHp = 1
  run(w, 60, [], [{ t: 'order', units: [u.id], order: { t: 'attack', target: baseId(0) } }])
  expect(w.winner).toBe(1)
  expect(w.players[0].flight).toBeNull()
})

test('적 AI는 기지가 반 넘게 부서진 뒤 공격이 멎으면 옮긴다. 둘러싸여 있거나 쉬움이면 옮기지 않는다', () => {
  for (const level of ['easy', 'normal'] as const) {
    const w = world(), think = createController(Object.values(ENEMIES)[0], 1, LEVELS[level]), at = w.map.bases[1], flies = () => { w.time += 1; return think(w).find(c => c.t === 'fly') }
    expect(flies()).toBeUndefined()
    w.players[1].baseHp = BASE_HP * 0.4; w.players[1].struckAt[0] = w.time
    const foe = put(w, 0, { leg: 'biped', body: 'herald', weapon: 'twin' }, { x: at.x - 5, y: at.y })
    expect(flies()).toBeUndefined()
    w.units = w.units.filter(u => u !== foe)
    const go = flies()
    expect(!!go, level).toBe(level === 'normal')
    if (go?.t === 'fly') expect(landProblem(w, 1, go.to)).toBeNull()
  }
})

test('맵 끝에 내린 기지에서도 유닛은 모두 맵 안의 빈 땅에 나온다', () => {
  for (let seed = 1; seed < 40; seed++) {
    const w = createWorld([deck({ leg: 'biped', body: 'sentry', weapon: 'rapid' }), []], seed), b = w.map.bases[0]
    b.x = 12; b.y = w.map.height - 2; b.face = { x: 0.7, y: 0.7 }; w.players[0].watt = 1000
    for (let i = 0; i < 4; i++) step(w, [[{ t: 'produce', slot: 0 }], []])
    expect(w.units.length).toBeGreaterThan(1)
    for (const u of w.units) expect(isBlocked(w.map, u.pos.x, u.pos.y), `${u.pos.x},${u.pos.y}`).toBe(false)
  }
})
