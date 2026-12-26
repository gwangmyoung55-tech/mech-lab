import * as THREE from 'three'
import { expect, test } from 'vitest'
import { Effects, MAX_PARTICLES } from '../src/render/effects.ts'

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
test('효과는 끝나면 모두 사라진다', () => {
  const scene = new THREE.Scene(), before = () => scene.children.length, fx = new Effects(scene), base = before()
  for (const w of ['drill', 'rapid', 'twin', 'flak', 'sniper', 'mortar']) { fx.muzzle([V()], 0, w); fx.tracer(V(), V(5), w); fx.impact(V(5), 0, w) }
  fx.shell(V(), () => V(5), 'mortar', 0.4, 2); fx.shell(V(), () => V(5), 'flak', 0.4, 1.5)
  fx.bounce(V(), 0); fx.explode(V(), 1, 0xff0000); fx.pulse(V(), 1, 0xffffff)
  expect(fx.alive).toBeGreaterThan(20)
  for (let i = 0; i < 100; i++) fx.update(0.05)
  expect(fx.alive).toBe(0)
  expect(scene.children.length).toBe(base)
})
test('효과가 몰려도 입자 수는 한도를 넘지 않는다', () => {
  const fx = new Effects(new THREE.Scene())
  for (let i = 0; i < 500; i++) fx.explode(V(), 1, 0xff0000)
  expect(fx.alive).toBeLessThanOrEqual(MAX_PARTICLES)
  expect(() => fx.update(0.016)).not.toThrow()
})
test('포탄은 움직이는 표적까지 날아가 그 자리에서 터진다', () => {
  const fx = new Effects(new THREE.Scene()), target = V(5), landed: THREE.Vector3[] = []
  fx.shell(V(), () => target, 'mortar', 0.4, 2, at => landed.push(at.clone()))
  for (let i = 0; i < 7; i++) { target.x += 0.1; fx.update(0.05) }
  expect(landed).toHaveLength(0)
  fx.update(0.06)
  expect(landed).toHaveLength(1)
  expect(landed[0].x).toBeCloseTo(target.x)
})
