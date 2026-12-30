import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import * as THREE from 'three'
import { BODIES, LEGS, PARTS, STARTING_PARTS, SUPPORTS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { defaultSave, loadSave } from '../src/progress.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { buildMech } from '../src/render/mech.ts'
import { clearPartModels, setPartModel } from '../src/render/models.ts'
import { compare } from '../src/ui/compare.ts'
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
test('질주기는 빨라지고 튼튼해지는 대신 느리게 쏜다', () => {
  const { a, b } = diff('dash')
  expect(b.speed).toBe(a.speed + 20); expect(b.hp).toBe(a.hp + 60); expect(b.interval).toBeCloseTo(a.interval * 1.04)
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
test('장사가 보조 부품 둘을 달면 장단점이 모두 더해진다', () => {
  const a = stats(CRAB), b = stats({ ...CRAB, support: 'dash', support2: 'overheat' })
  expect(b.speed).toBe(a.speed + 5); expect(b.interval).toBeCloseTo(a.interval * 0.84)
  for (const leg in LEGS) for (const weapon of ['twin', 'flak']) for (const support in SUPPORTS) for (const support2 in SUPPORTS) {
    const r = assemble({ leg, body: 'porter', weapon, support, support2 })
    if (r.ok) for (const k of ['hp', 'speed', 'interval', 'watt'] as const) expect(r.stats[k]).toBeGreaterThan(0)
  }
})
test('과열기는 속사포가 가장 빨라진 때의 간격도 줄인다', () => {
  expect(stats({ leg: 'crab', body: 'sentry', weapon: 'rapid', support: 'overheat' }).fastest).toBeCloseTo(0.3 * 0.8)
})
test('포탑으로 남은 망루는 수리통으로 회복하지 않는다', () => {
  const w = world(), u = put(w, 0, { leg: 'crab', body: 'watchtower', weapon: 'mortar', support: 'repair' }, { x: 10, y: 16 })
  u.hp = 0; run(w, 1); const left = u.hp; run(w, 40); expect(u.hp).toBe(left)
})
test('새 보조 부품은 처음 부품들 뒤에 열리고, 모든 부품을 얻을 수 있다', () => {
  expect(UNLOCK_ORDER.findIndex(id => NEW.includes(id))).toBeGreaterThan(UNLOCK_ORDER.indexOf('beetle'))
  for (const id in SUPPORTS) expect([...STARTING_PARTS, ...UNLOCK_ORDER]).toContain(id)
  expect(new Set([...STARTING_PARTS, ...UNLOCK_ORDER]).size).toBe(Object.values(PARTS).reduce((n, t) => n + Object.keys(t).length, 0))
})
test('부품을 다 모은 옛 저장도 이기면 새 부품이 열린다', () => {
  const old = { ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.slice(0, 10)], stars: { air: ['normal'], sniper: [], swarm: [] } }
  const s = loadSave({ getItem: () => JSON.stringify(old) } as unknown as Storage)
  expect(s.owned).toHaveLength(22)
})
test('직접 만든 3D 모델은 새 보조 부품 자리에도 붙는다', () => {
  for (const id in SUPPORTS) {
    setPartModel(id, new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1))))
    let n = 0
    buildMech({ ...CRAB, support: id }, 0).traverse(o => { if (o.name === 'model') n++ })
    expect(n).toBeGreaterThan(0)
    clearPartModels()
  }
})
test('부품을 바꿔 볼 때 공격 간격은 소수 둘째 자리까지만 차이가 난다', () => {
  const row = compare({ leg: 'crab', body: 'watchtower', weapon: 'sniper' }, { leg: 'crab', body: 'watchtower', weapon: 'sniper', support: 'overheat' }).find(r => r.key === 'interval')!
  expect(row).toMatchObject({ delta: -0.56, good: true })
})
test('모든 부품에 SF 모델 파일이 있고, 진영색과 빛나는 부분이 들어 있다', () => {
  for (const id of [...STARTING_PARTS, ...UNLOCK_ORDER]) {
    const f = new URL(`../src/models/${id}.glb`, import.meta.url)
    expect(existsSync(f), id).toBe(true)
    if (!NEW.includes(id)) continue
    const b = readFileSync(f), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { materials: { name: string; emissiveFactor?: number[] }[] }
    expect(j.materials.some(m => m.name === 'team'), id).toBe(true)
    expect(j.materials.some(m => m.emissiveFactor?.some(v => v > 0)), id).toBe(true)
    expect(b.length, id).toBeLessThan(80_000)
  }
})
test('모든 무기, 몸통, 다리에 고유색과 진영색이 함께 있다', () => {
  for (const id in { ...WEAPONS, ...BODIES, ...LEGS }) {
    const b = readFileSync(new URL(`../src/models/${id}.glb`, import.meta.url)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { materials: { name: string }[] }
    expect(j.materials.map(m => m.name), id).toEqual(expect.arrayContaining(['team', 'paint']))
    if (id in WEAPONS) expect(b.length, id).toBeLessThan(100_000)
  }
})
