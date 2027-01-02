import { expect, test } from 'vitest'
import { BODIES, LEGS } from '../src/data/parts.ts'
import { compare, problem, targetChange, withRo } from '../src/ui/compare.ts'

const BASE = { leg: 'biped', body: 'sentry', weapon: 'rapid' }
const row = (a: object, b: object, key: string) => compare(a, b).find(r => r.key === key)!
test('체력이 늘면 좋아진 것이다', () => {
  const to = LEGS.biped.hp + BODIES.shield.hp
  expect(row(BASE, { ...BASE, body: 'shield' }, 'hp')).toMatchObject({ from: 360, to, delta: to - 360, good: true })
})
test('와트는 줄어야 좋아진 것이다', () => {
  expect(row(BASE, { ...BASE, body: 'shield' }, 'watt')).toMatchObject({ delta: BODIES.shield.watt - BODIES.sentry.watt, good: false })
  expect(row(BASE, { ...BASE, support: 'saver' }, 'watt')).toMatchObject({ delta: -40, good: true })
})
test('공격 간격은 줄어야 좋아진 것이다', () => {
  expect(row(BASE, { ...BASE, weapon: 'drill' }, 'interval')).toMatchObject({ good: false })
})
test('그대로인 능력치는 좋고 나쁨이 없다', () => {
  expect(row(BASE, { ...BASE, body: 'shield' }, 'speed')).toMatchObject({ delta: 0, good: null })
})
test('지금 조합이 덜 됐으면 새 값만 보여 준다', () => {
  expect(row({ leg: 'biped' }, BASE, 'hp')).toMatchObject({ from: null, to: 360, delta: 0, good: null })
})
test('새 조합을 만들 수 없으면 비교할 것이 없다', () => {
  for (const next of [{}, { leg: 'biped' }, { ...BASE, weapon: 'mortar' }, { leg: 'dragonfly', body: 'shield', weapon: 'drill' }]) {
    expect(compare(BASE, next)).toEqual([])
    expect(problem(next)).toMatch(/골라 주세요|맞지 않아요|넘었어요/)
  }
})
test('쏠 수 있는 곳이 달라지면 알려 준다', () => {
  const twin = { leg: 'biped', body: 'porter', weapon: 'twin' }
  expect(targetChange(twin, { ...twin, weapon: 'flak' })).toEqual({ text: '지상을 쏠 수 없게 돼요.', good: false })
  expect(targetChange({ ...twin, weapon: 'flak' }, twin)).toEqual({ text: '지상도 쏠 수 있게 돼요.', good: true })
  expect(targetChange(twin, { ...twin, support: 'amp' })).toBeNull()
})
test('이름에 맞는 조사를 붙인다', () => {
  expect(['방패', '드릴주먹', '대공미사일', '두발이'].map(withRo)).toEqual(['방패로', '드릴주먹으로', '대공미사일로', '두발이로'])
})
