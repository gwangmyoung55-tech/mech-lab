import { expect, test } from 'vitest'
import { BODIES, LEGS, STARTING_PARTS, SUPPORTS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { put, run, world } from './helpers.ts'

const CRAB: Build = { leg: 'crab', body: 'porter', weapon: 'twin' }
const stats = (b: Build) => { const r = assemble(b); if (!r.ok) throw new Error(r.errors.join()); return r.stats }
const NEW = ['repair', 'fin', 'dash', 'overheat', 'barrel', 'kit']
/** 표에 적힌 값만큼 정확히 바뀌는지 본다. */
const diff = (support: string) => {
  const a = stats(CRAB), b = stats({ ...CRAB, support }), s = SUPPORTS[support]
  expect(b.weight - a.weight).toBe(s.weight); expect(b.watt - a.watt).toBe(s.watt)
  return { a, b, s }
}

test('방어핀은 방어를 올린다', () => {
  const { a, b } = diff('fin')
  expect(b.armor).toBeGreaterThan(a.armor)
  expect({ ...b, armor: a.armor, weight: a.weight, watt: a.watt }).toEqual(a)
})
test('질주기는 빨라지는 대신 느리게 쏜다', () => {
  const { a, b } = diff('dash')
  expect(b.speed).toBeGreaterThan(a.speed); expect(b.interval).toBeGreaterThan(a.interval)
})
test('과열기는 빨리 쏘는 대신 느려진다', () => {
  const { a, b } = diff('overheat')
  expect(b.interval).toBeLessThan(a.interval); expect(b.speed).toBeLessThan(a.speed)
})
test('긴 포신은 멀리 쏘는 대신 약해진다', () => {
  const { a, b } = diff('barrel')
  expect(b.range).toBeGreaterThan(a.range); expect(b.minRange).toBe(a.minRange); expect(b.hp).toBeLessThan(a.hp)
})
test('만능키트는 네 가지를 조금씩 올린다', () => {
  const { a, b } = diff('kit')
  for (const k of ['hp', 'attack', 'armor', 'speed'] as const) expect(b[k]).toBeGreaterThan(a[k])
})
test('수리통은 1초마다 정해진 비율만큼 회복하고 최대 체력을 넘지 않는다', () => {
  const { s } = diff('repair'), w = world(), u = put(w, 0, { ...CRAB, support: 'repair' }, { x: 10, y: 16 }), plain = put(w, 0, CRAB, { x: 12, y: 18 })
  u.hp = plain.hp = 100
  run(w, 100)
  expect(u.hp).toBeCloseTo(100 + u.stats.hp * s.regen! * 5)
  expect(plain.hp).toBe(100)
  u.hp = u.stats.hp - 0.01
  run(w, 20)
  expect(u.hp).toBe(u.stats.hp)
})
test('수리통이 부서진 유닛을 되살리지 않는다', () => {
  const w = world(), u = put(w, 0, { ...CRAB, support: 'repair' }, { x: 10, y: 16 })
  u.hp = 0
  run(w, 1)
  expect(w.units).toEqual([])
})
test('어떤 조합도 체력, 속도, 공격 간격이 0 이하가 되지 않는다', () => {
  for (const leg in LEGS) for (const body in BODIES) for (const weapon in WEAPONS) for (const support in SUPPORTS) {
    const r = assemble({ leg, body, weapon, support })
    if (r.ok) for (const k of ['hp', 'speed', 'interval', 'watt'] as const) expect(r.stats[k]).toBeGreaterThan(0)
  }
})
test('새 부품은 지금 순서 뒤에 열리고, 모든 보조 부품을 얻을 수 있다', () => {
  expect(UNLOCK_ORDER.slice(-6).sort()).toEqual([...NEW].sort())
  for (const id in SUPPORTS) expect([...STARTING_PARTS, ...UNLOCK_ORDER]).toContain(id)
  expect(new Set([...STARTING_PARTS, ...UNLOCK_ORDER]).size).toBe(28)
})
test('부품을 다 모은 옛 저장도 이기면 새 부품이 열린다', () => {
  const old = { ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.slice(0, 10)], stars: { air: ['normal'], sniper: [], swarm: [] } }
  const s = loadSave({ getItem: () => JSON.stringify(old) } as unknown as Storage)
  expect(s.owned).toHaveLength(22)
  expect(applyResult(s, { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, { winner: 0 }).unlocked).toEqual([UNLOCK_ORDER[10]])
})
