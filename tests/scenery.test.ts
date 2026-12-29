import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { MAP } from '../src/data/map.ts'
import { BASE_RADIUS } from '../src/sim/world.ts'
import { clearPartModels, loadPartModels } from '../src/render/models.ts'
import { BaseMotion, cuesBetween, FLY_HEIGHT } from '../src/render/baseMotion.ts'
import { PAINTS } from '../src/render/paint.ts'
import { baseModel, blocks, hangar } from '../src/render/scenery.ts'

const size = (o: THREE.Object3D) => { o.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(o) }
const tints = (o: THREE.Object3D) => {
  const out = new Set<number>()
  o.traverse(m => { if (m instanceof THREE.Mesh) { const c = m.geometry.attributes.color; for (let i = 0; i < c.count; i++) out.add(new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).getHex()) } })
  return out
}
test('기지는 막힌 자리 안에 서고 진영색을 띤다', () => {
  for (const side of [0, 1] as const) {
    const b = baseModel(side), { min, max } = size(b)
    expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(BASE_RADIUS + 0.4)
    expect(max.y).toBeGreaterThan(2)
    expect(tints(b).has(PAINTS[side].main)).toBe(true)
    expect(tints(b).has(PAINTS[1 - side].main)).toBe(false)
  }
})
test('기지는 몇 번 만에 그린다', () => {
  let n = 0
  baseModel(0).traverse(o => { if (o instanceof THREE.Mesh) n++ })
  expect(n).toBeLessThanOrEqual(3)
})
test('막힌 칸마다 장애물이 하나씩 서고 칸을 벗어나지 않는다', () => {
  const cells: [number, number][] = [[15, 8], [16, 8], [21, 14]], g = blocks(cells, MAP)
  const m = new THREE.Matrix4(), at = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3()
  const walls = g.children.find(c => c.name === 'walls') as THREE.InstancedMesh
  expect(walls.count).toBe(3)
  walls.geometry.computeBoundingBox()
  cells.forEach(([x, y], i) => {
    walls.getMatrixAt(i, m); m.decompose(at, q, s)
    expect([at.x, at.z]).toEqual([x + 0.5, y + 0.5])
    expect(walls.geometry.boundingBox!.max.x * s.x).toBeLessThanOrEqual(0.5)
  })
})
test('격납고는 두 번에 그리고 바닥이 받침 밑면에 닿으며 카메라 앞을 막지 않는다', () => {
  const g = hangar(), solid = g.children[0] as THREE.Mesh
  expect(g.children.length).toBe(2)
  const p = solid.geometry.attributes.position
  let blocked = 0, floor = -Infinity
  for (let i = 0; i < p.count; i++) {
    if (Math.abs(p.getX(i)) < 2 && p.getZ(i) > -4 && p.getY(i) > -0.1) blocked++
    if (p.getZ(i) > 0 && Math.abs(p.getX(i)) < 5) floor = Math.max(floor, p.getY(i))
  }
  expect(blocked).toBe(0); expect(floor).toBeCloseTo(-0.12)
})
test('출격 요새 모델도 막힌 자리 안에 서고 움직일 조각이 나뉘어 있다', async () => {
  const url = `data:model/gltf-binary;base64,${readFileSync(new URL('../src/models/base.glb', import.meta.url)).toString('base64')}`
  expect(await loadPartModels({ './models/base.glb': url })).toEqual([])
  try {
    const b = baseModel(0), { min, max } = size(b)
    expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(BASE_RADIUS + 0.4)
    expect(min.y).toBeGreaterThanOrEqual(-0.01)
    expect(max.x).toBeGreaterThan(-min.x) // 활주로가 문 쪽(+x)으로 나온다
    for (const n of ['doorA', 'doorB', 'turretA', 'turretB', 'core', 'radar', 'tower', 'ramp', 'wingA', 'wingB', 'bladeA1', 'bladeB3', 'bow', 'stern', 'keel', 'heart', 'jawA', 'jawB', 'jetAA', 'jetBB']) expect(b.getObjectByName(n), n).toBeTruthy()
    let n = 0
    b.traverse(o => { if (o instanceof THREE.Mesh) n++ })
    expect(n).toBeLessThanOrEqual(56) // 변신하는 조각 27개와 속뼈대
    // 날면 떠올라 날개가 펴지고, 내리면 막힌 자리 안으로 돌아온다
    const m = new BaseMotion(b, 0xffffff), solid = () => { b.updateMatrixWorld(true); const s = new THREE.Box3(), v = new THREE.Box3(); b.traverse(o => { if (o instanceof THREE.Mesh && o.parent?.name !== 'fire') s.union(v.setFromObject(o, true)) }); return s }
    m.pose(1, 0)
    const up = solid()
    expect(up.min.y).toBeGreaterThan(FLY_HEIGHT - 0.5)
    expect(up.max.z - up.min.z).toBeGreaterThan(7) // 날개
    expect(up.max.x - up.min.x).toBeGreaterThan(6) // 앞뒤로 늘어난 몸체
    m.pose(0, 0)
    let drawn = 0
    b.traverseVisible(o => { if (o instanceof THREE.Mesh) drawn++ })
    expect(drawn).toBeLessThanOrEqual(7) // 서 있으면 한 덩어리와 도는 조각 둘만 그린다
    const down = solid()
    expect(down.min.y).toBeGreaterThanOrEqual(-0.01)
    expect(Math.max(-down.min.x, down.max.x, -down.min.z, down.max.z)).toBeLessThan(BASE_RADIUS + 0.4)
    let lit = 0
    b.traverse(o => { if (o.name === 'fire' && o.visible) lit++ })
    expect(lit).toBe(0)
    // 뜰 때는 조각이 차례로 물리고, 내릴 때는 땅을 한 번만 친다
    expect(cuesBetween(0, 1).map(c => c.kind)).toEqual(['lock', 'blast', 'lock', 'lock', 'lock', 'lock', 'lock'])
    expect(cuesBetween(1, 0).filter(c => c.kind === 'slam')).toHaveLength(1)
  } finally { clearPartModels() }
})
