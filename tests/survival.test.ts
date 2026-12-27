import { expect, test } from 'vitest'
import { LEVEL_IDS, type LevelId, type Match } from '../src/data/modes.ts'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { assemble } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { WAVE_POOL } from '../src/sim/survival.ts'
import { isVisible } from '../src/sim/vision.ts'
import { BASE_HP, baseId, step, type World } from '../src/sim/world.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const hold = (level: LevelId = 'normal'): Match => ({ mode: 'survival', level, enemy: 'air', rule: 'rich' })
const start = (level?: LevelId, seed = 1) => createMatch(hold(level), deck(SCOUT), seed)
/** 나온 적을 바로 없애며 진행하고, 공격마다 나온 유닛을 모은다. */
const sweep = (level: LevelId, waves: number, seed = 1) => {
  const { w, others } = start(level, seed), log: { n: number; watt: number; boss: number; at: number; ys: number[]; name: string }[] = []
  while (w.survival!.cleared < waves && w.time < 3000) {
    const before = w.survival!.wave, c = others(w)[0], fresh = w.units.filter(u => u.side === 1)
    if (w.survival!.wave > before) log.push({ n: w.survival!.wave, at: w.time, name: w.survival!.name, boss: fresh.filter(u => u.boss).length, ys: fresh.map(u => u.pos.y), watt: fresh.reduce((s, u) => s + u.stats.watt, 0) })
    step(w, [[], c])
    w.units = w.units.filter(u => u.side === 0)
  }
  return { w, log }
}

test('공격에 쓰는 유닛은 모두 조립 규칙을 지킨다', () => {
  for (const b of WAVE_POOL) expect(assemble(b).ok).toBe(true)
})
test('공격은 25초에 시작해 점점 커지고, 5번째마다 큰 유닛이 하나 온다', () => {
  const { log } = sweep('normal', 10)
  expect(log[0].at).toBeCloseTo(25, 0)
  expect(log.map(l => l.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
  expect(log.map(l => l.boss)).toEqual([0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  expect(log[7].watt).toBeGreaterThan(log[0].watt * 2.5)
  expect(new Set(log.map(l => l.name)).size).toBeGreaterThan(1)
  expect(new Set(log.map(l => Math.round(l.ys[0] / 11))).size).toBeGreaterThan(1) // 방향이 바뀐다
})
test('난이도가 높을수록 같은 공격이 크다', () => {
  const total = LEVEL_IDS.map(l => sweep(l, 6).log.reduce((s, x) => s + x.watt, 0))
  for (let i = 1; i < total.length; i++) expect(total[i]).toBeGreaterThan(total[i - 1])
})
test('막지 못해도 다음 공격은 제때 온다', () => {
  const { w, others } = start()
  w.players[0].baseHp = 1e9
  while (w.time < 25 + 50 * 2 + 5) { step(w, [[], others(w)[0]]); for (const u of w.units) u.hp = 1e6 }
  expect(w.survival!.wave).toBe(3)
  expect(w.survival!.cleared).toBe(0)
  expect(w.units.filter(u => u.side === 1).length).toBeGreaterThan(0)
})
test('공격을 막아 낼 때마다 와트 100을 받는다', () => {
  const { w, others } = start()
  while (w.survival!.wave < 1) step(w, [[], others(w)[0]])
  w.players[0].watt = 0; w.units = []
  others(w)
  expect(w.survival!.cleared).toBe(1)
  expect(w.players[0].watt).toBe(100)
})
test('적은 내 기지까지 와서 부순다', () => {
  const { w, others } = start()
  while (w.winner === null && w.time < 600) step(w, [[], others(w)[0]])
  expect(w.winner).toBe(1)
})
test('적이 너무 많이 쌓이지 않는다', () => {
  const { w, others } = start('nightmare')
  w.players[0].baseHp = 1e12
  let most = 0
  while (w.time < 900) { step(w, [[], others(w)[0]]); most = Math.max(most, w.units.length) }
  expect(most).toBeLessThanOrEqual(30)
  expect(w.survival!.wave).toBeGreaterThan(10)
})
test('상대 기지가 없다: 공격할 수도, 쏘지도, 비추지도 않는다', () => {
  const { w } = start()
  const u = put(w, 0, SCOUT, { x: 38, y: 16 })
  step(w, [[{ t: 'order', units: [u.id], order: { t: 'attack', target: baseId(1) } }], []])
  expect(u.order.t).toBe('idle')
  const go = (n: number, w: World) => { for (let i = 0; i < n; i++) step(w, [[], []]) }
  go(100, w)
  expect(w.players[1].baseHp).toBe(BASE_HP)
  expect(u.hp).toBe(u.stats.hp)
  expect(isVisible(w, 1, u.pos)).toBe(false)
  expect(dist(u.pos, { x: 38, y: 16 })).toBeLessThan(0.1)
})
test('막아 낸 횟수가 난이도별 최고 기록으로 남고, 5번째를 처음 막으면 부품 2개가 열린다', () => {
  const end = (cleared: number) => ({ winner: 1 as const, survival: { wave: cleared + 1, cleared, nextAt: 0, name: '', from: '', next: { name: '', from: '', boss: false } } })
  const a = applyResult(defaultSave(), hold(), end(4))
  expect(a).toMatchObject({ earned: { pay: 60, first: 0 }, record: true, save: { coins: 60, best: { easy: 0, normal: 4, hard: 0, nightmare: 0 } } })
  const b = applyResult(a.save, hold(), end(7))
  expect(b).toMatchObject({ earned: { pay: 105, first: 0 }, record: true, save: { best: { normal: 7 } } })
  expect(applyResult(b.save, hold(), end(6))).toEqual({ save: { ...b.save, coins: b.save.coins + 90 }, earned: { pay: 90, first: 0 }, record: false })
  expect(applyResult(b.save, hold('hard'), end(9)).earned.pay).toBe(203)
  expect(applyResult(defaultSave(), hold(), end(0))).toMatchObject({ record: false, earned: { pay: 0, first: 0 } })
})
test('이상한 기록 숫자는 0으로 읽는다', () => {
  const s = loadSave({ getItem: () => JSON.stringify({ ...defaultSave(), best: { easy: -3, normal: 'x', hard: 7, nightmare: 1.5 } }) } as unknown as Storage)
  expect(s.best).toEqual({ easy: 0, normal: 0, hard: 7, nightmare: 0 })
})
