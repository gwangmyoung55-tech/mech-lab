import { expect, test } from 'vitest'
import { TRAITS, UNLOCK_ORDER } from '../src/data/parts.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { commanded } from '../src/sim/bodies.ts'
import { lossHints } from '../src/sim/combat.ts'
import { spotted, veiled, visibleEnemies } from '../src/sim/vision.ts'
import { createWorld, step, unitsUsed, WATT_MAX, type Command, type SimEvent, type Unit, type World } from '../src/sim/world.ts'
import { UnitView } from '../src/render/unitView.ts'
import { bodyNote } from '../src/ui/compare.ts'
import { playEvents } from '../src/ui/battleSound.ts'
import type { Sound } from '../src/sound.ts'
import { deck, dist, put } from './helpers.ts'

const FOE: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const GOBLIN: Build = { leg: 'biped', body: 'goblin', weapon: 'twin' }, JUNKER: Build = { leg: 'biped', body: 'junker', weapon: 'mortar' }, HIVE: Build = { leg: 'crab', body: 'hive', weapon: 'mortar' }
const TOWER: Build = { leg: 'biped', body: 'watchtower', weapon: 'mortar' }
const field = (): World => createWorld([deck(HIVE), deck()], 1)
const run = (w: World, n: number, a: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : a, []]); out.push(...w.events) } return out }
const stats = (b: Build) => { const r = assemble(b); if (!r.ok) throw new Error(r.errors.join()); return r.stats }
const quiet = (w: World, side: 0 | 1, b: Build, x: number, y = 12.5): Unit => { const u = put(w, side, b, { x, y }); u.cooldown = 1e6; return u }
const acts = (ev: SimEvent[], act: string) => ev.filter(e => e.t === 'body' && e.act === act).length
const drones = (w: World): Unit[] => w.units.filter(u => u.hive !== null)

test('도깨비는 적이 4칸 안에 오기 전에는 시야 안에 있어도 보이지 않는다', () => {
  const w = field(), g = quiet(w, 0, GOBLIN, 17), f = quiet(w, 1, FOE, 22)
  run(w, 1); expect(veiled(w, g)).toBe(true); expect(spotted(w, 1, g)).toBe(false); expect(visibleEnemies(w, 1)).toEqual([])
  f.pos.x = 20.9; expect(spotted(w, 1, g)).toBe(true)
  g.pos = { x: w.map.bases[1].x - 5.5, y: w.map.bases[1].y }; expect(veiled(w, g)).toBe(false)
  g.pos.x -= 1; expect(veiled(w, g)).toBe(true)
})
test('도깨비는 쏘거나 맞으면 2초 동안 드러난다', () => {
  const w = field(), g = quiet(w, 0, GOBLIN, 17); quiet(w, 1, FOE, 22)
  g.cooldown = 0; const ev = run(w, 1); expect(spotted(w, 1, g)).toBe(true); expect(acts(ev, 'reveal')).toBe(1); g.cooldown = 1e6
  run(w, 38); expect(spotted(w, 1, g)).toBe(true); run(w, 4); expect(spotted(w, 1, g)).toBe(false)
  w.fires.push({ until: w.time + 0.1, from: 1, slot: 0, pos: { ...g.pos } }); run(w, 1); expect(g.hp).toBeLessThan(g.stats.hp); expect(spotted(w, 1, g)).toBe(true)
})
test('표식이 붙은 도깨비는 늘 보이고, 숨으면 쫓던 적도 놓친다', () => {
  const w = field(), g = quiet(w, 0, GOBLIN, 17), f = quiet(w, 1, FOE, 22)
  g.markedUntil = 1; expect(spotted(w, 1, g)).toBe(true); expect(veiled(w, g)).toBe(false); g.markedUntil = 0
  f.cooldown = 0; f.order = { t: 'attack', target: g.id }; run(w, 5); expect(f.order.t).toBe('idle'); expect(g.hp).toBe(g.stats.hp)
})
test('숨은 도깨비가 내는 소리는 상대에게 들리지 않는다', () => {
  const w = field(), g = quiet(w, 1, { ...GOBLIN, leg: 'hopper' }, 17), heard: string[] = []; quiet(w, 0, FOE, 22)
  const ears = { play: (n: string) => { heard.push(n) } } as unknown as Sound
  w.events = [{ t: 'leg', act: 'hop', id: g.id, side: 1, pos: { ...g.pos } }]; playEvents(ears, w, 0, g.pos, 20); expect(heard).toEqual([])
  g.shownUntil = 1; playEvents(ears, w, 0, g.pos, 20); expect(heard).toEqual(['hop'])
})
test('고물상은 6칸 안에서 부서진 적의 값 12%를 한 번만 줍는다', () => {
  const gain = (x: number, junkers = 1, foe: Build = FOE, prep = (_: Unit) => {}) => {
    const w = field(); w.players[0].wattPausedUntil = 99; w.players[0].watt = 100
    for (let i = 0; i < junkers; i++) quiet(w, 0, JUNKER, 17, 12.5 + i)
    const t = quiet(w, 1, foe, x); prep(t); t.hp = 0; const ev = run(w, 1); return { got: w.players[0].watt - 100, ev, w, t }
  }
  const one = gain(22); expect(one.got).toBeCloseTo(stats(FOE).watt * 0.12); expect(one.ev.filter(e => e.t === 'scrap')).toHaveLength(1)
  expect(gain(22, 3).got).toBeCloseTo(one.got); expect(gain(23.5).got).toBe(0)
  expect(gain(22, 1, FOE, u => { u.stats = { ...u.stats, watt: 9000 } }).got).toBe(40)
  const t = gain(22, 1, TOWER); expect(t.got).toBe(0); t.t.hp = 0; run(t.w, 1); expect(t.w.players[0].watt - 100).toBeCloseTo(Math.min(40, stats(TOWER).watt * 0.12))
})
test('와트가 가득한 고물상은 줍지 않고, 함께 부서져도 줍지 못한다', () => {
  const w = field(); w.players[0].watt = WATT_MAX; const j = quiet(w, 0, JUNKER, 17), t = quiet(w, 1, FOE, 20); t.hp = 0
  expect(run(w, 1).some(e => e.t === 'scrap')).toBe(false); expect(w.players[0].watt).toBe(WATT_MAX)
  w.players[0].watt = 0; w.players[0].wattPausedUntil = 99; quiet(w, 1, FOE, 20).hp = 0; j.hp = 0; run(w, 1); expect(w.players[0].watt).toBe(0)
})
test('벌통은 드론 둘을 띄우고, 드론은 명령과 유닛 수에 들지 않는다', () => {
  const w = field(); w.players[0].watt = 1000; run(w, 1, [{ t: 'produce', slot: 0 }])
  const h = w.units.find(u => u.body === 'hive')!, d = drones(w)
  expect(d).toHaveLength(2); expect(d.every(u => u.hive === h.id && u.stats.air && u.hp === TRAITS.droneHp && !commanded(u))).toBe(true); expect(unitsUsed(w, 0)).toBe(1)
  run(w, 1, [{ t: 'order', units: d.map(u => u.id), order: { t: 'move', to: { x: 40, y: 12 } } }]); expect(d[0].order.t).toBe('idle')
})
test('드론은 벌통이 노리는 적을 먼저 쏘고, 벌통에서 5칸 넘게 나가지 않는다', () => {
  const w = field(), h = quiet(w, 0, HIVE, 17), a = quiet(w, 1, FOE, 21), b = quiet(w, 1, FOE, 20, 14); for (const t of [a, b]) t.hp = t.stats.hp = 1e5
  h.aimAt = a.id; const ev = run(w, 60); expect(a.hp).toBeLessThan(1e5); expect(b.hp).toBe(1e5)
  expect(ev.some(e => e.t === 'shot' && e.weapon === 'drone')).toBe(true); expect(w.players[0].tally.dealtBySlot[0]).toBeGreaterThan(0)
  h.aimAt = null; a.pos.x = 40; run(w, 60); expect(b.hp).toBeLessThan(1e5)
  b.pos.x = 24.8; b.pos.y = 12.5; let far = 0; for (let i = 0; i < 80; i++) { run(w, 1); far = Math.max(far, ...drones(w).map(d => dist(d.pos, h.pos))) } expect(far).toBeLessThan(5.05)
})
test('격추된 드론은 8초 뒤 다시 나오고, 고물상은 드론을 줍지 않는다', () => {
  const w = field(), h = quiet(w, 0, HIVE, 17); quiet(w, 1, JUNKER, 18); w.players[1].watt = 0; w.players[1].wattPausedUntil = 99; run(w, 2)
  drones(w)[0].hp = 0; const ev = run(w, 1); expect(ev.some(e => e.t === 'death' && e.watt === 0)).toBe(true); expect(w.players[1].watt).toBe(0)
  run(w, 157); expect(drones(w)).toHaveLength(1); run(w, 5); expect(drones(w)).toHaveLength(2); expect(h.hp).toBeGreaterThan(0)
})
test('벌통이 환급되거나 부서지면 드론도 사라지고, 소환하면 따라온다', () => {
  const w = field(), h = quiet(w, 0, HIVE, 30); run(w, 2); w.players[0].watt = 500
  run(w, 1, [{ t: 'skill', skill: 'recall', at: { ...h.pos } }]); expect(h.pos.x).toBeLessThan(15); run(w, 1); expect(drones(w).every(d => dist(d.pos, h.pos) < 5.1)).toBe(true)
  const before = w.players[0].watt; w.players[0].wattPausedUntil = 99
  run(w, 1, [{ t: 'skill', skill: 'refund', units: w.units.map(u => u.id) }]); expect(w.units).toHaveLength(0); expect(w.players[0].watt - before).toBeLessThan(stats(HIVE).watt * 0.6 + 2)
  const v = field(), x = quiet(v, 0, HIVE, 17); run(v, 2); x.hp = 0; run(v, 1); expect(v.units).toHaveLength(0)
})
test('드론에게 많이 맞고 지면 도움말이 나온다', () => {
  const w = field(); w.players[1].tally.takenFromWeapon = { drone: 10 }; expect(lossHints(w, 1).join()).toMatch(/드론.*벌통/)
})
test('조립실과 해금', () => {
  expect(bodyNote('goblin', stats(GOBLIN))).toContain('4칸'); expect(bodyNote('junker', stats(JUNKER))).toContain('12%'); expect(bodyNote('hive', stats(HIVE))).toContain('8초')
  expect(UNLOCK_ORDER.slice(34, 37)).toEqual(['goblin', 'junker', 'hive'])
})
test('화면: 숨은 도깨비는 비치고, 드론은 다리 없이 떠 있다', () => {
  const w = field(), g = quiet(w, 0, GOBLIN, 17), v = new UnitView(GOBLIN, 0, g.pos); run(w, 1)
  const clear = () => { let n = 0; v.mech.traverse(o => { const m = (o as { material?: { opacity: number } }).material; if (m && m.opacity < 0.6) n++ }); return n }
  v.sync(g, w.time); v.update(0.05, 1, 1); expect(clear()).toBeGreaterThan(0)
  g.veil = false; v.sync(g, w.time); v.update(0.05, 1, 1.05); v.update(0.05, 1, 3); expect(clear()).toBe(0)
  const h = quiet(w, 0, HIVE, 19); run(w, 1); const d = drones(w)[0], q = new UnitView({ leg: '', body: 'drone', weapon: 'drone' }, 0, d.pos)
  expect(h.nest).toHaveLength(2); q.sync(d, w.time); q.update(0.05, 1, 1); expect(q.air).toBe(true); expect(q.root.position.x).toBeCloseTo(d.pos.x, 1); expect(q.mech.position.y).toBeGreaterThan(1); q.fire(0, 1); expect(q.muzzles()).toHaveLength(1)
})
