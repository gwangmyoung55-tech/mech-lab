import * as THREE from 'three'
import { afterEach, expect, test, vi } from 'vitest'
import { buildMech } from '../src/render/mech.ts'
import { PAINTS } from '../src/render/paint.ts'
import { isShared, UnitView } from '../src/render/unitView.ts'
import { clearPartModels, loadPartModels, setPartModel } from '../src/render/models.ts'

afterEach(() => { clearPartModels(); vi.restoreAllMocks() })

const RED = 0xff0000
/** 원점에서 +x로 0.1, 위로 0.2 뻗은 상자 */
function block(name = 'skin', color = RED): THREE.Group {
  const g = new THREE.BoxGeometry(0.1, 0.2, 0.1).translate(0.05, 0.1, 0)
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name, color }))
  return new THREE.Group().add(m)
}
const custom = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = []
  o.traverse(c => { if (c instanceof THREE.Mesh && c.name === 'model') out.push(c) })
  return out
}
const box = (o: THREE.Object3D) => { o.updateWorldMatrix(true, true); return new THREE.Box3().setFromObject(o) }
/** 재질 색과 정점 색을 곱한, 눈에 보이는 색들 */
const colorsOf = (o: THREE.Object3D): number[] => [...new Set(custom(o).flatMap(m => {
  const c = m.geometry.attributes.color, base = (m.material as THREE.MeshLambertMaterial).color
  return Array.from({ length: c.count }, (_, i) => new THREE.Color(c.getX(i), c.getY(i), c.getZ(i)).multiply(base).getHex())
}))]
const vertices = (o: THREE.Object3D) => { let n = 0; o.traverse(c => { if (c instanceof THREE.Mesh) n += c.geometry.attributes.position.count }); return n }

/** 삼각형 하나짜리 진짜 GLB 파일 */
function glb(): Uint8Array {
  const bin = Buffer.from(new Float32Array([0, 0, 0, 0.1, 0, 0, 0, 0.2, 0]).buffer)
  let json = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0.1, 0.2, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36 }],
  })
  while (json.length % 4) json += ' '
  const u32 = (...n: number[]) => Buffer.from(new Uint32Array(n).buffer)
  return Buffer.concat([u32(0x46546c67, 2, 28 + json.length + 36, json.length, 0x4e4f534a), Buffer.from(json), u32(36, 0x004e4942), bin])
}
const dataUrl = (b: Uint8Array) => `data:model/gltf-binary;base64,${Buffer.from(b).toString('base64')}`

test('모델이 있는 부품만 바뀌고 나머지는 그대로다', () => {
  const b = { leg: 'biped', body: 'sentry', weapon: 'sniper' }
  const rest = vertices(buildMech({ leg: 'biped', body: 'sentry' }, 0))
  setPartModel('sniper', block())
  const mech = buildMech(b, 0)
  expect(custom(mech)).toHaveLength(1)
  expect(vertices(mech)).toBe(rest + 36)
})
test('탑 무기 모델의 원점은 몸통 윗면이다', () => {
  setPartModel('sniper', block())
  const mech = buildMech({ leg: 'biped', body: 'sentry', weapon: 'sniper' }, 0)
  expect(box(custom(mech)[0]).min.y).toBeCloseTo(0.66 + 0.4)
})
test('팔 무기는 한쪽 모델을 몸통 양옆에 뒤집어 붙인다', () => {
  setPartModel('rapid', block())
  const [a, b] = custom(buildMech({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0)).map(box)
  expect(a.min.x).toBeCloseTo(0.22); expect(a.max.x).toBeCloseTo(0.32)
  expect(b.max.x).toBeCloseTo(-0.22); expect(b.min.x).toBeCloseTo(-0.32)
})
test('등에 메는 보조장치의 원점은 몸통 뒷면이다', () => {
  setPartModel('saver', block())
  const c = box(custom(buildMech({ body: 'sentry', support: 'saver' }, 0))[0]).getCenter(new THREE.Vector3())
  expect(c.z).toBeCloseTo(-0.19)
})
test('다리 모델은 하체에, 몸통 모델은 상체에 붙어 따로 돈다', () => {
  setPartModel('biped', block()); setPartModel('sentry', block())
  const mech = buildMech({ leg: 'biped', body: 'sentry' }, 0)
  expect(custom(mech.getObjectByName('lower')!)).toHaveLength(1)
  expect(custom(mech.getObjectByName('upper')!)).toHaveLength(1)
  expect(box(mech.getObjectByName('upper')!).min.y).toBeCloseTo(0.66)
})
test('team으로 시작하는 재질은 진영색이 되고 나머지는 제 색이다', () => {
  const g = block('Team_main', 0xffffff); g.add(...block().children)
  setPartModel('biped', g)
  for (const side of [0, 1] as const)
    expect(colorsOf(buildMech({ leg: 'biped' }, side))).toEqual([PAINTS[side].main, RED])
})
test('team으로 시작하는 그룹 안의 조각도 진영색이 된다', () => {
  const g = block('skin', 0xffffff); g.children[0].parent!.name = 'team'
  setPartModel('biped', new THREE.Group().add(g))
  expect(colorsOf(buildMech({ leg: 'biped' }, 1))).toEqual([PAINTS[1].main])
})
test('재질이 같은 조각들은 자리를 지킨 채 한 메시로 합친다', () => {
  const g = block(), first = g.children[0] as THREE.Mesh
  const second = new THREE.Mesh(first.geometry, first.material); second.position.x = 1
  setPartModel('biped', g.add(second))
  const made = custom(buildMech({ leg: 'biped' }, 0))
  expect(made).toHaveLength(1)
  expect(box(made[0]).max.x).toBeCloseTo(1.1)
})
test('유닛이 늘어도 모델의 도형과 재질을 같이 쓴다', () => {
  setPartModel('biped', block())
  const [a] = custom(buildMech({ leg: 'biped' }, 0)), [b] = custom(buildMech({ leg: 'biped' }, 0))
  expect(a.geometry).toBe(b.geometry); expect(a.material).toBe(b.material)
})
test('GLB 파일을 이름과 같은 부품에 넣는다', async () => {
  expect(await loadPartModels({ '../models/biped.glb': dataUrl(glb()) })).toEqual([])
  expect(custom(buildMech({ leg: 'biped' }, 0))).toHaveLength(1)
})
test('깨진 파일과 모르는 이름은 알려 주고 기본 모양을 쓴다', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  const bad = await loadPartModels({ '../models/biped.glb': dataUrl(Buffer.from('nope')), '../models/robot.glb': dataUrl(glb()), '../models/crab.glb': dataUrl(glb()) })
  expect(bad).toEqual(['biped', 'robot'])
  expect(console.warn).toHaveBeenCalledTimes(2)
  expect(vertices(buildMech({ leg: 'biped' }, 0))).toBeGreaterThan(0)
  expect(custom(buildMech({ leg: 'crab' }, 0))).toHaveLength(1)
})
test('직접 만든 무기도 쏠 때 반동으로 움직인다', () => {
  for (const [weapon, body] of [['sniper', 'sentry'], ['rapid', 'sentry'], ['twin', 'porter']]) {
    setPartModel(weapon, block())
    const v = new UnitView({ leg: 'biped', body, weapon }, 0, { x: 5, y: 5 })
    v.update(0.01, 1, 5)
    const gun = () => v.mech.getObjectByName('upper')!.children.filter(c => c.name.startsWith('gun')).map(c => c.position.z).join()
    const still = gun()
    v.fire(Math.PI / 2, 5); v.update(0.01, 1, 5.05)
    expect(gun(), weapon).not.toBe(still)
  }
})
test('맞아서 번쩍인 뒤 직접 만든 모델의 색으로 돌아온다', () => {
  setPartModel('sentry', block())
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 5, y: 5 }), [m] = custom(v.mech), mine = m.material
  v.hit({ x: 1, y: 5 }, 1, true); v.update(0.01, 1, 1.02)
  expect(m.material).not.toBe(mine)
  v.update(0.01, 1, 2)
  expect(m.material).toBe(mine)
})
test('다리 모델의 legA와 legB 그룹은 걸을 때 제 축으로 움직인다', () => {
  const g = block()
  for (const [name, x] of [['legA', 0.2], ['legB', -0.2]] as const) { const p = block(); p.name = name; p.position.set(x, 0.5, 0); g.add(p) }
  setPartModel('biped', g)
  const lower = buildMech({ leg: 'biped' }, 0).getObjectByName('lower')!
  expect(lower.children.map(c => c.name)).toEqual(['hull', 'legA', 'legB'])
  const [hull, a, b] = lower.children
  expect(a.position.toArray()).toEqual([0.2, 0.5, 0]); expect(b.position.toArray()).toEqual([-0.2, 0.5, 0])
  expect(box(a).min.x).toBeCloseTo(0.2); expect(box(a).min.y).toBeCloseTo(0.5)
  expect(custom(hull)).toHaveLength(1)
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 5, y: 5 })
  let swung = 0
  for (let i = 1; i < 30; i++) { v.tick({ x: 5 + i * 0.1, y: 5 }); v.update(0.05, 1, i * 0.05); swung = Math.max(swung, Math.abs(v.mech.getObjectByName('legA')!.rotation.x)) }
  expect(swung).toBeGreaterThan(0.1)
})
test('빛나는 team 재질은 진영색으로 빛난다', () => {
  const g = block('team_glow', 0xffffff), src = (g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
  src.emissive.set(0xffffff)
  setPartModel('biped', g)
  const [m] = custom(buildMech({ leg: 'biped' }, 1))
  expect((m.material as THREE.MeshLambertMaterial).emissive.getHex()).toBe(PAINTS[1].main)
})
test('매끈한 금속 재질은 햇빛에 반짝인다', () => {
  const g = block(), src = (g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
  src.metalness = 1; src.roughness = 0.3
  setPartModel('biped', g)
  const m = custom(buildMech({ leg: 'biped' }, 0))[0].material
  expect(m).toBeInstanceOf(THREE.MeshPhongMaterial)
  expect((m as THREE.MeshPhongMaterial).specular.r).toBeGreaterThan(0.2)
})
/** 몸체와, 원점에서 (x, y, 0) 떨어진 축을 가진 gun 그룹 */
function gunModel(x: number, y: number): THREE.Group {
  const g = block(), gun = block(); gun.name = 'gun'; gun.position.set(x, y, 0)
  return g.add(gun)
}
test('무기 모델에 gun 그룹이 있으면 그 부분만 제 축으로 움직인다', () => {
  setPartModel('drill', gunModel(0.12, 0))
  const upper = buildMech({ leg: 'biped', body: 'sentry', weapon: 'drill' }, 0).getObjectByName('upper')!
  const find = (n: string) => upper.children.find(c => c.name === n)!
  const a = find('gunA'), b = find('gunB')
  expect(a.position.x).toBeCloseTo(0.34); expect(b.position.x).toBeCloseTo(-0.34)
  expect(custom(a)).toHaveLength(1); expect(custom(b)).toHaveLength(1)
  expect(box(a).min.x).toBeCloseTo(0.34); expect(box(b).max.x).toBeCloseTo(-0.34)
  const still = upper.children.filter(c => !c.name.startsWith('gun')).flatMap(custom)
  expect(still).toHaveLength(1)
  expect(box(still[0]).max.x).toBeCloseTo(0.32); expect(box(still[0]).min.x).toBeCloseTo(-0.32)
})
test('쌍발포는 두 포가 따로 움직이고, 탑 무기는 한 덩어리로 움직인다', () => {
  setPartModel('twin', gunModel(0.02, 0.1)); setPartModel('sniper', gunModel(0, 0.1))
  const upper = buildMech({ leg: 'biped', body: 'porter', weapon: 'twin' }, 0).getObjectByName('upper')!
  const a = upper.children.find(c => c.name === 'gunA')!, b = upper.children.find(c => c.name === 'gunB')!
  expect(custom(a)).toHaveLength(1); expect(custom(b)).toHaveLength(1)
  expect(box(a).max.x).toBeCloseTo(0.46); expect(box(b).min.x).toBeCloseTo(-0.46)
  expect(box(a).min.y).toBeCloseTo(0.66 + 0.44 + 0.1)
  const sniper = buildMech({ leg: 'biped', body: 'granary', weapon: 'sniper' }, 0).getObjectByName('gunA')!
  expect(custom(sniper)).toHaveLength(1)
  expect(box(sniper).min.y).toBeCloseTo(0.66 + 0.56 + 0.1)
})
test('직접 만든 속사포도 총열만 달아올랐다가 제 색으로 돌아온다', () => {
  setPartModel('sentry', block()); setPartModel('rapid', gunModel(0.1, 0))
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 5, y: 5 }), of = (n: string) => v.mech.getObjectByName('upper')!.children.filter(c => c.name.startsWith(n)).flatMap(custom).map(m => m.material)
  const gun = of('gun'), torso = of('torso')
  v.heat = 1; v.update(0.01, 1, 10)
  expect(of('gun').every((m, i) => m !== gun[i] && isShared(m))).toBe(true); expect(of('torso')).toEqual(torso)
  v.heat = 0; v.update(0.01, 1, 10.1); expect(of('gun')).toEqual(gun)
})
test('같은 자리에 붙는 보조 부품 둘은 나란히 놓여 겹치지 않는다', () => {
  for (const id of ['amp', 'saver']) setPartModel(id, block(id, id === 'amp' ? RED : 0x00ff00))
  const torso = custom(buildMech({ body: 'porter', support: 'amp', support2: 'saver' }, 0))[0], one = custom(buildMech({ body: 'porter', support: 'amp' }, 0))[0]
  const width = (m: THREE.Mesh) => { const b = box(m); return b.max.x - b.min.x }
  expect(width(torso)).toBeCloseTo(width(one) + 0.34)
})
test('장사의 보조 부품 둘은 직접 만든 모델도 모두 붙는다', () => {
  setPartModel('amp', block('amp', RED)); setPartModel('plate', block('plate', 0x00ff00))
  const seen = custom(buildMech({ body: 'porter', support: 'amp', support2: 'plate' }, 0)).flatMap(m => colorsOf(m))
  expect(seen).toContain(RED); expect(seen).toContain(0x00ff00)
})
test('함께 움직이는 부품은 색이 달라도 한 메시로 그린다', () => {
  setPartModel('sentry', block('armor', RED)); setPartModel('saver', block('frame', 0x00ff00)); setPartModel('rapid', gunModel(0.1, 0))
  const mech = buildMech({ leg: 'biped', body: 'sentry', weapon: 'rapid', support: 'saver' }, 0)
  const torso = mech.getObjectByName('upper')!.children.filter(c => c.name === 'torso')
  expect(torso.flatMap(custom)).toHaveLength(1)
  expect(colorsOf(torso[0]).sort()).toEqual([0x00ff00, RED].sort())
})
test('텍스처가 있는 재질은 합치지 않고 그림을 지킨다', () => {
  const g = block(), src = (g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial
  src.map = new THREE.Texture()
  setPartModel('sentry', g); setPartModel('saver', block())
  const maps = custom(buildMech({ body: 'sentry', support: 'saver' }, 0)).map(m => (m.material as THREE.MeshLambertMaterial).map)
  expect(maps).toHaveLength(2); expect(maps).toContain(src.map)
})
test('뒤집어 붙인 쪽도 면이 바깥을 본다', () => {
  setPartModel('plate', block())
  const [m] = custom(buildMech({ body: 'sentry', support: 'plate' }, 0)), { position: p, normal: n } = m.geometry.attributes
  const v = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(a, i)
  for (let i = 0; i < p.count; i += 3) {
    const face = v(p, i + 1).sub(v(p, i)).cross(v(p, i + 2).sub(v(p, i)))
    expect(face.dot(v(n, i))).toBeGreaterThan(0)
  }
})
test('team 재질을 어둡게 칠하면 진영색도 그만큼 어두워진다', () => {
  setPartModel('biped', block('team', 0x808080))
  const want = new THREE.Color(PAINTS[1].main).multiply(new THREE.Color(0x808080)).getHex()
  expect(colorsOf(buildMech({ leg: 'biped' }, 1))).toEqual([want])
})
