import { expect, test } from 'vitest'
import { damage } from '../src/sim/damage.ts'

test.each([
  ['방어를 뺀다', 40, 0, 30, 1, 10],
  ['방어무시는 방어를 낮춘다', 30, 30, 50, 1, 10],
  ['방어무시가 남아도 공격은 늘지 않는다', 30, 50, 10, 1, 30],
  ['최소 10%는 들어간다', 40, 0, 50, 1, 4],
  ['범위 감쇠를 마지막에 곱한다', 40, 0, 0, 0.5, 20],
])('%s', (_n, attack, pierce, armor, falloff, want) => {
  expect(damage(attack, pierce, armor, falloff)).toBeCloseTo(want)
})
