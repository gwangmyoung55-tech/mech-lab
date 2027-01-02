import { expect, test } from 'vitest'
import { TRAITS, UNLOCK_ORDER, WEAPONS, BODIES, LEGS } from '../src/data/parts.ts'
import { assemble } from '../src/sim/assembly.ts'
import { ENEMIES } from '../src/data/enemies.ts'
import { WAVE_POOL } from '../src/sim/survival.ts'
import { createWorld, step, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, put } from './helpers.ts'

const BODY = { arm: 'shield', shoulder: 'porter', tower: 'watchtower' }
const on = (weapon: string, leg = 'track') => ({ leg, body: BODY[WEAPONS[weapon].mount], weapon })
const HEAVY = { leg: 'track', body: 'shield', weapon: 'drill' }, LIGHT = { leg: 'hopper', body: 'herald', weapon: 'twin' }, FLY = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [[], []]); out.push(...w.events) } return out }
const shooter = (w: World, weapon: string, leg?: string): Unit => { const u = put(w, 0, on(weapon, leg), { x: 17, y: 12.5 }); u.cooldown = 0; u.dashReady = Infinity; return u }
const foe = (w: World, at: Vec, b = LIGHT): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; u.dashReady = Infinity; return u }
const { shotgun, lance, leech, burst } = WEAPONS
const lost = (u: Unit) => 1e5 - u.hp
/** 한 번 쏜 피해 */
const once = (weapon: string, d: number, b = LIGHT): number => { const w = field(), a = shooter(w, weapon), t = foe(w, { x: 17 + d, y: 12.5 }, b); run(w, 1); a.cooldown = 1e6; run(w, 12); return lost(t) }

test('무기마다 어울리는 몸통에 조립할 수 있고, 처음부터 가졌거나 해금할 수 있다', () => {
  for (const id in WEAPONS) expect(assemble(on(id, 'crab')).ok, id).toBe(true)
  expect(new Set(UNLOCK_ORDER).size).toBe(UNLOCK_ORDER.length)
})
test('산탄포는 2칸 안에서 가장 아프고 멀수록 약해진다', () => {
  expect(once('shotgun', 2)).toBeCloseTo(shotgun.attack)
  expect(once('shotgun', 3.5)).toBeCloseTo(shotgun.attack * (1 + TRAITS.shotLeast) / 2)
  expect(once('shotgun', 5)).toBeCloseTo(shotgun.attack * TRAITS.shotLeast)
})
test('철갑포는 방어가 높은 적에게 더 아프다', () => {
  expect(once('lance', 5)).toBeCloseTo(lance.attack)
  expect(once('lance', 5, HEAVY)).toBeCloseTo(lance.attack + (LEGS.track.armor + BODIES.shield.armor) * TRAITS.crack)
})
test('흡수포는 유닛에게 준 피해의 일부만큼 회복하고, 기지를 쏘면 회복하지 않는다', () => {
  const w = field(), a = shooter(w, 'leech'); foe(w, { x: 21, y: 12.5 }); a.hp = 100
  run(w, 1)
  expect(a.hp).toBeCloseTo(100 + leech.attack * TRAITS.leech)
  a.hp = a.stats.hp; a.cooldown = 0; run(w, 1)
  expect(a.hp).toBe(a.stats.hp)
  const v = field(), b = put(v, 0, on('leech'), { x: v.map.bases[1].x - 6, y: v.map.bases[1].y }); b.cooldown = 0; b.hp = 100; v.players[1].baseCooldown = 1e6
  const hp = v.players[1].baseHp; run(v, 1)
  expect(v.players[1].baseHp).toBeLessThan(hp); expect(b.hp).toBe(100)
})
test('파편포는 공중과 지상의 적을 한꺼번에 터뜨린다', () => {
  const w = field(), a = shooter(w, 'burst', 'biped'), fly = foe(w, { x: 22, y: 12.5 }, FLY), ground = foe(w, { x: 22.6, y: 12.5 }), far = foe(w, { x: 24.5, y: 12.5 })
  a.order = { t: 'attack', target: fly.id }
  run(w, 1); a.cooldown = 1e6; run(w, 12)
  expect(lost(fly)).toBeCloseTo(burst.attack); expect(lost(ground)).toBeGreaterThan(burst.attack * 0.6); expect(lost(far)).toBe(0)
})

const go = (u: Unit, x: number, y = 12.5) => [{ t: 'order' as const, units: [u.id], order: { t: 'move' as const, to: { x, y } } }]
test('충격망치의 충격파는 앞쪽 부채꼴의 지상 적을 모두 때리고, 멀수록 약해진다', () => {
  const w = field(), a = shooter(w, 'hammer'), { x, y } = a.pos
  const near = foe(w, { x: x + 1, y }), back = foe(w, { x: x + 2.8, y }), side = foe(w, { x: x + 1.5, y: y + 1 })
  const out = foe(w, { x: x + 0.4, y: y + 2 }), far = foe(w, { x: x + 3.5, y }), behind = foe(w, { x: x - 1.5, y }), fly = foe(w, { x: x + 1.5, y: y - 0.5 }, FLY)
  run(w, 1)
  expect(lost(near)).toBeGreaterThan(lost(side)); expect(lost(side)).toBeGreaterThan(lost(back)); expect(lost(back)).toBeGreaterThan(0)
  for (const u of [out, far, behind, fly]) expect(lost(u)).toBe(0)
  for (const u of [near, side, back]) expect(u.stunnedUntil).toBe(0)
})
test('사거리 부품을 달면 충격파도 멀리 간다', () => {
  const w = field(), a = shooter(w, 'hammer'), { x, y } = a.pos, near = foe(w, { x: x + 1, y }), far = foe(w, { x: x + 3.7, y })
  a.stats = { ...a.stats, range: a.stats.range + 1 }; run(w, 1)
  expect(lost(near)).toBeGreaterThan(0); expect(lost(far)).toBeGreaterThan(0)
})
test('교란포에 맞으면 다음 공격이 늦어지고, 겹쳐 맞아도 더 늦어지지 않는다', () => {
  const w = field(), a = shooter(w, 'jammer'), a2 = shooter(w, 'jammer'), b = foe(w, { x: 22, y: 12.5 }); a2.pos.y = 14
  run(w, 1); a.cooldown = a2.cooldown = 1e6
  b.cooldown = 10; run(w, 20)
  expect(b.cooldown).toBeCloseTo(10 - 1 / (1 + TRAITS.jam))
  run(w, 32); b.cooldown = 10; run(w, 20)
  expect(b.cooldown).toBeCloseTo(9)
})
test('냉각포는 터진 둘레의 적을 공중까지 느리게 하고, 큰 유닛은 느려지지 않는다', () => {
  const walkFar = (chill: boolean, boss = false): number => {
    const w = field(), a = shooter(w, 'frost', 'biped'), b = foe(w, { x: 22, y: 12.5 }), c = foe(w, { x: 22, y: 13.8 }, FLY); b.boss = c.boss = boss
    if (!chill) a.cooldown = 1e6
    a.order = { t: 'attack', target: b.id }
    run(w, 1); a.cooldown = 1e6; run(w, 9)
    const x = c.pos.x; step(w, [[], go(c, 40)]); run(w, 20)
    return c.pos.x - x
  }
  expect(walkFar(true)).toBeCloseTo(walkFar(false) * (1 - TRAITS.chill))
  expect(walkFar(true, true)).toBeCloseTo(walkFar(false))
})
test('화염방사기는 앞쪽 부채꼴의 지상 적을 모두 태우고, 맞은 적은 2초 더 탄다', () => {
  const w = field(), a = shooter(w, 'flame'), b = foe(w, { x: 19, y: 12.5 }), c = foe(w, { x: 19.8, y: 13.3 }), side = foe(w, { x: 17.5, y: 15 }), fly = foe(w, { x: 19, y: 12 }, FLY)
  a.order = { t: 'attack', target: b.id }
  run(w, 1); a.cooldown = 1e6
  expect(lost(b)).toBeGreaterThan(0); expect(lost(c)).toBeGreaterThan(0); expect(lost(side)).toBe(0); expect(lost(fly)).toBe(0)
  const hit = lost(b), slot = w.players[0].tally.dealtBySlot[0]; run(w, 60)
  expect(lost(b) - hit).toBeCloseTo(TRAITS.scorchDps * TRAITS.scorchTime, 0)
  expect(w.players[0].tally.dealtBySlot[0] - slot).toBeGreaterThan(20)
})

test('광선포는 같은 적을 쏠수록 3초에 걸쳐 세지고, 표적을 바꾸면 처음부터 센다', () => {
  const w = field(), a = shooter(w, 'beam'), b = foe(w, { x: 21, y: 12.5 }), c = foe(w, { x: 22, y: 13.5 })
  a.order = { t: 'attack', target: b.id }
  run(w, 1); expect(lost(b)).toBeCloseTo(WEAPONS.beam.attack)
  run(w, 65); const before = lost(b); a.cooldown = 0; run(w, 1)
  expect(lost(b) - before).toBeCloseTo(WEAPONS.beam.attack * TRAITS.focus)
  a.order = { t: 'attack', target: c.id }; a.cooldown = 0; run(w, 1)
  expect(lost(c)).toBeCloseTo(WEAPONS.beam.attack)
})
test('로켓다발은 세 발이 쏜 자리 둘레에 흩어져 떨어지고 움직이는 적을 쫓지 않는다', () => {
  const w = field(), a = shooter(w, 'rockets'), b = foe(w, { x: 23, y: 12.5 })
  const [s] = run(w, 1).filter(e => e.t === 'shot'); a.cooldown = 1e6
  expect(s.aims).toHaveLength(3)
  for (const x of s.aims) expect(Math.hypot(x.to.x - 23, x.to.y - 12.5)).toBeLessThanOrEqual(TRAITS.scatter + 1e-9)
  expect(new Set(s.aims.map(x => x.to.x)).size).toBe(3)
  b.pos = { x: 23, y: 20 }; run(w, 30)
  expect(lost(b)).toBe(0); expect(w.shells).toHaveLength(0)
  const v = field(), d = shooter(v, 'rockets'), t = foe(v, { x: 23, y: 12.5 }); run(v, 1); d.cooldown = 1e6; run(v, 30)
  expect(lost(t)).toBeGreaterThan(WEAPONS.rockets.attack)
})
test('로켓다발과 공성포는 상대 기지도 부순다', () => {
  for (const id of ['rockets', 'siege']) {
    const v = field(), base = v.map.bases[1], b = put(v, 0, on(id, 'crab'), { x: base.x - 9, y: base.y }); b.cooldown = 0; v.players[1].baseCooldown = 1e6
    put(v, 0, { leg: 'hopper', body: 'herald', weapon: 'flak' }, { x: base.x - 8, y: base.y + 2 }) // 비춰 줄 유닛
    const hp = v.players[1].baseHp; run(v, 1); b.cooldown = 1e6; run(v, 40)
    expect(hp - v.players[1].baseHp, id).toBeGreaterThan(WEAPONS[id].attack * 0.8)
  }
})
test('공성포는 떨어질 자리를 먼저 알리고, 비켜선 적은 다치지 않는다', () => {
  const w = field(), a = shooter(w, 'siege', 'crab'), b = foe(w, { x: 27, y: 12.5 }), c = foe(w, { x: 28.5, y: 12.5 })
  put(w, 0, LIGHT, { x: 22, y: 10 }).cooldown = 1e6
  a.order = { t: 'attack', target: b.id }
  const warn = run(w, 1).filter(e => e.t === 'warn'); a.cooldown = 1e6
  expect(warn).toHaveLength(1); expect(warn[0].pos).toEqual({ x: 27, y: 12.5 }); expect(warn[0].time).toBeCloseTo(TRAITS.siegeFall)
  run(w, 20); expect(lost(b)).toBe(0)
  b.pos = { x: 27, y: 16 }; run(w, 15)
  expect(lost(b)).toBe(0); expect(lost(c)).toBeGreaterThan(100)
})
test('방벽탑은 둘레 아군에게 보호막을 씌우고, 보호막은 피해를 먼저 막다가 6초 뒤 사라진다', () => {
  const w = field(), a = shooter(w, 'aegis', 'crab'), mate = put(w, 0, HEAVY, { x: 19, y: 12.5 }), far = put(w, 0, LIGHT, { x: 24, y: 12.5 }), bad = foe(w, { x: 18, y: 14 })
  for (const u of [mate, far]) u.cooldown = 1e6
  const ev = run(w, 1)
  expect(ev.some(e => e.t === 'ward' && e.id === a.id)).toBe(true); expect(ev.some(e => e.t === 'shot')).toBe(false)
  expect(mate.ward).toBe(TRAITS.ward); expect(far.ward).toBe(0); expect(bad.ward).toBe(0)
  const v = field(), t = put(v, 0, LIGHT, { x: 21, y: 12.5 }), gun = put(v, 1, on('lance'), { x: 17, y: 12.5 }); t.cooldown = 1e6; gun.cooldown = 0; gun.dashReady = Infinity
  t.ward = 20; t.wardUntil = v.time + 6; run(v, 1)
  expect(t.ward).toBe(0); expect(t.hp).toBeCloseTo(t.stats.hp - (WEAPONS.lance.attack - 20))
  a.cooldown = 1e6; run(w, 121)
  expect(mate.ward).toBe(0)
})
test('방벽탑은 혼자면 보호막을 아끼고, 공격 이동할 때 앞장서지 않는다', () => {
  const w = field(), a = shooter(w, 'aegis', 'biped')
  expect(run(w, 5).some(e => e.t === 'ward')).toBe(false)
  const mate = put(w, 0, on('mortar', 'crab'), { x: 15, y: 12.5 })
  step(w, [[{ t: 'order', units: [a.id, mate.id], order: { t: 'attackMove', to: { x: 30, y: 12.5 } } }], []])
  run(w, 80)
  expect(mate.pos.x).toBeGreaterThan(17); expect(a.pos.x).toBeLessThanOrEqual(mate.pos.x + 0.2)
})

const NEW = ['shotgun', 'lance', 'flame', 'hammer', 'leech', 'jammer', 'beam', 'rockets', 'burst', 'frost', 'siege', 'aegis']
test('새 무기는 어려움부터 상대가 쓰고, 보통까지의 덱과 버티기 초반에는 나오지 않는다', () => {
  for (const e of Object.values(ENEMIES)) {
    expect(e.deck.some(b => b && NEW.includes(b.weapon)), e.name).toBe(false)
    const used = e.hard.deck.flatMap((b, i) => (b && NEW.includes(b.weapon) ? [i] : []))
    expect(used.length, e.name).toBeGreaterThanOrEqual(1)
    expect(e.hard.cycle.some(s => used.includes(s)), e.name).toBe(true)
  }
})
test('버티기 후반에는 새 무기 열두 종이 모두 나올 수 있다', () => {
  for (const id of NEW) expect(WAVE_POOL.some(b => b.weapon === id), id).toBe(true)
})
