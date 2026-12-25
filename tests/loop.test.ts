import { expect, test } from 'vitest'
import { advance } from '../src/ui/loop.ts'

test('지난 시간만큼 틱을 돌리고 나머지를 남긴다', () => {
  expect(advance(0, 0.1)).toEqual({ ticks: 2, acc: expect.closeTo(0) })
  const r = advance(0.03, 0.03)
  expect(r.ticks).toBe(1)
  expect(r.acc).toBeCloseTo(0.01)
})
test('오래 멈췄다 돌아와도 밀린 틱을 몰아서 돌리지 않는다', () => {
  expect(advance(0, 30)).toEqual({ ticks: 5, acc: 0 })
})
