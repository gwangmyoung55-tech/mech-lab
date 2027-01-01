import { expect, test } from 'vitest'
import { WEAPONS } from '../src/data/parts.ts'
import { assemble } from '../src/sim/assembly.ts'

const stats = (b: Parameters<typeof assemble>[0]) => {
  const r = assemble(b)
  if (!r.ok) throw new Error(r.errors.join())
  return r.stats
}
const errors = (b: Parameters<typeof assemble>[0]) => {
  const r = assemble(b)
  return r.ok ? [] : r.errors
}

test('네 부품의 값을 합산한다', () => {
  expect(stats({ leg: 'hopper', body: 'herald', weapon: 'twin', support: 'saver' }))
    .toMatchObject({ weight: 30, load: 45, watt: 170, hp: 200, attack: WEAPONS.twin.attack, speed: 100, sight: 13, air: false })
})
test('무게가 하중과 같으면 조립된다', () => {
  expect(stats({ leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'saver' }).weight).toBe(45)
})
test('무게가 하중을 넘으면 거부한다', () => {
  expect(errors({ leg: 'hopper', body: 'watchtower', weapon: 'sniper', support: 'plate' })).toEqual(['overweight'])
})
test('몸통과 무기의 형태가 다르면 거부한다', () => {
  expect(errors({ leg: 'crab', body: 'sentry', weapon: 'mortar' })).toEqual(['mount-mismatch'])
})
test('공격 보너스는 서로 더한 뒤 한 번 곱한다', () => {
  expect(stats({ leg: 'crab', body: 'sentry', weapon: 'drill', support: 'amp' }).attack).toBeCloseTo(WEAPONS.drill.attack * 1.25 * 0.6)
})
test('비행 다리는 공중 유닛이 된다', () => {
  expect(stats({ leg: 'dragonfly', body: 'herald', weapon: 'twin' }).air).toBe(true)
})
test('없는 부품은 거부한다', () => {
  expect(errors({ leg: 'nope', body: 'sentry', weapon: 'rapid' })).toEqual(['unknown-part'])
  expect(errors({ leg: 'crab', body: 'sentry', weapon: 'rapid', support: 'nope' })).toEqual(['unknown-part'])
})
