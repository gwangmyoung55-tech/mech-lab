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
