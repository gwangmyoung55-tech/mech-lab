import { expect, test } from 'vitest'
import { WEAPONS, TRAITS } from '../src/data/parts.ts'
import { heatOf } from '../src/sim/combat.ts'
import { createWorld, step, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, put } from './helpers.ts'

const on = (weapon: string, leg = 'biped') => ({ leg, body: { drill: 'sentry', rapid: 'sentry', twin: 'herald', flak: 'herald' }[weapon] ?? 'watchtower', weapon })
const DUMMY = { leg: 'track', body: 'shield', weapon: 'drill' }, FLY = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [[], []]); out.push(...w.events) } return out }
const shooter = (w: World, weapon: string): Unit => { const u = put(w, 0, on(weapon), { x: 17, y: 12.5 }); u.cooldown = 0; return u }
const foe = (w: World, at: Vec, b = DUMMY): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const lost = (u: Unit) => 1e5 - u.hp
const shots = (ev: SimEvent[]) => ev.filter(e => e.t === 'shot')

test('드릴에 맞은 유닛은 1초 동안 못 움직인다', () => {
  const w = field(), a = shooter(w, 'drill'), b = foe(w, { x: 18.5, y: 12.5 })
  run(w, 1); a.cooldown = 1e6
  const go = [{ t: 'order' as const, units: [b.id], order: { t: 'move' as const, to: { x: 28, y: 12.5 } } }], x = b.pos.x
  step(w, [[], go]); run(w, 17)
  expect(b.pos.x).toBeCloseTo(x)
  run(w, 10)
  expect(b.pos.x).toBeGreaterThan(x + 0.3)
})
test('붙잡혀도 쏠 수 있고, 큰 유닛은 붙잡히지 않으며, 소환하면 풀린다', () => {
  const w = field(); shooter(w, 'drill')
  const b = foe(w, { x: 18.5, y: 12.5 }); b.cooldown = 0
  expect(shots(run(w, 1))).toHaveLength(2)
  run(w, 1)
  expect(b.heldUntil).toBeGreaterThan(w.time)
  step(w, [[], [{ t: 'skill', skill: 'recall', at: b.pos }]])
  expect(b.heldUntil).toBe(0)
  const v = field(); shooter(v, 'drill')
  const big = foe(v, { x: 18.5, y: 12.5 }); big.boss = true
  run(v, 2)
  expect(big.heldUntil).toBe(0)
})
test('속사포는 쏠수록 빨라지고 쉬면 처음으로 돌아간다', () => {
  const w = field(), a = shooter(w, 'rapid'), b = foe(w, { x: 21, y: 12.5 }), count = (n: number) => shots(run(w, n)).length
  expect(count(20)).toBe(2)
  run(w, 80)
  expect(heatOf(w, a)).toBeGreaterThan(0.6)
  expect(count(60)).toBe(10)
  b.pos = { x: 40, y: 12.5 }; run(w, 25)
  expect(heatOf(w, a)).toBe(0)
  b.pos = { x: 21, y: 12.5 }
  expect(count(20)).toBe(2)
})
test('쌍발포는 적이 둘이면 나눠 쏘고 하나면 함께 쏜다', () => {
  const w = field(), a = shooter(w, 'twin'), b = foe(w, { x: 21, y: 12.5 }, FLY)
  const [one] = shots(run(w, 1)), full = lost(b)
  expect(one.aims).toHaveLength(1); expect(full).toBe(WEAPONS.twin.attack)
  const c = foe(w, { x: 20, y: 15 }, FLY); a.cooldown = 0
  const both = shots(run(w, 1))
  expect(both).toHaveLength(1); expect(both[0].aims.map(x => x.target).sort()).toEqual([b.id, c.id])
  expect(lost(b) - full).toBeCloseTo(WEAPONS.twin.attack * TRAITS.split); expect(lost(c)).toBeCloseTo(WEAPONS.twin.attack * TRAITS.split)
})
test('쌍발포는 공격 명령을 내린 적을 한 포가 반드시 쏘고, 남는 포는 유닛이 없을 때만 기지를 쏜다', () => {
  const w = field(), a = shooter(w, 'twin'), list = [20, 21, 22].map(x => foe(w, { x, y: 12.5 }, FLY))
  a.order = { t: 'attack', target: list[2].id }
  expect(shots(run(w, 1))[0].aims.map(x => x.target)).toEqual([list[2].id, list[0].id])
  const v = field(), s = put(v, 0, on('twin'), { x: 38, y: 16 }), near = foe(v, { x: 38, y: 13 }, FLY); s.cooldown = 0
  expect(shots(run(v, 1)).find(e => e.by === s.id)!.aims.map(x => x.target)).toEqual([near.id, -2])
})
test('대공미사일 네 발은 공중의 적에게 나뉘고, 혼자면 모두 맞는다', () => {
  const w = field(), a = shooter(w, 'flak'), b = foe(w, { x: 22, y: 12.5 }, FLY)
  run(w, 1); a.cooldown = 1e6; run(w, 16)
  expect(lost(b)).toBeCloseTo(48)
  const c = foe(w, { x: 22, y: 14 }, FLY); a.cooldown = 0
  expect(shots(run(w, 1))[0].aims).toHaveLength(4)
  a.cooldown = 1e6; run(w, 16)
  expect(lost(b)).toBeCloseTo(72); expect(lost(c)).toBeCloseTo(24)
})
test('날아가던 미사일은 표적이 사라지면 3칸 안의 다른 적을 쫓는다', () => {
  for (const [y, hurt] of [[14.5, true], [17, false]] as const) {
    const w = field(), a = shooter(w, 'flak'), b = foe(w, { x: 22, y: 12.5 }, FLY)
    run(w, 1); a.cooldown = 1e6
    const c = foe(w, { x: 22, y }, FLY)
    w.units = w.units.filter(u => u !== b); run(w, 16)
    expect(lost(c) > 0).toBe(hurt); expect(w.shells).toHaveLength(0)
  }
})
test('저격포는 표적 뒤 한 줄을 60%로 꿰뚫고, 앞이나 옆이나 다른 층은 놔둔다', () => {
  const w = field(), a = shooter(w, 'sniper'), light = { leg: 'hopper', body: 'herald', weapon: 'twin' }
  const b = foe(w, { x: 22, y: 12.5 }, light), behind = foe(w, { x: 25, y: 12.8 }, light), side = foe(w, { x: 24, y: 13.5 }, light)
  const front = foe(w, { x: 20, y: 12.5 }, light), fly = foe(w, { x: 24, y: 12.5 }, FLY), far = foe(w, { x: 30.6, y: 12.5 }, light)
  a.order = { t: 'attack', target: b.id }
  run(w, 1)
  expect(lost(b)).toBeCloseTo(WEAPONS.sniper.attack); expect(lost(behind)).toBeCloseTo(WEAPONS.sniper.attack * TRAITS.lineDamage)
  for (const u of [side, front, fly, far]) expect(lost(u)).toBe(0)
})
test('박격포가 떨어진 자리는 3초 동안 적만 태우고 겹쳐도 한 번만 탄다', () => {
  const w = field(), a = shooter(w, 'mortar'), b = foe(w, { x: 23, y: 12.5 })
  const mate = put(w, 0, on('drill'), { x: 23, y: 13.4 }); mate.cooldown = 1e6
  run(w, 1); a.cooldown = 1e6; run(w, 8)
  expect(w.fires).toHaveLength(1)
  const direct = lost(b), hp = mate.hp
  w.fires.push({ ...w.fires[0] }); w.units = w.units.filter(u => u !== a)
  const burned = w.players[0].tally.dealtBySlot[0], ev = run(w, 70)
  const left = TRAITS.fireDps * (TRAITS.fireTime - 0.05) // 떨어진 순간에 이미 한 틱이 탔다
  expect(lost(b) - direct).toBeCloseTo(left)
  expect(w.players[0].tally.dealtBySlot[0] - burned).toBeCloseTo(left)
  expect(mate.hp).toBe(hp); expect(w.fires).toHaveLength(0)
  expect(ev.filter(e => e.t === 'hit')).toHaveLength(0)
})
