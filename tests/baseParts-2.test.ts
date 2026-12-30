import { expect, test } from 'vitest'
import { DEFAULT_BASE, DRONE_HEAL, MINE, type BaseBuild } from '../src/data/baseParts.ts'
import { MAPS } from '../src/data/map.ts'
import type { Build } from '../src/sim/assembly.ts'
import { aloft, landProblem } from '../src/sim/flight.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, spawnUnit, step, TICK, type Command, type SimEvent, type Unit, type World } from '../src/sim/world.ts'

const GROUND: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const world = (b: Partial<BaseBuild> = {}, foe: Partial<BaseBuild> = {}): World => createWorld([[GROUND], [GROUND]], 3, undefined, undefined, [{ ...DEFAULT_BASE, ...b }, { ...DEFAULT_BASE, ...foe }])
const go = (w: World, s: number, first: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < Math.round(s / TICK); i++) { step(w, [i ? [] : first, []]); out.push(...w.events) } return out }
/** 움직이지도 쏘지도 않는 유닛 */
function doll(w: World, who: number, x: number, y: number, air = false): Unit {
  const u = spawnUnit(w, who, 0, GROUND, { x, y })!
  u.stats = { ...u.stats, hp: 1e6, speed: 0, air, attack: 0, armor: 0, hitsAir: false, hitsGround: false }; u.hp = 1e6
  return u
}
const solid = (w: World, at: { x: number; y: number }): boolean => [-1.5, -0.5, 0.5, 1.5].every(dx => [-1.5, -0.5, 0.5, 1.5].every(dy => isBlocked(w.map, at.x + dx, at.y + dy)))
const near = (w: World) => { const b = w.map.bases[0]; for (let r = 4; r < 9; r++) for (const s of [1, -1, 0]) { const to = { x: b.x + r, y: b.y + s * r }; if (!landProblem(w, 0, to)) return to } throw new Error('자리 없음') }

test('무한궤도는 굴러가면서도 쏘고 유닛을 만들고, 도착하면 그 자리를 막는다', () => {
  const w = world({ engine: 'tracks' }), from = { ...w.map.bases[0] }, to = near(w), foe = doll(w, 1, from.x + 6, from.y)
  const early = go(w, 2, [{ t: 'fly', to }])
  expect(w.players[0].flight?.phase).toBe('roll'); expect(aloft(w.players[0])).toBe(false); expect(solid(w, from)).toBe(false)
  expect(early.some(e => e.t === 'shot' && e.by === null)).toBe(true); expect(foe.hp).toBeLessThan(1e6)
  w.players[0].watt = 1000; step(w, [[{ t: 'produce', slot: 0 }], []]); expect(w.units.filter(u => u.owner === 0)).toHaveLength(1)
  const later = go(w, 15)
  expect(later.some(e => e.t === 'base' && e.act === 'park')).toBe(true)
  expect(w.map.bases[0]).toMatchObject(to); expect(solid(w, to)).toBe(true); expect(w.players[0].flight).toBeNull()
  expect(w.units.every(u => !isBlocked(w.map, u.pos.x, u.pos.y))).toBe(true)
  expect(landProblem(w, 0, from)).toBeNull(); expect(go(w, 1, [{ t: 'fly', to: from }]).some(e => e.t === 'base')).toBe(false) // 20초를 쉰다
})
test('무한궤도는 바위를 지나지 않고, 막힌 곳으로는 가지 못한다', () => {
  for (const [name, map] of Object.entries(MAPS)) {
    const w = createWorld([[GROUND], [GROUND]], 3, undefined, { map, sides: [0, 1] } as never, [{ ...DEFAULT_BASE, engine: 'tracks' }, DEFAULT_BASE]); w.players[0].kit.speed = 6
    const rocks = map.blocked.slice(), at = map.bases[0], home = new Set<number>()
    for (let y = at.y - 2; y < at.y + 2; y++) for (let x = at.x - 2; x < at.x + 2; x++) home.add(y * map.width + x)
    let trips = 0
    for (let i = 0; i < 40 && trips < 4; i++) {
      const to = { x: 3 + ((i * 17) % (map.width - 6)), y: 3 + ((i * 11) % (map.height - 6)) }
      w.players[0].flyReady = 0; w.players[0].baseHp = 1e6
      if (landProblem(w, 0, to)) continue
      trips++; step(w, [[{ t: 'fly', to }], []])
      for (let n = 0; n < 1500 && w.players[0].flight; n++) {
        const { x, y } = w.map.bases[0]
        for (const dx of [-1.9, 0, 1.9]) for (const dy of [-1.9, 0, 1.9]) { const c = Math.floor(y + dy) * map.width + Math.floor(x + dx); if (rocks[c] && !home.has(c)) throw new Error(`${name}: 바위 위 ${x},${y}`) }
        step(w, [[], []])
      }
      expect(w.map.bases[0]).toMatchObject(to)
    }
    expect(trips, name).toBeGreaterThan(0)
  }
  const w = world({ engine: 'tracks' }), b = w.map.bases[0], wall = b.x + 5
  for (let y = 0; y < w.map.height; y++) for (const x of [wall, wall + 1]) if (y !== 1) w.map.blocked[y * w.map.width + x] = true
  expect(landProblem(w, 0, { x: wall + 8, y: b.y })).toMatch(/굴러갈 길/)
})
test('굴러가는 길을 다른 기지가 막아서면 갈 수 있는 자리에 선다', () => {
  const w = world({ engine: 'tracks' }), b = w.map.bases[0], to = near(w)
  go(w, 1.5, [{ t: 'fly', to }])
  for (let y = 0; y < w.map.height; y++) for (let x = Math.ceil(b.x) + 3; x < w.map.width; x++) w.map.blocked[y * w.map.width + x] = true
  go(w, 20); expect(w.players[0].flight).toBeNull(); expect(solid(w, w.map.bases[0])).toBe(true)
})
test('구르는 기지는 지상 유닛을 옆으로 밀어낸다', () => {
  const w = world({ engine: 'tracks' }), b = { ...w.map.bases[0] }, to = near(w), u = doll(w, 1, (b.x + to.x) / 2 + 1, (b.y + to.y) / 2)
  go(w, 14, [{ t: 'fly', to }])
  expect(Math.max(Math.abs(u.pos.x - to.x), Math.abs(u.pos.y - to.y))).toBeGreaterThanOrEqual(2)
})
test('도약 장치는 9칸 안으로만 뛰고, 내리찍은 둘레의 지상 적만 다친다', () => {
  const w = world({ engine: 'leaper' }), b = w.map.bases[0], to = near(w)
  expect(landProblem(w, 0, { x: b.x + 15, y: b.y })).toMatch(/9칸까지만|내릴 수 없어요/)
  const foe = doll(w, 1, to.x, to.y + 3), high = doll(w, 1, to.x + 1, to.y - 3, true), ally = doll(w, 0, to.x, to.y - 3)
  w.players[0].kit.gun = { ...w.players[0].kit.gun, attack: 0 }
  const events = go(w, 5, [{ t: 'fly', to }])
  expect(events.filter(e => e.t === 'base').map(e => (e as { act: string }).act)).toEqual(['rise', 'down', 'slam', 'land'])
  expect(1e6 - foe.hp).toBeCloseTo(90); expect(high.hp).toBe(1e6); expect(ally.hp).toBe(1e6)
  expect(w.map.bases[0]).toMatchObject(to)
})
test('지뢰는 6개까지 깔리고, 지상 적이 밟으면 옆의 적까지 다친다', () => {
  const w = world({ gear: 'minelayer' }); go(w, 100)
  expect(w.mines).toHaveLength(6); expect(w.mines.every(m => !isBlocked(w.map, m.pos.x, m.pos.y))).toBe(true)
  w.players[0].kit.gun = { ...w.players[0].kit.gun, attack: 0 }
  const m = w.mines[0].pos, ally = doll(w, 0, m.x, m.y), high = doll(w, 1, m.x, m.y, true)
  go(w, 0.2); expect(w.mines).toHaveLength(6); expect(ally.hp + high.hp).toBe(2e6)
  const a = doll(w, 1, m.x + 0.3, m.y), c = doll(w, 1, m.x + 1.3, m.y)
  const ev = go(w, TICK); expect(ev.filter(e => e.t === 'mine' && e.act === 'boom')).toHaveLength(1)
  expect([1e6 - a.hp, 1e6 - c.hp]).toEqual([MINE.attack, MINE.attack])
})
test('지휘 안테나 가까이의 아군만 10% 세게 때린다', () => {
  const w = world({ gear: 'antenna' }), b = w.map.bases[0], u = doll(w, 0, b.x + 5, b.y), far = doll(w, 0, b.x + 14, b.y), foe = doll(w, 1, b.x + 4, b.y + 4)
  step(w, [[], []]); expect([u.cheered, far.cheered, foe.cheered]).toEqual([0.1, 0, 0])
  w.players[0].out = true; step(w, [[], []]); expect(u.cheered).toBe(0)
})
test('수리 드론 둘은 가까이의 가장 많이 다친 유닛 둘을 고친다', () => {
  const w = world({ gear: 'medics' }), b = w.map.bases[0]
  const us = [0.2, 0.5, 0.8].map((k, i) => { const u = doll(w, 0, b.x + 4, b.y - 2 + i * 2); u.stats.hp = 1000; u.hp = 1000 * k; return u }), far = doll(w, 0, b.x + 15, b.y); far.hp = 10
  go(w, 5)
  expect(us[0].hp).toBeCloseTo(200 + DRONE_HEAL * 5, 0); expect(us[1].hp).toBeCloseTo(500 + DRONE_HEAL * 5, 0); expect(us[2].hp).toBe(800); expect(far.hp).toBe(10)
  expect(w.players[0].mending).toHaveLength(2)
})
