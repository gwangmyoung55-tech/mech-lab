import { expect, test } from 'vitest'
import { BODIES, TRAITS, WEAPONS } from '../src/data/parts.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { reach } from '../src/sim/legs.ts'
import { createWorld, step, type Command, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { bodyNote } from '../src/ui/compare.ts'
import { deck, dist, put } from './helpers.ts'

const AIMER: Build = { leg: 'hopper', body: 'marksman', weapon: 'harpoon' }, LIGHT: Build = { leg: 'biped', body: 'herald', weapon: 'twin' }, HEAVY: Build = { leg: 'track', body: 'shield', weapon: 'drill' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, cmds: Command[] = []) => { const out = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : cmds, []]); out.push(...w.events) } return out }
const foe = (w: World, at: Vec, b = LIGHT): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; u.dashReady = Infinity; return u }
const Y = 12.5, order = (u: Unit, t: 'attackMove' | 'move', x: number): Command => ({ t: 'order', units: [u.id], order: { t, to: { x, y: Y } } })

test('대표 조합은 220와트에 조립된다', () => {
  const r = assemble(AIMER); expect(r.ok && r.stats.watt).toBe(220)
  expect(WEAPONS.harpoon.range).toBe(10); expect(BODIES.marksman.sight).toBeGreaterThanOrEqual(WEAPONS.harpoon.range)
})
test('사수는 1.5초 멈춰 있으면 사거리가 2 늘고, 움직이면 바로 돌아온다', () => {
  const w = field(), u = put(w, 0, AIMER, { x: 14, y: Y })
  run(w, 28); expect(reach(u)).toBe(10)
  const ev = run(w, 4); expect(reach(u)).toBe(12); expect(ev.filter(e => e.t === 'body' && e.act === 'aim')).toHaveLength(1)
  run(w, 2, [order(u, 'move', 20)]); expect(reach(u)).toBe(10)
  const other = put(w, 0, { ...AIMER, body: 'sentry' }, { x: 14, y: 15 }); run(w, 60); expect(reach(other)).toBe(10)
})
test('박힌 꽃게 위의 사수는 두 사거리 가운데 긴 쪽만 쓴다', () => {
  const w = field(), u = put(w, 0, { ...AIMER, leg: 'crab' }, { x: 14, y: Y }), r = put(w, 0, { ...AIMER, leg: 'crab', weapon: 'rapid' }, { x: 14, y: 16 })
  run(w, 60); expect(u.dug).toBe(true); expect(reach(u)).toBe(12); expect(reach(r)).toBe(8)
})
test('늘어난 사거리로 실제로 쏜다', () => {
  const w = field(), u = put(w, 0, AIMER, { x: 14, y: Y }), t = foe(w, { x: 25, y: Y }); u.stats.sight = 20
  run(w, 20); expect(t.hp).toBe(1e5); run(w, 20); expect(t.hp).toBeLessThan(1e5)
})
test('작살은 가벼운 적을 3칸 끌어온다', () => {
  const w = field(); put(w, 0, AIMER, { x: 14, y: Y }); const t = foe(w, { x: 22, y: Y })
  const ev = run(w, 20); expect(t.pos.x).toBeCloseTo(22 - TRAITS.hookPull); expect(ev.some(e => e.t === 'leg' && e.act === 'hook' && e.id === t.id)).toBe(true)
})
test('무거운 적에게는 공격하러 가는 중일 때만 날아가고, 4칸 앞에서 멈춘다', () => {
  const go = (from: number, cmd?: 'attackMove' | 'move') => { const w = field(), u = put(w, 0, { ...AIMER, leg: 'biped' }, { x: from, y: Y }), t = foe(w, { x: 23, y: Y }, HEAVY); run(w, 20, cmd ? [order(u, cmd, cmd === 'move' ? from : 30)] : []); return { u, t, moved: u.pos.x - from } }
  const a = go(14, 'attackMove'); expect(a.moved).toBeCloseTo(TRAITS.hookFly, 1); expect(a.t.pos.x).toBeCloseTo(23)
  const b = go(18, 'attackMove'); expect(dist(b.u.pos, b.t.pos)).toBeCloseTo(TRAITS.hookStop, 1)
  expect(go(14).moved).toBeCloseTo(0); expect(go(14, 'move').moved).toBeCloseTo(0)
})
test('줄은 6초에 한 번 걸리고, 그 사이에는 피해만 준다', () => {
  const w = field(), u = put(w, 0, AIMER, { x: 14, y: Y }), t = foe(w, { x: 22, y: Y })
  run(w, 90); expect(1e5 - t.hp).toBeGreaterThan(WEAPONS.harpoon.attack * 1.5); expect(t.pos.x).toBeCloseTo(19)
  run(w, 70); expect(t.pos.x).toBeCloseTo(16); expect(u.pos.x).toBeCloseTo(14)
})
test('지네와 큰 유닛은 끌리지 않는다', () => {
  const pull = (b: Build, boss = false) => { const w = field(); put(w, 0, AIMER, { x: 14, y: Y }); const t = foe(w, { x: 22, y: Y }, b); t.boss = boss; run(w, 20); return t.pos.x }
  expect(pull({ ...LIGHT, leg: 'centipede' })).toBeCloseTo(22); expect(pull(LIGHT, true)).toBeCloseTo(22)
})
test('바위 너머로는 줄을 걸지 않고, 기지는 끌거나 당겨지지 않는다', () => {
  const w = field(); put(w, 0, AIMER, { x: 14, y: Y }); const t = foe(w, { x: 22, y: Y })
  w.map = { ...w.map, blocked: [...w.map.blocked] }; w.map.blocked[12 * w.map.width + 18] = true
  run(w, 20); expect(t.hp).toBeLessThan(1e5); expect(t.pos.x).toBeCloseTo(22)
  const v = field(), base = v.map.bases[1], u = put(v, 0, { ...AIMER, leg: 'biped' }, { x: base.x - 9, y: base.y }), hp = v.players[1].baseHp; v.players[1].baseCooldown = 1e6
  run(v, 3, [{ t: 'order', units: [u.id], order: { t: 'attack', target: -2 } }]); expect(v.players[1].baseHp).toBeLessThan(hp); expect(u.knock).toBeNull()
})
test('조립실이 사수의 늘어난 사거리를 알려 준다', () => {
  const r = assemble(AIMER); expect(r.ok && bodyNote('marksman', r.stats)).toContain('12칸')
})
