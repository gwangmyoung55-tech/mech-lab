import { expect, test } from 'vitest'
import { DEFAULT_RULES } from '../src/data/modes.ts'
import { ENEMIES } from '../src/data/enemies.ts'
import { MAPS } from '../src/data/map.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { createController } from '../src/sim/ai.ts'
import { HOLD_TIME, holds, PLANT_RADIUS, wattBoost } from '../src/sim/power.ts'
import { veiled } from '../src/sim/vision.ts'
import { createWorld, step, wattRate, type Command, type World } from '../src/sim/world.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const six = Array.from({ length: 6 }, () => deck()), AT = MAPS.factory.plants[0]
const team = (): World => createWorld(six, 1, { ...DEFAULT_RULES, unitCap: 12 }, { map: MAPS.factory, sides: [0, 0, 0, 1, 1, 1] })
const ffa = (): World => createWorld(six, 1, { ...DEFAULT_RULES, unitCap: 12, ffa: true }, { map: MAPS.factory, sides: [0, 1, 2, 3, 4, 5] })
const secs = (w: World, s: number, f: (w: World) => Command[][] = () => []) => { const all = []; for (let i = 0; i < s * 20; i++) { step(w, f(w)); all.push(...w.events) } return all }
const TWIN = { leg: 'biped', body: 'porter', weapon: 'twin' }, FLY = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }, off = (x: number, y = 0) => ({ x: AT.x + x, y: AT.y + y })

test('지상 유닛이 5초 있으면 그 팀 것이 되고, 떠나도 남는다', () => {
  const w = team(), u = put(w, 1, TWIN, off(2)); expect(HOLD_TIME).toBe(5)
  secs(w, 4.8); expect(w.plants[0].side).toBeNull()
  const events = secs(w, 0.4); expect(w.plants[0].side).toBe(0)
  expect(events.filter(e => e.t === 'plant')).toEqual([{ t: 'plant', plant: 0, side: 0, was: null, at: AT }])
  u.pos = off(20); secs(w, 10); expect(w.plants[0].side).toBe(0)
})
test('차지하던 유닛이 떠나면 처음부터 다시 센다', () => {
  const w = team(), u = put(w, 0, TWIN, off(0)); secs(w, 4); u.pos = off(PLANT_RADIUS + 1); secs(w, 0.2); u.pos = off(0); secs(w, 2); expect(w.plants[0].side).toBeNull()
})
test('두 팀이 함께 있으면 멈췄다가, 한 팀만 남으면 이어진다', () => {
  const w = team(); put(w, 0, TWIN, off(-3)); secs(w, 3); const e = put(w, 3, TWIN, off(3)); for (const u of w.units) u.hp = 1e6
  secs(w, 5); expect(w.plants[0].side).toBeNull(); e.pos = off(20); secs(w, 2.2); expect(w.plants[0].side).toBe(0)
})
test('공중 유닛, 드론, 꼬리는 세지 않고 내려앉은 매미는 센다', () => {
  const w = team(); put(w, 0, FLY, off(0)); const drone = put(w, 0, TWIN, off(1)); drone.hive = 99; secs(w, 0.05); expect(holds(drone)).toBe(false); drone.pos = off(20); secs(w, 7); expect(w.plants[0].side).toBeNull()
  const t = team(), tail = put(t, 0, TWIN, off(0)); tail.tail = 99; secs(t, 7); expect(t.plants[0].side).toBeNull()
  const c = team(), u = put(c, 0, { leg: 'cicada', body: 'herald', weapon: 'twin' }, off(0)); secs(c, 12); expect(u.perched).toBe(true); expect(c.plants[0].side).toBe(0)
})
test('하나마다 팀 모두의 와트가 15% 빨리 차고, 충전이 멈춘 동안에는 듣지 않는다', () => {
  const w = createWorld(six, 1, { ...DEFAULT_RULES, unitCap: 12 }, { map: MAPS.front, sides: [0, 0, 0, 1, 1, 1] }), base = wattRate(w, 0)
  w.plants[0].side = 0; w.plants[1].side = 0
  for (const who of [0, 1, 2]) expect(wattRate(w, who)).toBeCloseTo(base * 1.3)
  expect(wattRate(w, 3)).toBeCloseTo(base); expect(wattBoost(w, 0)).toBeCloseTo(0.3)
  w.players[0].watt = 0; w.players[0].wattPausedUntil = 99; secs(w, 2); expect(w.players[0].watt).toBe(0)
})
test('숨은 도깨비는 차지하는 동안 드러난다', () => {
  const w = team(), g = put(w, 0, { leg: 'biped', body: 'goblin', weapon: 'twin' }, off(20)); secs(w, 6); expect(veiled(w, g)).toBe(true)
  g.pos = off(0); secs(w, 0.2); expect(veiled(w, g)).toBe(false); secs(w, 5.2); expect(w.plants[0].side).toBe(0)
  secs(w, 6); expect(veiled(w, g)).toBe(true) // 우리 것이 된 뒤에는 다시 숨는다
})
test('각개전투에서 탈락하면 발전소는 주인 없는 상태로 돌아간다', () => {
  const w = ffa(); w.plants[0].side = 2; w.players[2].baseHp = 0; const events = secs(w, 0.1); expect(w.plants[0].side).toBeNull()
  expect(events).toContainEqual({ t: 'plant', plant: 0, side: null, was: 2, at: AT })
})
test('컴퓨터 지휘관은 부대를 발전소에 들러 차지한 뒤 적 기지로 간다', () => {
  const w = team(), ai = createController({ cycle: [0], wave: 4 }, 1), us = [0, 1, 2, 3, 4].map(i => put(w, 1, TWIN, { x: 28 + i, y: 60 }))
  let taken = 0; for (let i = 0; i < 20 * 60 && !taken; i++) { step(w, [[], ai(w)]); if (w.plants[0].side === 0) taken = w.time }
  expect(taken).toBeGreaterThan(0); secs(w, 3, w => [[], ai(w)])
  const foes = w.map.bases.slice(3); expect(us.every(u => u.order.t === 'attackMove' && foes.some(b => dist(b, (u.order as { to: { x: number; y: number } }).to) < 4))).toBe(true)
})
test('공중 유닛만 있는 부대는 발전소에 들르지 않는다', () => {
  const w = team(), ai = createController({ cycle: [0], wave: 4 }, 1), us = [0, 1, 2, 3, 4].map(i => put(w, 1, FLY, { x: 28 + i, y: 60 }))
  secs(w, 1, w => [[], ai(w)]); expect(us.every(u => u.order.t === 'attackMove' && dist(u.order.to, AT) > 20)).toBe(true)
})
test('발전소가 없는 맵에서는 아무 일도 없다', () => { const w = createWorld([deck(SCOUT), deck(SCOUT)], 1); secs(w, 1); expect(w.plants).toEqual([]) })
test('발전소가 있는 팀전에서는 말벌도 차지할 지상 유닛을 만들고, 다른 전투의 덱은 그대로다', () => {
  const m = (map: 'front' | 'factory' | 'pit', level: 'normal' | 'hard', mode: 'team' | 'ffa' = 'team') => createMatch({ mode, level, rule: 'rich', map }, deck(SCOUT), 1, ['air', 'air', 'air', 'air', 'air'])
  const ground = (d: (Build | null)[]) => d.filter(b => { const r = b && assemble(b); return r?.ok && !r.stats.air }).length
  for (const map of ['front', 'factory'] as const) for (const level of ['normal', 'hard'] as const) {
    const { w, others } = m(map, level); expect(w.players.slice(1).map(p => ground(p.deck))).toEqual(Array(5).fill(level === 'hard' ? 3 : 1)) // 어려움부터는 너구리와 깡통도 땅으로 온다
    let made = 0; for (let i = 0; i < 20 * 150; i++) { step(w, [[], ...others(w)]); made = Math.max(made, w.units.filter(u => u.owner > 0 && !u.stats.air).length) }
    expect(made).toBeGreaterThan(0)
  }
  expect(m('pit', 'normal').w.players[1].deck).toBe(ENEMIES.air.deck); expect(m('factory', 'normal', 'ffa').w.players[1].deck).toBe(ENEMIES.air.deck)
}, 20000) // 팀전 네 판을 돌려서 느린 컴퓨터에서는 5초를 넘긴다
