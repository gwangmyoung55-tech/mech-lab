import { expect, test } from 'vitest'
import type { Match } from '../src/data/modes.ts'
import { STARTING_PARTS, UNLOCK_ORDER } from '../src/data/parts.ts'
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
  const st = storage(null), s: Save = { ...defaultSave(), owned: [...STARTING_PARTS, 'drill'], stars: { air: ['easy', 'hard'], sniper: [], swarm: ['normal'] }, best: { easy: 3, normal: 0, hard: 0, nightmare: 0 }, rules: ['fog'], last: { mode: 'special', level: 'hard', enemy: 'swarm', rule: 'small' } }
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
test('처음 이기면 2개, 다시 이기면 1개가 순서대로 열린다', () => {
  const a = applyResult(defaultSave(), AIR, WIN)
  expect(a.unlocked).toEqual(UNLOCK_ORDER.slice(0, 2))
  expect(a.save.stars.air).toEqual(['normal'])
  const b = applyResult(a.save, AIR, WIN)
  expect(b.unlocked).toEqual([UNLOCK_ORDER[2]])
  expect(b.save.stars.air).toEqual(['normal'])
})
test('모두 열렸으면 더 주지 않는다', () => {
  expect(applyResult({ ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER] }, AIR, WIN).unlocked).toEqual([])
})
test('저장소가 막혀 있어도 멈추지 않는다', () => {
  expect(loadSave(broken)).toEqual(defaultSave())
  expect(writeSave(broken, defaultSave())).toBe(false)
})
