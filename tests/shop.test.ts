import { expect, test } from 'vitest'
import { PARTS, STARTING_PARTS, UNLOCK_ORDER } from '../src/data/parts.ts'
import { defaultSave, loadSave, writeSave } from '../src/progress.ts'
import { buy, buyProblem, gradeOf, kindOf, PAY, priceOf, trial } from '../src/shop.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'

const rich = (coins = 1000) => ({ ...defaultSave(), coins })

test('시작 부품을 뺀 모든 부품을 100–250에 팔고, 전투에서 비싼 부품이 더 비싸다', () => {
  const all = Object.values(PARTS).flatMap(t => Object.keys(t))
  expect([...UNLOCK_ORDER].sort()).toEqual(all.filter(id => !STARTING_PARTS.includes(id)).sort())
  for (const id of UNLOCK_ORDER) { expect(priceOf(id), id).toBeGreaterThanOrEqual(100); expect(priceOf(id), id).toBeLessThanOrEqual(250); expect(priceOf(id) % 10).toBe(0) }
  expect(priceOf('siege')).toBeGreaterThan(priceOf('drill')); expect(priceOf('beetle')).toBeGreaterThan(priceOf('wheel'))
})
test('등급은 값이 비쌀수록 높고, 시작 부품은 기본이다', () => {
  for (const id of STARTING_PARTS) expect(gradeOf(id), id).toBe(0)
  const byPrice = [...UNLOCK_ORDER].sort((a, b) => priceOf(a) - priceOf(b)).map(gradeOf)
  expect(byPrice).toEqual([...byPrice].sort()); expect(new Set(byPrice)).toEqual(new Set([1, 2, 3]))
})
test('모두 모으는 데 보통 난이도로 35–50번 이기면 된다', () => {
  const total = UNLOCK_ORDER.reduce((n, id) => n + priceOf(id), 0), firsts = 3 * Object.values(PAY.win).reduce((n, v) => n + v + PAY.first, 0), wins = 12 + (total - firsts) / PAY.win.normal
  expect(wins).toBeGreaterThan(35); expect(wins).toBeLessThan(50)
})
test('사면 값만큼 줄고 부품이 생기며, 저장해도 남는다', () => {
  const s = buy(rich(), 'drill')!
  expect(s.coins).toBe(1000 - priceOf('drill')); expect(s.owned).toContain('drill')
  let v = ''; const st = { getItem: () => v, setItem: (_: string, x: string) => { v = x } } as unknown as Storage
  writeSave(st, s); expect(loadSave(st)).toEqual(s)
})
test('모자라거나, 이미 있거나, 팔지 않는 부품은 살 수 없다', () => {
  const p = priceOf('drill'); expect(buy(rich(p - 1), 'drill')).toBeNull(); expect(buyProblem(rich(p - 1), 'drill')).toMatch(/1 모자라요/); expect(buy(rich(p), 'drill')!.coins).toBe(0)
  expect(buy(buy(rich(), 'drill')!, 'drill')).toBeNull(); expect(buy(rich(), 'hopper')).toBeNull(); expect(buy(rich(), 'ghost')).toBeNull()
})
test('어떤 부품이든 사기 전에 조립할 수 있는 유닛에 달아 볼 수 있다', () => {
  const decks: Partial<Build>[] = [...defaultSave().deck.filter(b => b !== null), {}, { leg: 'crab' }, { leg: 'hopper', body: 'sentry', weapon: 'mortar' }]
  for (const now of decks) for (const id of UNLOCK_ORDER) {
    const b = trial(now, id, STARTING_PARTS); expect(b, id).toBeTruthy(); expect(assemble(b).ok, id).toBe(true); expect([b[kindOf(id)], b.support2], id).toContain(id)
  }
})
test('지금 조합에 맞으면 그 부품만 바꾼다', () => {
  const now = defaultSave().deck[1]!
  expect(trial(now, 'wheel', STARTING_PARTS)).toEqual({ ...now, leg: 'wheel' })
  const worn = { ...now, support: 'saver', support2: 'scope' }; expect(trial(worn, 'scope', [...STARTING_PARTS, 'scope'])).toEqual(worn)
})
