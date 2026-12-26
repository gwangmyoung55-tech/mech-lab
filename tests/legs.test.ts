import { expect, test } from 'vitest'
import { reach } from '../src/sim/legs.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, step, type Command, type Order, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, dist, put } from './helpers.ts'

const DUMMY = { leg: 'biped', body: 'porter', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, first: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : first, []]); out.push(...w.events) } return out }
const mine = (w: World, leg: string, at: Vec, body = 'herald', weapon = 'twin'): Unit => put(w, 0, { leg, body, weapon }, at)
const foe = (w: World, at: Vec, b: typeof DUMMY = DUMMY): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const order = (u: Unit, o: Order): Command[] => [{ t: 'order', units: [u.id], order: o }]
const shots = (ev: SimEvent[], u: Unit) => ev.filter(e => e.t === 'shot' && e.by === u.id).length
const NORTH = { x: 24, y: 6 } // 위쪽 능선(y 8–11) 너머

test('메뚜기는 멀리 돌아야 하는 바위를 뛰어넘고, 다른 다리는 돌아간다', () => {
  const w = field(), a = mine(w, 'hopper', { x: 24, y: 12.5 }), b = mine(w, 'biped', { x: 26, y: 12.5 }, 'porter')
  run(w, 45, [{ t: 'order', units: [a.id, b.id], order: { t: 'move', to: NORTH } }])
  expect(a.pos.y).toBeLessThan(8); expect(b.pos.y).toBeGreaterThan(10)
})
test('떠 있는 0.6초와 내린 뒤 0.5초는 못 쏘고, 4초 안에는 다시 뛰지 않는다', () => {
  const w = field(), a = mine(w, 'hopper', { x: 24, y: 12.5 }), t = foe(w, { x: 24, y: 1 })
  let ev = run(w, 1, order(a, { t: 'attackMove', to: NORTH })), n = 0
  while (!a.hop && n++ < 60) ev = run(w, 1)
  expect(ev.some(e => e.t === 'leg' && e.act === 'hop')).toBe(true)
  a.cooldown = 0
  expect(shots(run(w, 21), a)).toBe(0); expect(a.hop).toBe(null)
  expect(shots(run(w, 6), a)).toBeGreaterThan(0)
  t.pos = { x: 5, y: 28 }
  const hops = run(w, 40, order(a, { t: 'move', to: { x: 24, y: 12.5 } })).filter(e => e.t === 'leg' && e.act === 'hop')
  expect(hops).toHaveLength(0)
})
test('뛰는 도중에 멈추라고 하거나 붙잡아도 바위 위에 서지 않고, 소환은 바로 듣는다', () => {
  const aloft = () => { const w = field(), a = mine(w, 'hopper', { x: 24, y: 12.5 }); run(w, 1, order(a, { t: 'move', to: NORTH })); for (let n = 0; !a.hop && n < 60; n++) run(w, 1); run(w, 5); return { w, a } }
  const p = aloft(); expect(isBlocked(p.w.map, p.a.pos.x, p.a.pos.y)).toBe(true)
  p.a.heldUntil = p.w.time + 5; run(p.w, 20, order(p.a, { t: 'hold' }))
  expect(isBlocked(p.w.map, p.a.pos.x, p.a.pos.y)).toBe(false)
  const q = aloft(); run(q.w, 5, [{ t: 'skill', skill: 'recall', at: q.a.pos }])
  expect(q.a.hop).toBe(null); expect(q.a.pos.x).toBeLessThan(12)
})
test('조금만 돌면 되는 바위는 뛰지 않는다', () => {
  const w = field(), a = mine(w, 'hopper', { x: 20.4, y: 13 })
  expect(run(w, 40, order(a, { t: 'move', to: { x: 21.4, y: 17.5 } })).some(e => e.t === 'leg')).toBe(false)
})
test('두발이는 이동 명령 중에도 쏘고 그동안 느려진다', () => {
  const go = (leg: string, near: boolean) => { const w = field(), a = mine(w, leg, { x: 17, y: 12.5 }, 'porter'); if (near) foe(w, { x: 20, y: 17 }); const ev = run(w, 20, order(a, { t: 'move', to: { x: 30, y: 12.5 } })); return { n: shots(ev, a), d: a.pos.x - 17 } }
  expect(go('biped', true).n).toBeGreaterThan(0); expect(go('track', true).n).toBe(0)
  expect(go('biped', true).d / go('biped', false).d).toBeCloseTo(0.8, 1)
})
test('꽃게는 1초 멈추면 박혀 멀리 쏘고, 움직이려면 0.7초가 걸린다', () => {
  const w = field(), a = mine(w, 'crab', { x: 17, y: 12.5 }), b = foe(w, { x: 25, y: 12.5 })
  mine(w, 'hopper', { x: 17, y: 14 }).cooldown = 1e6
  expect(shots(run(w, 18), a)).toBe(0); expect(a.dug).toBe(false)
  expect(shots(run(w, 5), a)).toBe(1); expect(a.dug).toBe(true); expect(reach(a)).toBeCloseTo(8.4)
  b.pos = { x: 5, y: 28 }
  run(w, 13, order(a, { t: 'move', to: { x: 25, y: 12.5 } })); expect(a.pos.x).toBeCloseTo(17)
  run(w, 10); expect(a.pos.x).toBeGreaterThan(17.3); expect(reach(a)).toBe(7)
})
test('무한궤도는 공격하러 가다 3–6칸 앞의 적을 들이받아 민다', () => {
  const w = field(), a = mine(w, 'track', { x: 17, y: 12.5 }, 'sentry', 'drill'), b = foe(w, { x: 22, y: 12.5 })
  const ev = run(w, 40, order(a, { t: 'attackMove', to: { x: 30, y: 12.5 } }))
  expect(ev.filter(e => e.t === 'hit' && e.weapon === 'track')).toHaveLength(1)
  expect(b.pos.x).toBeGreaterThan(23.3)
  a.pos = { x: 17, y: 12.5 }
  expect(run(w, 60).some(e => e.t === 'leg' && e.act === 'dash')).toBe(false) // 8초가 지나야 다시 돌진한다
})
test('돌진은 서 있을 때, 공중 표적, 박격포, 바위 너머에는 하지 않고 큰 유닛과 박힌 꽃게는 밀지 못한다', () => {
  const rush = (o: Order, body = 'sentry', weapon = 'rapid', at: Vec = { x: 22, y: 12.5 }, b: typeof DUMMY = DUMMY, boss = false) => {
    const w = field(), a = mine(w, 'track', { x: 17, y: 12.5 }, body, weapon), t = foe(w, at, b); t.boss = boss
    mine(w, 'hopper', { x: 24, y: 5 })
    if (b.leg === 'crab') run(w, 22)
    const x = t.pos.x, ev = run(w, 40, order(a, o)); return { dash: ev.some(e => e.t === 'leg' && e.act === 'dash'), moved: t.pos.x - x }
  }
  const go: Order = { t: 'attackMove', to: { x: 30, y: 12.5 } }
  expect(rush(go).dash).toBe(true); expect(rush(go).moved).toBeGreaterThan(1.3)
  expect(rush({ t: 'hold' }).dash).toBe(false); expect(rush({ t: 'move', to: { x: 30, y: 12.5 } }).dash).toBe(false)
  expect(rush(go, 'sentry', 'rapid', undefined, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }).dash).toBe(false)
  expect(rush(go, 'watchtower', 'mortar').dash).toBe(false)
  expect(rush(go, 'sentry', 'rapid', { x: 17, y: 7.2 }).dash).toBe(false)
  expect(Math.abs(rush(go, 'sentry', 'rapid', undefined, DUMMY, true).moved)).toBeLessThan(0.5)
  expect(Math.abs(rush(go, 'sentry', 'rapid', undefined, { leg: 'crab', body: 'porter', weapon: 'twin' }).moved)).toBeLessThan(0.5)
})
test('밀려나도 바위 속으로 들어가지 않고, 돌진 중 새 명령이 먼저다', () => {
  const w = field(), a = mine(w, 'track', { x: 18, y: 16.5 }, 'sentry', 'drill'), b = foe(w, { x: 23, y: 11.6 })
  a.pos = { x: 23, y: 15 + 1.5 }; b.pos = { x: 19, y: 12.4 }; a.pos = { x: 19, y: 16.5 }
  run(w, 40, order(a, { t: 'attackMove', to: { x: 19, y: 12 } }))
  expect(b.pos.y).toBeLessThan(12.2); expect(isBlocked(w.map, b.pos.x, b.pos.y)).toBe(false)
  const v = field(), c = mine(v, 'track', { x: 17, y: 12.5 }, 'sentry', 'drill'), d = foe(v, { x: 22, y: 12.5 })
  run(v, 8, order(c, { t: 'attackMove', to: { x: 30, y: 12.5 } })); expect(c.dash).not.toBe(null)
  const ev = run(v, 30, order(c, { t: 'move', to: { x: 12, y: 12.5 } }))
  expect(ev.some(e => e.t === 'hit')).toBe(false); expect(c.pos.x).toBeLessThan(17); expect(d.pos.x).toBeCloseTo(22)
})
test('잠자리는 쏜 뒤 사거리 안에서 물러났다 돌아오고, 드릴이나 멈춰서 쏘기에서는 물러나지 않는다', () => {
  const most = (gap: number, o: Order | null, body = 'herald', weapon = 'twin') => {
    const w = field(), a = mine(w, 'dragonfly', { x: 17, y: 12.5 }, body, weapon), b = foe(w, { x: 17 + gap, y: 12.5 })
    let far = 0, last = 0
    if (o) run(w, 1, order(a, o))
    for (let i = 0; i < 19; i++) { run(w, 1); last = dist(a.pos, b.pos); far = Math.max(far, last) }
    return { far, last }
  }
  expect(most(4, null).far).toBeCloseTo(5.2, 1); expect(most(4, null).last).toBeCloseTo(4, 1)
  expect(most(6.4, null).far).toBeLessThanOrEqual(7.001)
  expect(most(4, { t: 'hold' }).far).toBeCloseTo(4); expect(most(2, null, 'sentry', 'drill').far).toBeCloseTo(2)
})
test('풍뎅이는 격추되면 0.6초 뒤 떨어져 아래의 적 지상 유닛만 다치게 한다', () => {
  const w = field(), a = put(w, 0, { leg: 'beetle', body: 'porter', weapon: 'twin' }, { x: 20, y: 12.5 }, 3)
  const near = foe(w, { x: 21, y: 12.5 }), far = foe(w, { x: 22, y: 12.5 }), fly = foe(w, { x: 20, y: 13.4 }, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }), mate = mine(w, 'biped', { x: 20, y: 11.6 })
  mate.cooldown = 1e6; a.cooldown = 1e6; a.hp = 0
  expect(run(w, 11).some(e => e.t === 'leg')).toBe(false)
  const ev = run(w, 3)
  expect(ev.some(e => e.t === 'leg' && e.act === 'crash')).toBe(true)
  expect(1e5 - near.hp).toBeCloseTo(80 - 9); for (const u of [far, fly]) expect(u.hp).toBe(1e5)
  expect(mate.hp).toBe(mate.stats.hp); expect(w.players[0].tally.dealtBySlot[3]).toBeCloseTo(71)
})
