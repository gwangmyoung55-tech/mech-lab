import { expect, test } from 'vitest'
import { WEAPONS, TRAITS } from '../src/data/parts.ts'
import { swap } from '../src/ui/compare.ts'
import { loadSave, defaultSave } from '../src/progress.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { spotted, visibleEnemies } from '../src/sim/vision.ts'
import { createWorld, step, unitsUsed, type Command, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, put } from './helpers.ts'

const DUMMY = { leg: 'biped', body: 'porter', weapon: 'twin' }, TWINS = { leg: 'biped', body: 'sentry', weapon: 'rapid' }
const field = (d: (Build | null)[] = deck()): World => createWorld([d, deck()], 1)
const run = (w: World, n: number, first: Command[] = [], foes: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : first, i ? [] : foes]); out.push(...w.events) } return out }
const still = (w: World, side: 0 | 1, b: Build, at: Vec): Unit => { const u = put(w, side, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const lost = (u: Unit) => 1e5 - u.hp
const stats = (b: Build) => { const r = assemble(b); if (!r.ok) throw new Error(r.errors.join()); return r.stats }

test('보초는 체력과 공격이 60%인 두 기가 한 자리로 나오고, 환급은 한 기에 절반이다', () => {
  const w = field(deck(TWINS)), s = stats(TWINS); w.players[0].watt = 1000
  run(w, 1, [{ t: 'produce', slot: 0 }])
  expect(w.units).toHaveLength(2); expect(unitsUsed(w, 0)).toBe(1); expect(1000 - w.players[0].watt).toBeCloseTo(s.watt)
  expect(s.count).toBe(2); expect(w.units[0].hp).toBeCloseTo(300 * 0.6); expect(w.units[0].stats.attack).toBeCloseTo(WEAPONS.rapid.attack * 0.6)
  w.players[0].watt = 0
  run(w, 1, [{ t: 'skill', skill: 'refund', units: [w.units[0].id] }])
  expect(w.players[0].watt).toBeCloseTo((s.watt / 2) * 0.6 + 1, 0); expect(unitsUsed(w, 0)).toBe(0.5)
})
test('보초 둘은 유닛 수 제한에서 한 자리만 쓴다', () => {
  const w = field(deck(TWINS)); w.rules = { ...w.rules, unitCap: 2 }
  for (let i = 0; i < 3; i++) { w.players[0].watt = 1000; run(w, 1, [{ t: 'produce', slot: 0 }]) }
  expect(w.units).toHaveLength(4)
})
test('방패는 앞에서 직접 쏜 지상 탄의 70%를 뒤의 아군 대신 받는다', () => {
  const hit = (at: Vec, ally: Vec = { x: 22.5, y: 12.5 }, weapon: Build = DUMMY) => {
    const w = field(), s = still(w, 1, { leg: 'track', body: 'shield', weapon: 'drill' }, { x: 21, y: 12.5 }), a = still(w, 1, DUMMY, ally)
    const u = put(w, 0, weapon, at); u.cooldown = 0; u.order = { t: 'attack', target: a.id }; put(w, 0, { leg: 'hopper', body: 'herald', weapon: 'twin' }, at).cooldown = 1e6
    const ev = run(w, 10); return { shield: lost(s), ally: lost(a), guard: ev.filter(e => e.t === 'body' && e.act === 'guard').length }
  }
  const one = WEAPONS.twin.attack * TRAITS.split - 4 // 두 적에게 나눠 쏜 쌍발포 한 발. 방어 9, 관통 5
  const front = hit({ x: 16.5, y: 12.5 })
  expect(front.ally).toBeCloseTo(one * 0.3); expect(front.guard).toBe(1)
  expect(hit({ x: 27, y: 12.5 }).guard).toBe(0) // 뒤에서 쏘면 못 막는다
  expect(hit({ x: 17, y: 12.5 }, { x: 23.4, y: 12.5 }).guard).toBe(0) // 2칸 밖
  expect(hit({ x: 17, y: 12.5 }, undefined, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }).guard).toBe(0)
  const shell = hit({ x: 16, y: 12.5 }, undefined, { leg: 'biped', body: 'watchtower', weapon: 'mortar' })
  expect(shell.guard).toBe(0); expect(shell.ally).toBeGreaterThan(WEAPONS.mortar.attack * 0.65)
})
test('저격포의 꿰뚫기는 방패도 막지 못한다', () => {
  const w = field(), s = still(w, 1, { leg: 'track', body: 'shield', weapon: 'drill' }, { x: 22, y: 12.5 }), a = still(w, 1, DUMMY, { x: 23.5, y: 12.5 })
  const u = put(w, 0, { leg: 'biped', body: 'watchtower', weapon: 'sniper' }, { x: 17, y: 12.5 }); u.cooldown = 0; u.order = { t: 'attack', target: s.id }
  expect(run(w, 1).some(e => e.t === 'body')).toBe(false); expect(lost(a)).toBeCloseTo(WEAPONS.sniper.attack * TRAITS.lineDamage)
})
test('전령이 맞힌 적은 6초 동안 안개 속에서도 보이고 공격할 수 있다', () => {
  const w = field(), a = put(w, 0, { leg: 'hopper', body: 'herald', weapon: 'twin' }, { x: 17, y: 12.5 }), b = still(w, 1, DUMMY, { x: 21, y: 12.5 })
  a.cooldown = 0
  expect(run(w, 1).filter(e => e.t === 'body' && e.act === 'mark')).toHaveLength(1)
  a.cooldown = 1e6; b.pos = { x: 40, y: 28 }; run(w, 100)
  expect(visibleEnemies(w, 0)).toEqual([b])
  run(w, 1, [{ t: 'order', units: [a.id], order: { t: 'attack', target: b.id } }]); expect(a.order.t).toBe('attack')
  run(w, 25); expect(spotted(w, 0, b)).toBe(false)
  const v = field(), c = put(v, 0, DUMMY, { x: 17, y: 12.5 }), d = still(v, 1, DUMMY, { x: 21, y: 12.5 }); c.cooldown = 0
  run(v, 1); d.pos = { x: 40, y: 28 }; run(v, 1); expect(visibleEnemies(v, 0)).toEqual([])
})
test('장사는 서로 다른 보조 부품을 둘 달고, 다른 몸통은 하나만 단다', () => {
  const one = stats({ ...DUMMY, support: 'plate' }), two = stats({ ...DUMMY, support: 'plate', support2: 'amp' })
  expect(two.hp).toBe(one.hp); expect(two.attack / one.attack).toBeCloseTo(1.15); expect(two.weight).toBe(one.weight + 10)
  for (const b of [{ ...DUMMY, support: 'amp', support2: 'amp' }, { ...DUMMY, support2: 'amp' }, { ...TWINS, support: 'amp', support2: 'plate' }]) expect(assemble(b).ok).toBe(false)
  expect(assemble({ ...DUMMY, support: 'amp', support2: 'plate', leg: 'hopper' })).toMatchObject({ ok: false, errors: ['overweight'] })
})
test('조립실: 장사는 둘째 보조를 더 달고, 다른 몸통으로 바꾸면 빠진다', () => {
  const p = { ...DUMMY, support: 'plate' }, two = swap(p, 'support', 'amp')
  expect(two).toEqual({ ...p, support2: 'amp' }); expect(swap(two, 'support', 'saver')).toEqual({ ...p, support2: 'saver' })
  expect(swap(two, 'support', 'plate')).toEqual({ ...DUMMY, support: 'amp' }); expect(swap(two, 'support', 'amp')).toEqual(p)
  expect(swap(two, 'body', 'herald')).toEqual({ ...p, body: 'herald' }); expect(swap(two, 'leg', 'crab')).toEqual({ ...two, leg: 'crab' })
  expect(swap({ ...TWINS, support: 'amp' }, 'support', 'plate')).toEqual({ ...TWINS, support: 'plate' })
  expect(swap({ ...TWINS, support: 'amp' }, 'support', 'amp')).toEqual(TWINS)
})
test('둘째 보조가 저장되고, 예전 저장과 잘못된 둘째 보조도 읽힌다', () => {
  const read = (b: object) => { const s = { ...defaultSave(), owned: ['saver', 'amp', 'plate'], deck: [b] }; return loadSave({ getItem: () => JSON.stringify(s) } as unknown as Storage).deck[0] }
  const two = { ...DUMMY, support: 'plate', support2: 'amp' }
  expect(read(two)).toEqual(two); expect(read({ ...DUMMY, support: 'plate' })).toEqual({ ...DUMMY, support: 'plate' })
  expect(read({ ...DUMMY, support: 'plate', support2: 'plate' })).toEqual({ ...DUMMY, support: 'plate' })
})
test('망루는 부서지면 체력 30%의 포탑으로 6초 남아 쏘고, 한 번뿐이다', () => {
  const w = field(), b = { leg: 'hopper', body: 'watchtower', weapon: 'sniper' }, a = put(w, 0, b, { x: 17, y: 12.5 }), t = still(w, 1, DUMMY, { x: 24, y: 12.5 }), full = a.stats.hp
  a.hp = 0; a.cooldown = 0.5
  expect(run(w, 1).some(e => e.t === 'death')).toBe(false)
  expect(a.hp).toBeCloseTo(full * 0.3); expect(unitsUsed(w, 0)).toBe(0)
  expect(run(w, 30, [{ t: 'order', units: [a.id], order: { t: 'move', to: { x: 30, y: 12.5 } } }]).some(e => e.t === 'shot')).toBe(true)
  expect(a.pos.x).toBe(17); expect(lost(t)).toBeGreaterThan(0)
  w.players[0].watt = 500; run(w, 1, [{ t: 'skill', skill: 'recall', at: a.pos }]); expect(a.pos.x).toBe(17)
  expect(run(w, 95).filter(e => e.t === 'death')).toHaveLength(1); expect(w.units).not.toContain(a)
  const v = field(), c = put(v, 0, b, { x: 17, y: 12.5 }); c.hp = 0; run(v, 2); c.hp = 0; run(v, 1); expect(v.units).toHaveLength(0)
})
test('공중 망루는 땅에 떨어져 남고, 뛰던 망루는 바위 위에 남지 않는다', () => {
  const w = field(), a = put(w, 0, { leg: 'beetle', body: 'watchtower', weapon: 'sniper' }, { x: 17, y: 12.5 }), b = still(w, 1, DUMMY, { x: 17.5, y: 13 })
  a.hp = 0; const ev = run(w, 16)
  expect(a.stats.air).toBe(false); expect(ev.filter(e => e.t === 'leg' && e.act === 'crash')).toHaveLength(1); expect(lost(b)).toBeGreaterThan(60)
  a.hp = 0; expect(run(w, 20).some(e => e.t === 'leg')).toBe(false)
  const v = field(), h = put(v, 0, { leg: 'hopper', body: 'watchtower', weapon: 'mortar' }, { x: 24, y: 11.6 })
  h.hop = { from: { x: 24, y: 11.6 }, to: { x: 24, y: 7.5 }, at: v.time }; run(v, 5); h.hp = 0; run(v, 1); expect(h.pos).toEqual({ x: 24, y: 7.5 })
})
test('곳간은 4칸 안에서 가장 많이 다친 아군을 초당 12 회복하고, 겹쳐 고치지 않는다', () => {
  const G = { leg: 'track', body: 'granary', weapon: 'mortar' }
  const w = field(), g = put(w, 0, G, { x: 17, y: 12.5 }), a = put(w, 0, DUMMY, { x: 19, y: 12.5 }), b = put(w, 0, DUMMY, { x: 17, y: 14 }), far = put(w, 0, DUMMY, { x: 22, y: 12.5 })
  a.hp = 100; b.hp = 200; far.hp = 50; g.hp = 100
  run(w, 20)
  expect(a.hp).toBeCloseTo(112); expect(b.hp).toBe(200); expect(far.hp).toBe(50); expect(g.hp).toBe(100); expect(g.healing).toBe(a.id)
  const h = put(w, 0, G, { x: 18, y: 14 }); h.hp = h.stats.hp
  a.hp = 100; run(w, 20); expect(a.hp).toBeCloseTo(112); expect(b.hp + g.hp).toBeCloseTo(312)
  a.hp = a.stats.hp - 1; b.hp = b.stats.hp; g.hp = g.stats.hp; run(w, 20); expect(a.hp).toBe(a.stats.hp); expect(g.healing).toBe(null)
})
