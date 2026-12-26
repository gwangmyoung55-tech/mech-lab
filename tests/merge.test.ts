import { expect, test } from 'vitest'
import { UnitView } from '../src/render/unitView.ts'
import { DEFAULT_RULES } from '../src/data/modes.ts'
import { createWorld, spawnUnit, step } from '../src/sim/world.ts'

const big = { leg: 'biped', body: 'porter', weapon: 'twin' }
test('큰 유닛은 총구 위치도 함께 커진다', () => {
  const at = (size: number) => { const v = new UnitView(big, 0, { x: 0, y: 0 }, { size }); v.update(0.01, 1, 5); return v.muzzles()[0].y }
  expect(at(1.9) / at(1)).toBeCloseTo(1.9, 1)
})
test('기지가 부서지는 순간 두 기지가 함께 무너지면 비긴다: 날아가던 포탄도 같은 규칙', () => {
  const w = createWorld([[null], [null]], 1), mortar = { leg: 'crab', body: 'watchtower', weapon: 'mortar' }
  const a = spawnUnit(w, 0, 0, mortar, { x: 34, y: 16 })!, b = spawnUnit(w, 1, 0, mortar, { x: 14, y: 16 })!
  for (const p of w.players) { p.baseHp = 1; p.baseCooldown = 1e6 }
  a.order = { t: 'attack', target: -2 }; b.order = { t: 'attack', target: -1 }
  for (let i = 0; i < 60 && w.winner === null; i++) step(w, [[], []])
  expect(w.winner).toBe('draw')
})
test('상대 기지가 없으면 그 자리에 떨어진 포탄도 이기게 하지 않는다', () => {
  const w = createWorld([[null], [null]], 1, { ...DEFAULT_RULES, foeBase: false })
  const u = spawnUnit(w, 0, 0, { leg: 'crab', body: 'watchtower', weapon: 'mortar' }, { x: 36, y: 16 })!
  const foe = spawnUnit(w, 1, 0, big, { x: 42, y: 16 })!; foe.cooldown = u.hp = foe.hp = 1e6
  w.players[1].baseHp = 1
  for (let i = 0; i < 200; i++) step(w, [[], []])
  expect(foe.hp).toBeLessThan(1e6); expect(w.players[1].baseHp).toBe(1); expect(w.winner).toBeNull()
})
