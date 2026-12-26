// SF 스타일 부품 모델을 만든다. 사용: npm run models -- mortar biped (적은 부품의 src/models/*.glb를 덮어쓴다)
import fs from 'node:fs'
import * as T from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const OUT = new URL('../src/models/', import.meta.url), wanted = process.argv.slice(2)
if (!wanted.length) { console.log('만들 부품을 적어 주세요: biped watchtower mortar (직접 고친 파일이 있으면 덮어씁니다)'); process.exit(1) }
globalThis.FileReader ??= class { readAsArrayBuffer(b) { b.arrayBuffer().then(r => { this.result = r; this.onloadend?.() }) } }
const mat = (name, color, metalness = 0, roughness = 1, glow = 0) => new T.MeshStandardMaterial({ name, color, metalness, roughness, emissive: glow, emissiveIntensity: 1 })
const TEAM = mat('team', 0xffffff, 1, 0.6), GLOW = mat('team_glow', 0xffffff, 0, 1, 0xffffff), ARMOR = mat('armor', 0x8b96a0, 1, 0.55), FRAME = mat('frame', 0x262c33, 1, 0.5), STEEL = mat('steel', 0x59636d, 1, 0.4), VISOR = mat('visor', 0x9ff4ff, 0, 1, 0x35c8e0)
const { PI } = Math, H = PI / 2
const put = (to, name, g, m, x = 0, y = 0, z = 0, r = [0, 0, 0]) => {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); g.computeVertexNormals()
  const o = new T.Mesh(g, m); o.name = name; o.position.set(x, y, z); o.rotation.set(...r); to.add(o); return o
}
/** 옆모습 [z, y]를 폭 w로 밀어내고 모서리를 깎은 장갑판 */
const plate = (pts, w, b = 0.012) => {
  const s = new T.Shape(pts.map(p => new T.Vector2(...p)))
  return new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, -(w - 2 * b) / 2).rotateY(-H)
}
/** 모서리를 깎은 상자 */
const cbox = (w, h, d, b = 0.012) => plate([[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2, h / 2], [-d / 2, h / 2]], w, b)
const cyl = (a, b, h, n = 8) => new T.CylinderGeometry(a, b, h, n), axle = [0, 0, H]
const group = (to, name, x = 0, y = 0, z = 0, rx = 0) => { const g = new T.Group(); g.name = name; g.position.set(x, y, z); g.rotation.x = rx; to.add(g); return g }
const both = f => { f(1); f(-1) }
const save = async (root, id) => {
  if (!wanted.includes(id)) return
  const n = []; root.traverse(o => o.isMesh && n.push(o.geometry.attributes.position.count / 3))
  fs.writeFileSync(new URL(id + '.glb', OUT), Buffer.from(await new GLTFExporter().parseAsync(root, { binary: true })))
  console.log(id, 'triangles', n.reduce((a, b) => a + b), 'bytes', fs.statSync(new URL(id + '.glb', OUT)).size)
}

// ── 다리: 역관절
{
  const root = new T.Group(); root.name = 'biped'
  put(root, 'pelvis', plate([[-0.17, 0.58], [-0.1, 0.66], [0.12, 0.66], [0.19, 0.58], [0.09, 0.48], [-0.1, 0.5]], 0.24), FRAME)
  put(root, 'pelvis_front', plate([[0.11, 0.65], [0.17, 0.65], [0.23, 0.57], [0.13, 0.44], [0.09, 0.5]], 0.13), ARMOR)
  put(root, 'pelvis_light', cbox(0.07, 0.018, 0.012, 0.003), GLOW, 0, 0.602, 0.216, [-0.66, 0, 0])
  put(root, 'hip_axle', cyl(0.06, 0.06, 0.44, 8), STEEL, 0, 0.56, 0, axle)
  both(s => {
    const leg = group(root, s > 0 ? 'legA' : 'legB', s * 0.2, 0.56, 0), at = (g, m, name, x = 0, y = 0, z = 0, r) => put(leg, name, g, m, x, y - 0.56, z, r)
    at(cyl(0.085, 0.085, 0.17, 8), FRAME, 'hip', 0, 0.56, 0, axle)
    at(cyl(0.045, 0.045, 0.19, 6), GLOW, 'hip_light', 0, 0.56, 0, axle)
    at(plate([[-0.08, 0.5], [0.05, 0.58], [0.15, 0.4], [0.07, 0.33]], 0.1), FRAME, 'thigh_frame')
    at(plate([[-0.1, 0.62], [0.05, 0.665], [0.15, 0.53], [0.18, 0.42], [0.1, 0.4], [-0.09, 0.5]], 0.07), TEAM, 'thigh_armor', s * 0.075)
    at(cyl(0.06, 0.06, 0.16, 8), STEEL, 'knee', 0, 0.36, 0.1, axle)
    at(plate([[0.12, 0.47], [0.19, 0.41], [0.2, 0.31], [0.14, 0.26], [0.13, 0.36]], 0.12), ARMOR, 'knee_cap')
    at(plate([[0.13, 0.35], [0.05, 0.38], [-0.13, 0.17], [-0.13, 0.09], [-0.07, 0.09], [0.03, 0.2]], 0.09), FRAME, 'shin_frame')
    at(plate([[0.1, 0.33], [0.03, 0.4], [-0.09, 0.31], [-0.18, 0.17], [-0.12, 0.13], [-0.01, 0.2]], 0.13), ARMOR, 'shin_armor')
    at(plate([[0.02, 0.35], [-0.06, 0.28], [-0.125, 0.19], [-0.105, 0.185], [-0.045, 0.27], [0.03, 0.335]], 0.018, 0.004), GLOW, 'shin_light', s * 0.068)
    at(cyl(0.018, 0.018, 0.2, 6), STEEL, 'piston', -s * 0.03, 0.4, -0.08, [0.35, 0, 0])
    at(cyl(0.048, 0.048, 0.15, 8), STEEL, 'ankle', 0, 0.11, -0.1, axle)
    at(plate([[-0.17, 0.09], [-0.08, 0.15], [0.08, 0.1], [0.16, 0.04], [0.16, 0], [-0.15, 0]], 0.15), FRAME, 'foot')
    at(plate([[-0.1, 0.15], [-0.02, 0.155], [0.12, 0.09], [0.1, 0.07], [-0.08, 0.11]], 0.13), ARMOR, 'foot_armor')
    both(t => at(plate([[0.1, 0.08], [0.18, 0.065], [0.23, 0], [0.1, 0]], 0.06), STEEL, 'toe', t * 0.05))
    at(plate([[-0.14, 0.08], [-0.24, 0.02], [-0.25, 0], [-0.13, 0]], 0.06), STEEL, 'heel')
  })
  await save(root, 'biped')
}
// ── 몸통: 센서 탑
{
  const root = new T.Group(); root.name = 'watchtower'
  put(root, 'waist', cyl(0.1, 0.13, 0.1, 8), STEEL, 0, 0.04, 0, [0, PI / 8, 0])
  put(root, 'core', plate([[-0.11, 0.08], [-0.13, 0.36], [-0.06, 0.44], [0.12, 0.44], [0.16, 0.32], [0.1, 0.08]], 0.24), FRAME)
  put(root, 'chest', plate([[0.05, 0.06], [0.13, 0.07], [0.215, 0.2], [0.2, 0.25], [0.12, 0.26]], 0.22), ARMOR)
  put(root, 'brow', plate([[0.08, 0.45], [0.16, 0.43], [0.225, 0.345], [0.2, 0.325], [0.08, 0.35]], 0.26), ARMOR)
  put(root, 'visor', plate([[0.1, 0.34], [0.195, 0.335], [0.185, 0.255], [0.1, 0.25]], 0.21, 0.006), VISOR)
  both(s => {
    put(root, 'shoulder', plate([[-0.15, 0.17], [-0.19, 0.4], [-0.1, 0.47], [0.05, 0.47], [0.14, 0.38], [0.08, 0.2]], 0.06), TEAM, s * 0.165, 0, 0, [0, 0, -s * 0.09])
    put(root, 'shoulder_light', plate([[-0.13, 0.33], [-0.12, 0.36], [0.07, 0.36], [0.09, 0.33]], 0.012, 0.003), GLOW, s * 0.203, 0, 0, [0, 0, -s * 0.09])
    put(root, 'side_vent', cbox(0.05, 0.09, 0.13), STEEL, s * 0.13, 0.13, 0)
    put(root, 'exhaust', cyl(0.035, 0.045, 0.1, 6), STEEL, s * 0.06, 0.28, -0.15, [-1.1, 0, 0])
  })
  put(root, 'pack_light', cbox(0.03, 0.12, 0.012, 0.003), GLOW, 0, 0.2, -0.123)
  put(root, 'deck', cyl(0.17, 0.19, 0.04, 8), FRAME, 0, 0.445, 0, [0, PI / 8, 0])
  put(root, 'mast', cyl(0.007, 0.012, 0.34, 5), STEEL, 0.17, 0.62, -0.13, [-0.15, 0, 0])
  put(root, 'mast_light', cyl(0.013, 0.013, 0.035, 5), GLOW, 0.17, 0.8, -0.157, [-0.15, 0, 0])
  await save(root, 'watchtower')
}
// ── 무기: 플라스마 박격포
{
  const root = new T.Group(); root.name = 'mortar'
  put(root, 'base', cyl(0.17, 0.2, 0.05, 8), FRAME, 0, 0.025, 0, [0, PI / 8, 0])
  put(root, 'base_light', cyl(0.174, 0.174, 0.016, 8), GLOW, 0, 0.056, 0, [0, PI / 8, 0])
  put(root, 'turntable', cyl(0.13, 0.17, 0.05, 8), STEEL, 0, 0.085, 0, [0, PI / 8, 0])
  both(s => {
    put(root, 'cradle', plate([[-0.17, 0.05], [-0.13, 0.27], [-0.03, 0.34], [0.09, 0.33], [0.14, 0.22], [0.2, 0.05]], 0.05), ARMOR, s * 0.185)
    put(root, 'cradle_plate', plate([[-0.12, 0.09], [-0.1, 0.2], [0.0, 0.17], [0.13, 0.17], [0.16, 0.09]], 0.03, 0.008), TEAM, s * 0.215)
    put(root, 'joint', cyl(0.06, 0.06, 0.05, 8), FRAME, s * 0.21, 0.25, 0.045, axle)
    put(root, 'joint_light', cyl(0.03, 0.03, 0.056, 6), GLOW, s * 0.211, 0.25, 0.045, axle)
  })
  const b = group(root, 'barrel', 0, 0.106, -0.06, 0.7)
  put(b, 'breech', cyl(0.13, 0.1, 0.14, 8), FRAME, 0, 0.05, 0, [0, PI / 8, 0])
  put(b, 'breech_ring', cyl(0.142, 0.142, 0.035, 8), STEEL, 0, 0.13, 0, [0, PI / 8, 0])
  put(b, 'plasma', cyl(0.082, 0.082, 0.38, 8), GLOW, 0, 0.32, 0, [0, PI / 8, 0])
  for (let i = 0; i < 4; i++) { // 네 장의 레일 사이로 빛이 샌다
    const r = group(b, 'rail'); r.rotation.y = i * H
    put(r, 'rail_armor', plate([[0.085, 0.14], [0.135, 0.17], [0.135, 0.42], [0.115, 0.58], [0.085, 0.58]], 0.135), i % 2 ? TEAM : ARMOR)
    put(r, 'rail_groove', cbox(0.03, 0.2, 0.012, 0.003), FRAME, 0, 0.3, 0.134)
  }
  for (const y of [0.24, 0.44]) put(b, 'clamp', cyl(0.142, 0.142, 0.026, 8), FRAME, 0, y, 0, [0, PI / 8, 0])
  put(b, 'muzzle', new T.LatheGeometry([[0.085, 0.5], [0.13, 0.505], [0.152, 0.53], [0.145, 0.57], [0.105, 0.575], [0.085, 0.5]].map(p => new T.Vector2(...p)), 8), FRAME, 0, 0, 0, [0, PI / 8, 0])
  put(b, 'scope', cbox(0.05, 0.06, 0.14), FRAME, 0.0, 0.2, -0.165, [H, 0, 0])
  put(root, 'targeting', cbox(0.04, 0.05, 0.11), FRAME, 0.19, 0.375, 0.03)
  put(root, 'targeting_lens', cbox(0.026, 0.026, 0.012, 0.003), VISOR, 0.19, 0.378, 0.088)
  await save(root, 'mortar')
}
