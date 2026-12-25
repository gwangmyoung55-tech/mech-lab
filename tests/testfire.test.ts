import { expect, test } from 'vitest'
import { testFire } from '../src/sim/testfire.ts'

test('시험 사격은 지상과 공중 표적의 초당 피해를 잰다', () => {
  expect(testFire({ leg: 'hopper', body: 'herald', weapon: 'twin' })).toEqual({ ground: 26, air: 26 })
})
test('쏠 수 없는 표적은 null이다', () => {
  expect(testFire({ leg: 'hopper', body: 'herald', weapon: 'flak' })).toMatchObject({ ground: null })
  expect(testFire({ leg: 'biped', body: 'sentry', weapon: 'drill' })).toMatchObject({ air: null })
})
test('시야보다 멀리 쏘는 조합도 측정된다', () => {
  expect(testFire({ leg: 'track', body: 'granary', weapon: 'sniper' }).ground).toBeGreaterThan(20)
})
