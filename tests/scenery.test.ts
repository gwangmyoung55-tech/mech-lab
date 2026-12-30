import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { MAP } from '../src/data/map.ts'
import { BASE_RADIUS } from '../src/sim/world.ts'
import { clearPartModels, loadPartModels, modelPieces } from '../src/render/models.ts'
import { BaseMotion, cuesBetween, wreckLevel, FLY_HEIGHT } from '../src/render/baseMotion.ts'
import { PAINTS } from '../src/render/paint.ts'
import { baseKindOf, BASE_KINDS, BASE_PARTS, DEFAULT_BASE } from '../src/data/baseParts.ts'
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
    expect(n).toBeLessThanOrEqual(64) // 변신하는 조각 27개, 떨어지는 장갑판 넷, 속뼈대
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
    expect(drawn).toBeLessThanOrEqual(7) // 쉬고 있으면 한 덩어리와 도는 조각 둘만 그린다
    const down = solid()
    expect(down.min.y).toBeGreaterThanOrEqual(-0.01)
    expect(Math.max(-down.min.x, down.max.x, -down.min.z, down.max.z)).toBeLessThan(BASE_RADIUS + 0.4)
    let lit = 0
    b.traverse(o => { if (o.name === 'fire' && o.visible) lit++ })
    expect(lit).toBe(0)
    // 유닛이 나오면 문이 양쪽으로 열렸다가 닫힌다
    const door = b.getObjectByName('doorA')!, shut = door.position.x, live = (clock: number) => m.pose(0, clock, { dt: 0.05, clock })
    live(10); expect(door.position.x).toBeCloseTo(shut)
    const [gate, end] = m.launch(10); expect(end.x).toBeGreaterThan(gate.x)
    live(10.5); drawn = 0; b.traverseVisible(o => { if (o instanceof THREE.Mesh) drawn++ }); expect(drawn).toBeLessThanOrEqual(26) // 유도등 열 개까지
    expect(door.position.x).toBeGreaterThan(shut + 0.5); live(13); expect(door.position.x).toBeCloseTo(shut)
    // 포탑은 적 쪽으로 돌고, 총구에서 쏘고, 쉬면 앞을 본다
    const gun = b.getObjectByName('turretA')!, side = new THREE.Vector3(1, 0, 8), muzzles = m.fire(side, 20)
    expect(muzzles).toHaveLength(2); for (const p of muzzles) expect(p.z).toBeGreaterThan(-0.2) // 포탑은 z -1에 있다
    m.aim(side); for (let i = 0; i < 20; i++) live(21 + i * 0.05)
    expect(Math.abs(gun.rotation.y)).toBeGreaterThan(1)
    m.aim(null); for (let i = 0; i < 20; i++) live(23 + i * 0.05)
    expect(gun.rotation.y).toBeCloseTo(0)
    // 체력이 줄면 장갑판이 두 장씩 떨어지고, 날아도 돌아오지 않는다
    expect([1, 0.67, 0.66, 0.34, 0.33, 0].map(wreckLevel)).toEqual([0, 0, 1, 1, 2, 2])
    expect(m.wreck(0)).toHaveLength(0); expect(m.wreck(1)).toHaveLength(2); expect(m.wreck(1)).toHaveLength(0); expect(m.wreck(2)).toHaveLength(2)
    m.pose(1, 30); expect(b.getObjectByName('skinA')!.visible).toBe(false); m.pose(0, 31)
    // 뜰 때는 조각이 차례로 물리고, 내릴 때는 땅을 한 번만 친다
    expect(cuesBetween(0, 1).map(c => c.kind)).toEqual(['lock', 'blast', 'lock', 'lock', 'lock', 'lock', 'lock'])
    expect(cuesBetween(1, 0).filter(c => c.kind === 'slam')).toHaveLength(1)
  } finally { clearPartModels() }
})
test('기지 부품 모델은 기지 조각의 제자리에 붙고, 터를 벗어나지 않고, 적게 그린다', async () => {
  const ids = BASE_KINDS.flatMap(([k]) => Object.keys(BASE_PARTS[k]).filter(id => BASE_PARTS[k][id].price > 0)), files = Object.fromEntries(['base', ...ids].map(id => [`./models/${id}.glb`, `data:model/gltf-binary;base64,${readFileSync(`src/models/${id}.glb`).toString('base64')}`]))
  try {
    expect(await loadPartModels(files)).toEqual([])
    const axes = new Map(modelPieces('base'))
    for (const id of ids) {
      expect(modelPieces(id).length, id).toBeGreaterThan(0)
      for (const [piece, at] of modelPieces(id).filter(([p]) => !/^(mine|med[AB])$/.test(p))) expect(axes.get(piece)?.distanceTo(at) ?? NaN, `${id} ${piece}`).toBeLessThan(0.001)
      const kit = { ...DEFAULT_BASE, [baseKindOf(id)]: id }, b = baseModel(0, kit), m = new BaseMotion(b, 0x3388ff)
      m.pose(0, 0); b.updateMatrixWorld(true)
      let drawn = 0
      const box = new THREE.Box3()
      b.traverseVisible(o => { if (o instanceof THREE.Mesh) { drawn++; box.expandByObject(o) } })
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), id).toBeLessThan(BASE_RADIUS + 0.45)
      expect(box.min.y, id).toBeGreaterThan(-0.15); expect(drawn, id).toBeLessThanOrEqual(id === 'medics' ? 12 : 11)
      expect(m.fire(new THREE.Vector3(8, 0, 0), 1).length, id).toBeGreaterThan(0)
    }
  } finally { clearPartModels() }
})
