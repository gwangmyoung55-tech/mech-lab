import { expect, test } from 'vitest'
import { TRAITS, UNLOCK_ORDER, WEAPONS, BODIES } from '../src/data/parts.ts'
import { ENEMIES } from '../src/data/enemies.ts'
import { WAVE_POOL } from '../src/sim/survival.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, step, TICK, type Command, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { bodyNote } from '../src/ui/compare.ts'
import { deck, dist, put } from './helpers.ts'

const LIGHT: Build = { leg: 'biped', body: 'herald', weapon: 'twin' }, Y = 12.5
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, cmds: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : cmds, []]); out.push(...w.events) } return out }
/** 쏘지 않고 버티는 표적 */
const foe = (w: World, x: number, y = Y, hp = 1e5): Unit => { const u = put(w, 1, LIGHT, { x, y }); u.cooldown = 1e6; u.hp = hp; return u }
const mine = (w: World, leg: string, body: string, weapon: string, x: number, y = Y): Unit => put(w, 0, { leg, body, weapon }, { x, y })
const go = (u: Unit, t: 'attackMove' | 'move', x: number): Command => ({ t: 'order', units: [u.id], order: { t, to: { x, y: Y } } })
const hits = (ev: SimEvent[], id: number) => ev.flatMap(e => (e.t === 'hit' && e.target === id ? [e.amount] : []))

test('대표 조합이 약속한 와트에 조립된다', () => {
  const watt = (leg: string, body: string, weapon: string) => { const r = assemble({ leg, body, weapon }); return r.ok && r.stats.watt }
  expect([watt('hopper', 'can', 'popgun'), watt('hopper', 'can', 'saw'), watt('hopper', 'raccoon', 'scythe'), watt('hopper', 'goblin', 'scythe'), watt('hopper', 'herald', 'tracker'), watt('biped', 'bull', 'saw')]).toEqual([190, 220, 220, 230, 270, 335])
  for (const id of UNLOCK_ORDER.slice(-9)) expect((WEAPONS[id] ?? BODIES[id]).name, id).toBeTruthy()
})

test('그림자낫은 적마다 첫 공격만 두 배다', () => {
  const w = field(); mine(w, 'biped', 'porter', 'scythe', 17); const t = foe(w, 18.5)
  const [a, b, c] = hits(run(w, 60), t.id); expect(a).toBeGreaterThan(b * 1.9); expect(c).toBe(b)
  t.hp = 0; run(w, 1); const next = foe(w, 18.5); expect(hits(run(w, 30), next.id)[0]).toBe(a)
})

test('너구리는 공격하러 갈 때 적이 가까우면 40% 빨라지고, 물러날 때는 아니다', () => {
  const pace = (cmd: 'attackMove' | 'move', far: number) => { const w = field(), u = mine(w, 'biped', 'raccoon', 'scythe', 15); foe(w, 15 + far); run(w, 2, [go(u, cmd, 22)]); const x = u.pos.x; run(w, 10); return u.pos.x - x }
  expect(pace('attackMove', 5.5) / pace('move', 5.5)).toBeCloseTo(1 + TRAITS.eager, 1); expect(pace('attackMove', 7.7) / pace('move', 7.7)).toBeCloseTo(1, 1)
})

test('딱총포는 가까이 떨어질 포탄을 3초에 하나 막고, 멀리 떨어질 포탄은 두고 본다', () => {
  const shell = (gun: string, x: number) => { const w = field(), g = put(w, 1, { leg: 'crab', body: 'granary', weapon: gun }, { x: 27, y: Y }); g.stats.sight = 30; const t = mine(w, 'biped', 'sentry', 'rapid', x); t.hp = t.stats.hp = 1e5; t.cooldown = 1e6; const p = mine(w, 'biped', 'can', 'popgun', 17); p.hp = p.stats.hp = 1e5; p.cooldown = 1e6; return { w, t, p, ev: run(w, 58) } }
  const near = shell('mortar', 18), first = near.ev.filter(e => e.t === 'parry')
  expect(first).toHaveLength(1); expect(first[0]).toMatchObject({ gone: true, id: near.p.id })
  const far = shell('mortar', 22); expect(far.ev.some(e => e.t === 'shot' && e.weapon === 'mortar')).toBe(true); expect(far.ev.some(e => e.t === 'parry')).toBe(false)
  expect(shell('sniper', 18).ev.some(e => e.t === 'parry')).toBe(false)
})
test('딱총포가 쏜 공성포탄은 떨어지되 피해가 반이고, 둘이 쏴도 한 번만 약해진다', () => {
  const blast = (guards: number) => {
    const w = field(), g = put(w, 1, { leg: 'crab', body: 'granary', weapon: 'siege' }, { x: 29, y: Y }); g.stats.sight = 30
    const t = mine(w, 'biped', 'sentry', 'rapid', 17); t.hp = t.stats.hp = 1e5; t.cooldown = 1e6; t.stats.armor = 0
    for (let i = 0; i < guards; i++) { const p = mine(w, 'biped', 'can', 'popgun', 14.2, 11.5 + i * 2); p.cooldown = 1e6; p.hp = p.stats.hp = 1e5 }
    return hits(run(w, 50), t.id)[0]
  }
  const full = blast(0); expect(full).toBeGreaterThan(100); expect(blast(1)).toBeCloseTo(full / 2, 0); expect(blast(2)).toBeCloseTo(full / 2, 0)
})

test('회전톱은 둘레의 적을 모두 베고, 적을 부수면 3초 동안 두 배로 돈다', () => {
  const w = field(), u = mine(w, 'biped', 'can', 'saw', 17), a = foe(w, 19), b = foe(w, 15), c = foe(w, 21)
  const calm = run(w, 40); expect(hits(calm, a.id).length).toBe(4); expect(hits(calm, b.id).length).toBe(4); expect(hits(calm, c.id)).toHaveLength(0)
  b.hp = 1; run(w, 10); expect(u.spunUntil).toBeGreaterThan(w.time)
  expect(hits(run(w, 40), a.id).length).toBe(8); run(w, 40); expect(hits(run(w, 40), a.id).length).toBe(4)
})

test('깡통은 적과 4칸 안에서 부서질 때만 와트를 돌려받는다', () => {
  const gain = (far: number, body = 'can') => { const w = field(), u = mine(w, 'hopper', body, 'popgun', 17); foe(w, 17 + far); w.players[0].watt = 100; u.hp = 0; const ev = run(w, 1); return { got: w.players[0].watt - 100 - 1, ev } }
  expect(gain(3).got).toBeCloseTo(190 * TRAITS.eject); expect(gain(3).ev.some(e => e.t === 'scrap' && e.who === 0)).toBe(true)
  expect(gain(6).got).toBeCloseTo(0); expect(gain(3, 'watchtower').got).toBeCloseTo(0)
  const w = field(); put(w, 0, { leg: 'crab', body: 'can', weapon: 'siege' }, { x: 17, y: Y }).hp = 0; foe(w, 19); w.players[0].watt = 100; run(w, 1); expect(w.players[0].watt - 101).toBeCloseTo(TRAITS.ejectMost)
})

test('주먹은 길 위의 적을 갈 때와 올 때 한 번씩 때린다', () => {
  const w = field(), u = mine(w, 'biped', 'sentry', 'fist', 15), a = foe(w, 18), b = foe(w, 21), side = foe(w, 18, Y + 2)
  a.stats.air = false; const ev = run(w, 20, [{ t: 'order', units: [u.id], order: { t: 'attack', target: b.id } }])
  expect(hits(ev, a.id)).toHaveLength(2); expect(hits(ev, b.id)).toHaveLength(2); expect(hits(ev, side.id)).toHaveLength(0); expect(w.shells).toHaveLength(0)
})
test('쏜 유닛이 부서지면 돌아오는 주먹은 사라진다', () => {
  const w = field(), u = mine(w, 'biped', 'sentry', 'fist', 15), a = foe(w, 21); run(w, 10); u.hp = 0
  expect(hits(run(w, 20), a.id)).toHaveLength(0); expect(w.shells).toHaveLength(0)
})
test('주먹은 갈 때만 방패에 막히고, 기지도 두 번 때린다', () => {
  const w = field(), u = mine(w, 'biped', 'sentry', 'fist', 15), t = foe(w, 20), s = put(w, 1, { leg: 'biped', body: 'shield', weapon: 'rapid' }, { x: 18.8, y: Y + 0.9 }); s.cooldown = 1e6; s.hp = 1e5
  const ev = run(w, 20, [{ t: 'order', units: [u.id], order: { t: 'attack', target: t.id } }]); expect(ev.filter(e => e.t === 'body' && e.act === 'guard')).toHaveLength(1)
  const v = field(), base = v.map.bases[1], g = put(v, 0, { leg: 'biped', body: 'sentry', weapon: 'fist' }, { x: base.x - 7, y: base.y }); g.hp = 1e5
  expect(hits(run(v, 20, [{ t: 'order', units: [g.id], order: { t: 'attack', target: -2 } }]), -2)).toHaveLength(2)
})

test('추적포는 다른 아군이 2초 안에 때린 적에게 40% 더 아프다', () => {
  const shot = (mate: string | null, body = 'porter') => { const w = field(); mine(w, 'biped', body, 'tracker', 12); const t = foe(w, 20); t.stats.armor = 0; if (mate) mine(w, 'biped', 'sentry', mate, 15); w.units[0].stats.sight = 20; w.units[0].cooldown = 1; return run(w, 60).flatMap(e => (e.t === 'hit' && e.weapon === 'tracker' ? [e] : []))[0] }
  const solo = shot(null), pair = shot('rapid'); expect(solo.assist).toBe(false); expect(pair.assist).toBe(true); expect(pair.amount).toBeCloseTo(solo.amount * 1.4)
  expect(shot(null, 'herald').assist).toBe(false) // 전령의 표식은 관계없다
})

test('파동포는 2초마다 적을 밀고, 바위에 부딪힌 적은 다치고 멈춘다', () => {
  const w = field(), u = mine(w, 'biped', 'can', 'wave', 15), t = foe(w, 17); const ev = run(w, 20); expect(t.pos.x).toBeCloseTo(17 + TRAITS.wavePush, 1); expect(ev.some(e => e.t === 'leg' && e.act === 'slam')).toBe(false); expect(u.waveReady).toBeGreaterThan(w.time)
  // 오른쪽이 바위인 빈자리를 찾는다
  const m = w.map; let at: Vec | null = null
  for (let y = 2; y < m.height - 2 && !at; y += 0.5) for (let x = 6; x < m.width - 2 && !at; x += 0.5) if (isBlocked(m, x + 0.6, y) && [0, 1, 2, 3].every(d => !isBlocked(m, x - d, y)) && m.bases.every(b => dist(b, { x, y }) > 9)) at = { x, y }
  const v = field(), p = mine(v, 'biped', 'can', 'wave', at!.x - 2.5, at!.y), k = foe(v, at!.x, at!.y); k.stats.armor = 0; p.hp = 1e5
  const hit = run(v, 6); expect(hit.some(e => e.t === 'leg' && e.act === 'slam' && e.id === k.id)).toBe(true); expect(hits(hit, k.id)).toContain(TRAITS.slamDamage); expect(k.stunnedUntil - v.time).toBeGreaterThan(TRAITS.slamStun - 6 * TICK)
})

test('황소는 5칸 안의 적이 먼저 노리지만, 직접 찍은 표적은 바뀌지 않는다', () => {
  const set = () => { const w = field(), u = put(w, 1, LIGHT, { x: 20, y: Y }), near = mine(w, 'biped', 'herald', 'twin', 18.5), bull = mine(w, 'biped', 'bull', 'saw', 16); for (const x of [near, bull]) { x.cooldown = 1e6; x.hp = 1e5 } u.weapon = 'rapid'; return { w, u, near, bull } }
  const a = set(), ev = run(a.w, 45); expect(ev.find(e => e.t === 'shot' && e.by === a.u.id)).toMatchObject({ target: a.bull.id }); expect(ev.some(e => e.t === 'body' && e.act === 'taunt')).toBe(true)
  const b = set(); step(b.w, [[], [{ t: 'order', units: [b.u.id], order: { t: 'attack', target: b.near.id } }]]); expect(b.u.aimAt).toBe(b.near.id)
  const c = set(); c.bull.pos.x = 14; run(c.w, 5); expect(c.u.aimAt).toBe(c.near.id)
})

test('몸통 설명에 조합의 숫자가 들어간다', () => {
  const note = (leg: string, body: string, weapon: string) => { const r = assemble({ leg, body, weapon }); return r.ok ? bodyNote(body, r.stats) : '' }
  expect(note('hopper', 'can', 'popgun')).toContain('48와트'); expect(note('hopper', 'raccoon', 'scythe')).toContain('140'); expect(note('biped', 'bull', 'saw')).toContain('5칸')
})

test('컴퓨터는 어려움부터, 버티기는 뒤쪽 공격에서 새 부품을 쓰고 보통까지의 덱에는 없다', () => {
  const fresh = ['marksman', 'harpoon', ...UNLOCK_ORDER.slice(-9)], uses = (b: Build | null) => !!b && [b.leg, b.body, b.weapon].some(id => fresh.includes(id))
  for (const e of Object.values(ENEMIES)) {
    expect(e.deck.some(uses), e.name).toBe(false); expect(e.sky.deck.some(uses), e.name).toBe(false)
    expect(e.hard.cycle.some(s => uses(e.hard.deck[s])), e.name).toBe(true)
  }
  for (const id of fresh) expect(WAVE_POOL.some(b => b.body === id || b.weapon === id), id).toBe(true)
})
