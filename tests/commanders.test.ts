import { expect, test } from 'vitest'
import { DEFAULT_RULES } from '../src/data/modes.ts'
import { MAPS } from '../src/data/map.ts'
import { findPath, isBlocked } from '../src/sim/path.ts'
import { BASE_HP, baseId, createWorld, hasBase, step, WATT_MAX, WATT_START, type World } from '../src/sim/world.ts'
import { costProblem, useSkill } from '../src/sim/skills.ts'
import { isVisible, spotted } from '../src/sim/vision.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const D = () => deck(SCOUT), four = [D(), D(), D(), D()]
const pit = MAPS.pit
const team = (): World => createWorld(four, 1, { ...DEFAULT_RULES, unitCap: 15 }, { map: pit, sides: [0, 0, 1, 1] })
const ffa = (): World => createWorld(four, 1, { ...DEFAULT_RULES, unitCap: 15, ffa: true }, { map: pit, sides: [0, 1, 2, 3] })
const idle = (w: World, n = 1) => { for (let i = 0; i < n; i++) step(w, []) }
const TWIN = { leg: 'biped', body: 'porter', weapon: 'twin' }

test('큰 구멍은 90도 돌리면 겹치고, 모든 기지가 땅으로 이어진다', () => {
  const { width: n, height, blocked, bases } = pit
  expect(n).toBe(72); expect(height).toBe(72); expect(bases).toHaveLength(4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) expect(blocked[y * n + x]).toBe(blocked[x * n + (n - 1 - y)])
  expect(isBlocked(pit, 36, 36)).toBe(true)
  const near = bases.map(b => ({ x: b.x + b.face.x * 5, y: b.y + b.face.y * 5 }))
  for (const a of near) for (const b of near) { const p = findPath(pit, a, b); expect(dist(p[p.length - 1], b)).toBeLessThan(0.1) }
})
test('구멍은 땅 유닛만 막는다', () => {
  const w = team(), f = put(w, 0, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }, { x: 20, y: 36 }), g = put(w, 0, SCOUT, { x: 20, y: 34 })
  step(w, [[{ t: 'order', units: [f.id, g.id], order: { t: 'move', to: { x: 54, y: 36 } } }]])
  for (let i = 0; i < 400; i++) { idle(w); if (!g.hop) expect(isBlocked(pit, g.pos.x, g.pos.y)).toBe(false) }
  expect(dist(f.pos, { x: 54, y: 36 })).toBeLessThan(2)
})
test('와트와 유닛 수는 지휘관마다 따로다', () => {
  const w = team(); step(w, [[{ t: 'produce', slot: 0 }]])
  expect(w.units).toHaveLength(1); expect(w.units[0]).toMatchObject({ owner: 0, side: 0 })
  expect(w.players[0].watt).toBeLessThan(WATT_START); expect(w.players[1].watt).toBeGreaterThan(WATT_START)
  for (let i = 0; i < 15; i++) put(w, 1, SCOUT, { x: 60, y: 55 })
  w.players[0].watt = WATT_MAX; step(w, [[{ t: 'produce', slot: 0 }]]); expect(w.units.filter(u => u.owner === 0)).toHaveLength(2)
})
test('동료와는 시야를 나누고 싸우지 않으며, 동료 유닛은 조종할 수 없다', () => {
  const w = team(), a = put(w, 0, TWIN, { x: 30, y: 6 }), b = put(w, 1, TWIN, { x: 32, y: 6 }), e = put(w, 2, TWIN, { x: 34, y: 6 })
  expect(isVisible(w, 0, pit.bases[1])).toBe(true); expect(isVisible(w, 0, pit.bases[2])).toBe(false)
  const at = { ...b.pos }; step(w, [[{ t: 'order', units: [b.id], order: { t: 'move', to: { x: 30, y: 9 } } }]])
  expect(b.order.t).toBe('idle'); expect(b.pos).toEqual(at)
  expect(useSkill(w, 0, { t: 'skill', skill: 'refund', units: [b.id] })).toBe(false)
  idle(w, 20); expect(a.hp).toBeLessThan(a.stats.hp); expect(e.hp).toBeLessThan(e.stats.hp)
  expect(w.players[0].tally.dealtBySlot[0]).toBeGreaterThan(0); expect(w.players[1].tally.dealtBySlot[0]).toBeGreaterThan(0)
})
test('수리와 북은 동료 유닛에도 듣는다', () => {
  const w = team(), g = put(w, 1, { leg: 'crab', body: 'granary', weapon: 'mortar' }, { x: 16, y: 16 }), a = put(w, 0, TWIN, { x: 17, y: 16 })
  put(w, 1, { leg: 'biped', body: 'drummer', weapon: 'twin' }, { x: 17, y: 17 }); a.hp = 50
  idle(w, 40); expect(g.owner).toBe(1); expect(a.hp).toBeGreaterThan(50); expect(a.drummed).toBe(true)
})
test('팀은 기지가 모두 부서져야 지고, 부서진 지휘관은 생산과 스킬을 못 쓴다', () => {
  const w = team(), u = put(w, 2, TWIN, { x: 60, y: 14 }); w.players[2].baseHp = 0; idle(w)
  expect(w.winner).toBeNull(); expect(w.players[2].out).toBe(true); expect(hasBase(w, 2)).toBe(false); expect(w.units).toContain(u)
  expect(w.events.some(e => e.t === 'fall' && e.who === 2)).toBe(true)
  const watt = w.players[2].watt; step(w, [[], [], [{ t: 'produce', slot: 0 }]]); expect(w.units).toHaveLength(1); expect(w.players[2].watt).toBe(watt)
  expect(costProblem(w, 2, 'charge')).toMatch(/기지/)
  w.players[3].baseHp = 0; idle(w); expect(w.winner).toBe(0)
})
test('두 팀의 마지막 기지가 함께 부서지면 무승부', () => {
  const w = team(); for (const p of w.players) p.baseHp = 0; idle(w); expect(w.winner).toBe('draw')
})
test('부서진 기지를 치던 명령은 멈추고 날던 탄도 문제없다', () => {
  const w = team(), a = put(w, 0, { leg: 'crab', body: 'granary', weapon: 'siege' }, { x: 50, y: 8 }), b = pit.bases[2]
  put(w, 0, SCOUT, { x: 56, y: 8 })
  step(w, [[{ t: 'order', units: [a.id], order: { t: 'attack', target: baseId(2) } }]]); idle(w, 10); expect(w.shells.length).toBeGreaterThan(0)
  w.players[2].baseHp = 0; idle(w, 60)
  expect(a.order.t).toBe('idle'); expect(w.players[2].baseHp).toBe(0); expect(b).toBeDefined()
})
test('각개전투에서는 모두가 적이고 시야도 표식도 나누지 않는다', () => {
  const w = ffa(), h = put(w, 1, SCOUT, { x: 30, y: 6 }), t = put(w, 2, { leg: 'track', body: 'porter', weapon: 'twin' }, { x: 34, y: 6 })
  expect(isVisible(w, 0, pit.bases[1])).toBe(false); idle(w, 20)
  expect(t.hp).toBeLessThan(t.stats.hp); expect(t.markedUntil).toBeGreaterThan(w.time)
  expect(spotted(w, 1, t)).toBe(true); expect(spotted(w, 0, t)).toBe(false); expect(h.side).toBe(1)
})
test('각개전투에서 기지가 부서지면 유닛도 사라지고 순위와 사냥 보상이 정해진다', () => {
  const w = ffa(); put(w, 3, TWIN, { x: 20, y: 60 }); const j = put(w, 1, { leg: 'biped', body: 'junker', weapon: 'mortar' }, { x: 22, y: 60 })
  w.players[1].watt = w.players[2].watt = 100; w.players[3].baseHp = 0; w.players[3].hitBy[1] = 900; w.players[3].hitBy[2] = 300; idle(w)
  expect(w.units).toEqual([j]); expect(w.players[3]).toMatchObject({ out: true, place: 4 }); expect(w.winner).toBeNull()
  expect(w.players[1].watt).toBeCloseTo(501, 0); expect(w.players[2].watt).toBeCloseTo(101, 0)
  w.players[2].baseHp = 0; w.players[0].baseHp = 0; idle(w)
  expect(w.winner).toBe(1); expect(w.players.map(p => p.place)).toEqual([2, 1, 2, 4])
})
test('각개전투의 마지막 기지들이 함께 부서지면 공동 1등', () => {
  const w = ffa(); for (const p of w.players) p.baseHp = 0; idle(w); expect(w.winner).toBe('draw'); expect(w.players.map(p => p.place)).toEqual([1, 1, 1, 1])
})
test('각개전투는 12분부터 모든 기지가 녹아 끝난다', () => {
  const w = ffa(); w.time = 719; idle(w, 10); expect(w.players[0].baseHp).toBe(BASE_HP)
  w.players[0].baseHp = BASE_HP * 0.5; idle(w, 60); expect(w.players[1].baseHp).toBeLessThan(BASE_HP); idle(w, 20 * 120)
  expect(w.winner).toBe('draw'); expect(w.players[0].place).toBe(4); expect(w.time).toBeLessThan(15 * 60)
})
