import { expect, test } from 'vitest'
import { createWorld, step, type SimEvent, type World } from '../src/sim/world.ts'
import { deck, put } from './helpers.ts'

const MORTAR = { leg: 'biped', body: 'watchtower', weapon: 'mortar' }
const SNIPER = { leg: 'biped', body: 'watchtower', weapon: 'sniper' }
const RAPID = { leg: 'biped', body: 'sentry', weapon: 'rapid' }
const DUMMY = { leg: 'track', body: 'shield', weapon: 'drill' }

const field = (): World => createWorld([deck(), deck()], 1)
/** n틱 진행하며 나온 이벤트를 모은다. */
const collect = (w: World, n: number): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [[], []]); out.push(...w.events) } return out }
const duel = (weapon: typeof MORTAR, gap = 6) => {
  const w = field(), a = put(w, 0, weapon, { x: 17, y: 12.5 }), b = put(w, 1, DUMMY, { x: 17 + gap, y: 12.5 })
  a.cooldown = 0; b.cooldown = 1e6
  return { w, a, b }
}

test('박격포탄은 쏘고 0.4초 뒤에 피해를 준다', () => {
  const { w, b } = duel(MORTAR), full = b.hp
  const shot = collect(w, 1).find(e => e.t === 'shot')
  expect(shot).toMatchObject({ weapon: 'mortar', flight: 0.4, target: b.id })
  collect(w, 7)
  expect(b.hp).toBe(full)
  const hit = collect(w, 1).find(e => e.t === 'hit')
  expect(b.hp).toBeLessThan(full)
  expect(hit).toMatchObject({ target: b.id, side: 1, weapon: 'mortar' })
  expect(w.shells).toHaveLength(0)
})
test('저격포는 바로 맞는다', () => {
  const { w, b } = duel(SNIPER), full = b.hp
  const ev = collect(w, 1)
  expect(b.hp).toBeLessThan(full)
  expect(ev.find(e => e.t === 'shot')).toMatchObject({ flight: 0 })
})
test('표적이 먼저 죽으면 마지막 위치 주변에만 떨어진다', () => {
  const { w, b } = duel(MORTAR)
  const near = put(w, 1, DUMMY, { x: 23, y: 13.5 }), far = put(w, 1, DUMMY, { x: 23, y: 17 })
  near.cooldown = far.cooldown = 1e6
  collect(w, 1)
  const shell = w.shells[0]
  w.units = w.units.filter(u => u.id !== shell.target)
  const left = [b, near].find(u => u.id !== shell.target)!, hp = left.hp, farHp = far.hp
  collect(w, 8)
  expect(left.hp).toBeLessThan(hp)
  expect(far.hp).toBe(farHp)
})
test('쏜 유닛이 사라져도 탄은 떨어진다', () => {
  const { w, a, b } = duel(MORTAR), full = b.hp
  collect(w, 1)
  w.units = w.units.filter(u => u !== a)
  collect(w, 8)
  expect(b.hp).toBeLessThan(full)
})
test('소환된 표적은 쫓아가지 않는다', () => {
  const { w, a, b } = duel(MORTAR), full = b.hp
  collect(w, 1)
  a.cooldown = 1e6
  b.pos = { x: 40, y: 16 }
  collect(w, 8)
  expect(b.hp).toBe(full)
})
test('걸어가는 표적은 따라가서 맞힌다', () => {
  const { w, a, b } = duel(MORTAR), full = b.hp
  collect(w, 1)
  a.cooldown = 1e6
  for (let i = 0; i < 8; i++) { b.pos = { x: b.pos.x + 0.2, y: b.pos.y }; step(w, [[], []]) }
  expect(b.hp).toBeLessThan(full)
})
test('방어에 막히면 튕긴다', () => {
  const weak = collect(duel(RAPID, 4).w, 1).find(e => e.t === 'hit'), strong = collect(duel(SNIPER).w, 1).find(e => e.t === 'hit')
  expect(weak).toMatchObject({ bounced: true })
  expect(strong).toMatchObject({ bounced: false })
})
test('파괴 알림에 유닛 번호와 값이 담긴다', () => {
  const { w, b } = duel(SNIPER)
  b.hp = 1
  expect(collect(w, 1).find(e => e.t === 'death')).toMatchObject({ id: b.id, watt: b.stats.watt })
})
test('와트는 1초에 20씩 차고 기지 체력은 4500이다', () => {
  const w = field(), before = w.players[0].watt
  expect(w.players[0].baseHp).toBe(4500)
  collect(w, 20)
  expect(w.players[0].watt - before).toBeCloseTo(20)
})
