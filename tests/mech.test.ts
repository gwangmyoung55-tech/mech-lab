import * as THREE from 'three'
import { expect, test } from 'vitest'
import { BODIES, LEGS, SUPPORTS, WEAPONS } from '../src/data/parts.ts'
import { buildMech } from '../src/render/mech.ts'
import { roleOf } from '../src/ui/labels.ts'

const shape = (g: THREE.Object3D): string => {
  const out: string[] = []
  g.traverse(o => { if (o instanceof THREE.Mesh) out.push(Array.from((o.geometry as THREE.BufferGeometry).attributes.position.array, v => v.toFixed(2)).join()) })
  return out.join('|')
}
test('부품마다 생김새가 다르다', () => {
  const base = { leg: 'biped', body: 'sentry', weapon: 'rapid' }
  for (const [key, table] of [['leg', LEGS], ['body', BODIES], ['weapon', WEAPONS], ['support', SUPPORTS]] as const) {
    const ids = Object.keys(table)
    expect(new Set(ids.map(id => shape(buildMech({ ...base, [key]: id }, 0)))).size).toBe(ids.length)
  }
})
test('모든 조합의 키가 0.8에서 2.5 사이다', () => {
  for (const leg in LEGS) for (const body in BODIES) for (const weapon in WEAPONS) {
    if (BODIES[body].mount !== WEAPONS[weapon].mount) continue
    const h = new THREE.Box3().setFromObject(buildMech({ leg, body, weapon }, 0)).getSize(new THREE.Vector3()).y
    expect(h).toBeGreaterThan(0.8)
    expect(h).toBeLessThan(2.5)
  }
})
test('부품이 덜 골라졌어도 고른 만큼 보여 준다', () => {
  expect(buildMech({}, 0).children.length).toBeGreaterThanOrEqual(0)
  expect(shape(buildMech({ leg: 'crab' }, 0))).not.toBe('')
})
test('역할 이름은 무기와 시야로 정해진다', () => {
  expect(roleOf({ leg: 'hopper', body: 'watchtower', weapon: 'sniper' })).toBe('저격')
  expect(roleOf({ leg: 'hopper', body: 'watchtower', weapon: 'mortar' })).toBe('포격')
  expect(roleOf({ leg: 'hopper', body: 'herald', weapon: 'flak' })).toBe('대공')
  expect(roleOf({ leg: 'biped', body: 'sentry', weapon: 'drill' })).toBe('돌격')
  expect(roleOf({ leg: 'hopper', body: 'herald', weapon: 'twin' })).toBe('정찰')
  expect(roleOf({ leg: 'biped', body: 'porter', weapon: 'twin' })).toBe('전투')
})
