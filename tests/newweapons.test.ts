import { expect, test } from 'vitest'
import { TRAITS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { assemble } from '../src/sim/assembly.ts'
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
  expect(once('lance', 5, HEAVY)).toBeCloseTo(lance.attack + 24 * TRAITS.crack)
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
test('충격망치는 둘레의 적 지상 유닛을 멈추고, 풀린 뒤 3초 동안은 다시 멈추지 않는다', () => {
  const w = field(), a = shooter(w, 'hammer'), b = foe(w, { x: 18.5, y: 12.5 }), near = foe(w, { x: 19.3, y: 12.5 }), far = foe(w, { x: 20.5, y: 12.5 }), fly = foe(w, { x: 18.5, y: 13 }, FLY)
  const big = foe(w, { x: 18.5, y: 11.6 }); big.boss = true
  b.cooldown = 0; run(w, 1) // 맞는 틱에는 함께 쏜다
  expect(lost(b)).toBeGreaterThan(0); expect(lost(near)).toBe(0)
  for (const u of [b, near]) expect(u.stunnedUntil).toBeCloseTo(w.time + TRAITS.stun)
  for (const u of [far, fly, big]) expect(u.stunnedUntil).toBe(0)
  b.cooldown = 0; near.cooldown = 0; a.cooldown = 1e6
  const x = near.pos.x
  step(w, [[], go(near, 28)]); expect(w.events.filter(e => e.t === 'shot')).toHaveLength(0)
  run(w, 9); expect(near.pos.x).toBeCloseTo(x)
  run(w, 10); expect(near.pos.x).toBeGreaterThan(x + 0.3)
  near.order = { t: 'idle' }; near.path = []; b.pos = { x: 18.5, y: 12.5 }; a.cooldown = 0
  const until = b.stunnedUntil; run(w, 1)
  expect(b.stunnedUntil).toBe(until)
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
