import { expect, test } from 'vitest'
import { BASE_KINDS, BASE_PARTS, BASE_SHOP, baseStats, DEFAULT_BASE, rollBase, type BaseBuild } from '../src/data/baseParts.ts'
import { partName } from '../src/data/parts.ts'
import { defaultSave, loadSave, writeSave } from '../src/progress.ts'
import { buy, buyProblem, priceOf } from '../src/shop.ts'
import { createMatch } from '../src/sim/match.ts'
import type { Build } from '../src/sim/assembly.ts'
import { flyProblem } from '../src/sim/flight.ts'
import { baseId, baseSight, createWorld, maxBaseHp, mulberry32, spawnUnit, step, TICK, unitCap, wattMax, wattRate, type Unit, type World } from '../src/sim/world.ts'

const GROUND: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const world = (b: Partial<BaseBuild> = {}, foe: Partial<BaseBuild> = {}): World => createWorld([[GROUND], [GROUND]], 3, undefined, undefined, [{ ...DEFAULT_BASE, ...b }, { ...DEFAULT_BASE, ...foe }])
const run = (w: World, s: number): void => { for (let i = 0; i < s / TICK; i++) step(w, [[], []]) }
/** 기지 앞 d칸에 선, 움직이지도 쏘지도 않는 적 */
function dummy(w: World, d: number, air = false, off = 0): Unit {
  const b = w.map.bases[0], u = spawnUnit(w, 1, 0, GROUND, { x: b.x + b.face.x * (d + 2) - b.face.y * off, y: b.y + b.face.y * (d + 2) + b.face.x * off })!
  u.stats = { ...u.stats, hp: 1e6, speed: 0, air, attack: 0, armor: 0 }; u.hp = 1e6; u.quietUntil = Infinity
  return u
}
const lost = (u: Unit): number => 1e6 - u.hp

test('기본 부품만 단 기지는 원래 기지와 같고, 부품 이름은 유닛 부품과 겹치지 않는다', () => {
  const w = world()
  expect([maxBaseHp(w, 0), wattRate(w, 0), wattMax(w, 0), unitCap(w, 0), baseSight(w, 0)]).toEqual([4500, 20, 1000, w.rules.unitCap, 12])
  expect(w.players[0].kit.gun).toMatchObject({ attack: 20, interval: 0.5, range: 7, ground: true, air: true })
  const ids = BASE_KINDS.flatMap(([k]) => Object.keys(BASE_PARTS[k]))
  expect(new Set(ids).size).toBe(ids.length)
  for (const id of ids) expect(partName(id)).toBe(id)
  for (const id of BASE_SHOP) { expect(priceOf(id)).toBeGreaterThanOrEqual(100); expect(priceOf(id)).toBeLessThanOrEqual(200) }
})

test('본체와 이동 장치가 체력, 와트, 유닛 수를 바꾸고 서로 겹쳐진다', () => {
  expect(maxBaseHp(world({ hull: 'bastion', engine: 'anchor' }), 0)).toBeCloseTo(4500 * 1.25 * 1.15)
  expect(wattRate(world({ hull: 'factory' }), 0)).toBeCloseTo(20.8)
  expect(unitCap(world({ hull: 'carrier' }), 0)).toBe(unitCap(world(), 0) + 3)
  const w = world({ hull: 'battery' })
  run(w, 70)
  expect(w.players[0].watt).toBe(1500); expect(w.players[1].watt).toBe(1000)
  expect(baseStats({ ...DEFAULT_BASE, engine: 'anchor', gun: 'longgun' }).gun.range).toBe(13)
})

test('고정 닻은 날지 못하고, 고속 엔진은 두 배로 난다', () => {
  expect(flyProblem(world({ engine: 'anchor' }), 0)).toContain('고정 닻')
  const far = (engine: string): number => {
    const w = world({ engine }), b = w.map.bases[0], from = { x: b.x, y: b.y }
    let to = null
    for (let y = 2; y < w.map.height - 2 && !to; y++) for (let x = 2; x < w.map.width - 2 && !to; x++) if (Math.hypot(x - b.x, y - b.y) > 9) { step(w, [[{ t: 'fly', to: { x, y } }], []]); if (w.players[0].flight) to = { x, y } }
    run(w, 5)
    return Math.hypot(b.x - from.x, b.y - from.y)
  }
  expect(far('swift') / far('jet')).toBeCloseTo(2, 1)
})

test('박격포는 멀리 여럿을, 대공 미사일은 공중을 세게, 화염포는 가까이 모두 맞힌다', () => {
  const hurt = (gun: string, d: number, air = false): number[] => { const w = world({ gun }), us = [0, 0.8].map(off => dummy(w, d, air, off)); run(w, 6); return us.map(lost) }
  expect(Math.min(...hurt('howitzer', 9))).toBeGreaterThan(0)
  expect(hurt('howitzer', 5, true)).toEqual([0, 0])
  expect(hurt('cannons', 9)).toEqual([0, 0])
  const sum = (a: number[]): number => a[0] + a[1]
  expect(sum(hurt('flakpod', 5, true))).toBeGreaterThan(sum(hurt('cannons', 5, true)) * 1.3)
  expect(sum(hurt('flakpod', 5))).toBeLessThan(sum(hurt('cannons', 5)) * 0.7)
  expect(Math.min(...hurt('torch', 3))).toBeGreaterThan(0)
  expect(hurt('torch', 6)).toEqual([0, 0])
  expect(sum(hurt('longgun', 9.5))).toBeGreaterThan(0)
})

test('전격포에 맞은 적은 느려진다', () => {
  const w = world({ gun: 'tesla' }), u = dummy(w, 4)
  run(w, 1)
  expect(u.chilledUntil).toBeGreaterThan(w.time)
})

/** 적 하나가 기지를 쏘게 한다 */
const attacker = (w: World, d: number): Unit => { const u = dummy(w, d); u.stats = { ...u.stats, attack: 60, range: 8 }; u.quietUntil = 0; u.order = { t: 'attack', target: baseId(0) } as Unit['order']; return u }
test('방어막은 200을 막고 60초 뒤에 다시 찬다', () => {
  const w = world({ gear: 'barrier' }), u = attacker(w, 3)
  run(w, 1.5)
  expect(w.players[0].barrier).toBeLessThan(200); expect(w.players[0].baseHp).toBe(4500)
  run(w, 10)
  expect(w.players[0].barrier).toBe(0); expect(w.players[0].baseHp).toBeLessThan(4500)
  w.units = w.units.filter(x => x !== u)
  run(w, 50)
  expect(w.players[0].barrier).toBe(200)
})

test('수리 장치는 10초 동안 맞지 않아야 고치고 최대 체력을 넘지 않는다', () => {
  const w = world({ gear: 'mender' }), p = w.players[0]
  p.baseHp = 4480; p.struckAt[1] = 0
  run(w, 9.5); expect(p.baseHp).toBe(4480)
  run(w, 3); expect(p.baseHp).toBeGreaterThan(4485)
  run(w, 10); expect(p.baseHp).toBe(4500)
})

test('가시 요새는 가까이에서 때린 적만 다치게 한다', () => {
  const near = world({ hull: 'spikes', gun: 'howitzer' }), a = attacker(near, 1)
  run(near, 5); expect(lost(a)).toBeGreaterThan(0)
  const far = world({ hull: 'spikes', gun: 'torch' }), b = attacker(far, 7)
  run(far, 5); expect(far.players[0].baseHp).toBeLessThan(4500); expect(lost(b)).toBe(0)
})

test('쉬움의 상대는 기본 기지로, 어려움의 상대는 세 칸을 바꿔 나온다', () => {
  const changed = (level: 'easy' | 'hard'): number => { const { w } = createMatch({ mode: 'siege', level, rule: 'rich' }, [GROUND], 11, undefined, { ...DEFAULT_BASE, hull: 'spikes' }); expect(w.players[0].base.hull).toBe('spikes'); return BASE_KINDS.filter(([k]) => w.players[1].base[k] !== DEFAULT_BASE[k]).length }
  expect(changed('easy')).toBe(0); expect(changed('hard')).toBe(3)
  expect(rollBase(mulberry32(4), 4)).toEqual(rollBase(mulberry32(4), 4))
})

test('기지 부품을 사고 저장하고, 예전 저장과 엉뚱한 저장은 기본 기지로 연다', () => {
  const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage
  const s = { ...defaultSave(), coins: 200 }, got = buy(s, 'bastion')!
  expect(got.coins).toBe(20); expect(got.owned).toEqual(s.owned); expect(buyProblem(got, 'bastion')).toContain('이미')
  writeSave(store, { ...got, base: { ...got.base, hull: 'bastion', gun: 'tesla' } })
  expect(loadSave(store).base).toEqual({ ...DEFAULT_BASE, hull: 'bastion' }) // 사지 않은 전격포는 떨어진다
  const { base: _, baseOwned: __, ...old } = got
  m.set('mech-lab', JSON.stringify(old))
  expect(loadSave(store)).toMatchObject({ coins: 20, base: DEFAULT_BASE, owned: s.owned })
})
