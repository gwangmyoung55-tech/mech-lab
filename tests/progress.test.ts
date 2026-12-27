import { expect, test } from 'vitest'
import type { Match } from '../src/data/modes.ts'
import { STARTING_PARTS } from '../src/data/parts.ts'
import { applyResult, defaultSave, loadSave, writeSave, type Save } from '../src/progress.ts'
import { assemble } from '../src/sim/assembly.ts'

const AIR: Match = { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, WIN = { winner: 0 as const }
const storage = (value: string | null): Storage => {
  let v = value
  return { getItem: () => v, setItem: (_k: string, x: string) => { v = x } } as unknown as Storage
}
const broken = { getItem() { throw new Error('denied') }, setItem() { throw new Error('quota') } } as unknown as Storage

test('처음이면 시작 부품과 쓸 수 있는 덱 3기를 준다', () => {
  const s = loadSave(storage(null))
  expect(s.owned).toEqual(STARTING_PARTS)
  const builds = s.deck.filter(b => b !== null)
  expect(s.deck).toHaveLength(6)
  expect(builds).toHaveLength(3)
  for (const b of builds) {
    expect(assemble(b).ok).toBe(true)
    for (const id of Object.values(b)) expect(STARTING_PARTS).toContain(id)
  }
})
test.each([
  ['깨진 JSON', '{oops'], ['null', 'null'], ['다른 버전', '{"v":99}'], ['배열', '[]'],
  ['필드 누락', '{"v":1}'], ['엉뚱한 타입', '{"v":1,"owned":"x","deck":5,"beaten":{}}'],
])('저장이 이상하면 기본값으로 시작한다: %s', (_n, raw) => {
  expect(loadSave(storage(raw))).toEqual(defaultSave())
})
test('저장한 내용을 그대로 읽는다', () => {
  const st = storage(null), s: Save = { ...defaultSave(), coins: 70, owned: [...STARTING_PARTS, 'drill'], stars: { air: ['easy', 'hard'], sniper: [], swarm: ['normal'] }, best: { easy: 3, normal: 0, hard: 0, nightmare: 0 }, rules: ['fog'], last: { mode: 'special', level: 'hard', enemy: 'swarm', rule: 'small' } }
  expect(writeSave(st, s)).toBe(true)
  expect(loadSave(st)).toEqual(s)
})
test('갖지 않은 부품이나 조립할 수 없는 덱 칸은 비운다', () => {
  const s = defaultSave()
  s.deck = [{ leg: 'hopper', body: 'sentry', weapon: 'drill' }, { leg: 'hopper', body: 'herald', weapon: 'twin' }, { leg: 'crab', body: 'sentry', weapon: 'mortar' }, 7 as never, null, null]
  expect(loadSave(storage(JSON.stringify(s))).deck).toEqual([null, { leg: 'hopper', body: 'herald', weapon: 'twin' }, null, null, null, null])
})
test('모르는 부품과 상대 이름은 버린다', () => {
  const s = { ...defaultSave(), owned: [...STARTING_PARTS, 'hacked'], beaten: ['air', 'ghost'] }
  const got = loadSave(storage(JSON.stringify(s)))
  expect(got.owned).toEqual(STARTING_PARTS)
  expect(got.stars.air).toEqual(['normal'])
})
test('이기면 난이도만큼, 상대와 난이도마다 처음이면 더 받는다', () => {
  const a = applyResult(defaultSave(), AIR, WIN)
  expect(a).toMatchObject({ earned: { pay: 100, first: 100 }, record: true, save: { coins: 200, owned: STARTING_PARTS, stars: { air: ['normal'] } } })
  const b = applyResult(a.save, AIR, WIN)
  expect(b).toMatchObject({ earned: { pay: 100, first: 0 }, record: false, save: { coins: 300 } })
  expect(applyResult(b.save, { ...AIR, level: 'nightmare' }, WIN).earned).toEqual({ pay: 200, first: 100 })
})
test('지거나 비겨도 2분 넘게 싸웠으면 조금 받는다', () => {
  for (const winner of [1, 'draw'] as const) {
    expect(applyResult(defaultSave(), AIR, { winner, time: 121 }).save.coins).toBe(20); expect(applyResult(defaultSave(), AIR, { winner, time: 60 }).save.coins).toBe(0)
  }
})
test('크레딧이 없던 저장은 부품을 그대로 두고 0에서 시작하며, 이상한 값은 버린다', () => {
  const { coins: _, ...old } = { ...defaultSave(), owned: [...STARTING_PARTS, 'drill'] }
  expect(loadSave(storage(JSON.stringify(old)))).toMatchObject({ coins: 0, owned: [...STARTING_PARTS, 'drill'] })
  for (const coins of [-5, 1.5, '900', null, 1e30]) expect(loadSave(storage(JSON.stringify({ ...defaultSave(), coins }))).coins).toBe(0)
  expect(loadSave(storage(JSON.stringify({ ...defaultSave(), coins: 340 }))).coins).toBe(340)
})
test('저장소가 막혀 있어도 멈추지 않는다', () => {
  expect(loadSave(broken)).toEqual(defaultSave())
  expect(writeSave(broken, defaultSave())).toBe(false)
})
