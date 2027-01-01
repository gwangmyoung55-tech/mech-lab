import { expect, test } from 'vitest'
import { WEAPONS } from '../src/data/parts.ts'
import { createRange, testFire } from '../src/sim/testfire.ts'

test('시험 사격은 표적 하나와 셋일 때의 초당 피해를 잰다', () => {
  const r = testFire({ leg: 'hopper', body: 'herald', weapon: 'twin' })
  expect(r).toEqual({ ground: { one: WEAPONS.twin.attack, all: 43 }, air: { one: WEAPONS.twin.attack, all: 43 } })
})
test('쏠 수 없는 표적은 null이다', () => {
  expect(testFire({ leg: 'hopper', body: 'herald', weapon: 'flak' })).toMatchObject({ ground: null })
  expect(testFire({ leg: 'biped', body: 'sentry', weapon: 'drill' })).toMatchObject({ air: null })
})
test('저격포는 뒤 표적을 함께 꿰뚫고, 박격포는 셋을 모두 태운다', () => {
  const sniper = testFire({ leg: 'track', body: 'granary', weapon: 'sniper' }).ground!, mortar = testFire({ leg: 'biped', body: 'watchtower', weapon: 'mortar' }).ground!
  expect(sniper.one).toBeGreaterThan(20); expect(sniper.all / sniper.one).toBeCloseTo(1.6, 1)
  expect(mortar.all).toBeGreaterThan(mortar.one * 2)
})
test('사격장에는 가운데, 뒤, 옆에 표적이 선다', () => {
  const r = createRange({ leg: 'biped', body: 'watchtower', weapon: 'sniper' }, 'ground')!, [a, back, side] = r.targets.map(u => u.pos)
  expect(back.y).toBe(a.y); expect(back.x).toBeGreaterThan(a.x); expect(side.y).not.toBe(a.y)
})
