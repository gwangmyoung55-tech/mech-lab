import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BODIES, LEGS, SUPPORTS, WEAPONS } from '../data/parts.ts'
import type { Build } from '../sim/assembly.ts'
import type { Side } from '../sim/world.ts'
import { attachModel, hasModel, releaseModels } from './models.ts'

/** 앞은 +z, 바닥은 y=0. 유닛마다 하체와 상체 두 메시만 쓰도록 부품을 합친다. */
export const SIDE_COLOR = [0x2f6db5, 0xc9472e] as const
const SIDE_DARK = [0x1f4a80, 0x8f2d1c] as const
const STEEL = 0x55605c, DARK = 0x2a3330, PALE = 0xe9e4d0, BRASS = 0xe0a32e, GLASS = 0xbfe6ea

type Shape = THREE.BufferGeometry
type Rot = [number, number, number]

function place(g: THREE.BufferGeometry, x: number, y: number, z: number, color: number, rot: Rot = [0, 0, 0]): Shape {
  const s = g.index ? g.toNonIndexed() : g
  s.deleteAttribute('uv')
  s.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(x, y, z))
  const c = new THREE.Color(color), n = s.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(a, i * 3)
  s.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return s
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, r?: Rot) => place(new THREE.BoxGeometry(w, h, d), x, y, z, c, r)
const cyl = (rt: number, rb: number, h: number, x: number, y: number, z: number, c: number, r?: Rot, seg = 10) => place(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, c, r)
const ball = (r: number, x: number, y: number, z: number, c: number) => place(new THREE.IcosahedronGeometry(r, 1), x, y, z, c)
const dome = (r: number, x: number, y: number, z: number, c: number, rot?: Rot) => place(new THREE.SphereGeometry(r, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), x, y, z, c, rot)
const FWD: Rot = [Math.PI / 2, 0, 0]
const both = (f: (s: 1 | -1) => Shape[]): Shape[] => [...f(1), ...f(-1)]

/** 하체 윗면의 높이 */
const LEG_TOP: Record<string, number> = { hopper: 0.78, biped: 0.66, crab: 0.46, track: 0.46, dragonfly: 0.42, beetle: 0.46 }
const LEG_SHAPE: Record<string, (main: number, dark: number) => Shape[]> = {
  hopper: (m, k) => [box(0.34, 0.14, 0.3, 0, 0.72, 0, k), ...both(s => [
    box(0.11, 0.46, 0.14, s * 0.24, 0.6, -0.14, m, [0.75, 0, 0]),
    box(0.08, 0.5, 0.1, s * 0.24, 0.25, -0.17, STEEL, [-0.5, 0, 0]),
    box(0.15, 0.07, 0.34, s * 0.24, 0.035, 0, DARK)])],
  biped: (m, k) => [box(0.46, 0.16, 0.34, 0, 0.58, 0, k), ...both(s => [
    box(0.2, 0.42, 0.22, s * 0.2, 0.36, 0, m), box(0.25, 0.14, 0.42, s * 0.2, 0.07, 0.04, DARK)])],
  crab: (m, k) => [box(0.66, 0.2, 0.56, 0, 0.36, 0, m), box(0.4, 0.08, 0.36, 0, 0.44, 0, k), ...both(s => [0.3, 0, -0.3].flatMap(z => [
    box(0.34, 0.08, 0.1, s * 0.46, 0.44, z, k, [0, 0, s * 0.35]),
    box(0.08, 0.46, 0.08, s * 0.64, 0.23, z * 1.35, DARK, [0, 0, s * 0.2])]))],
  track: (m, k) => [box(0.5, 0.24, 0.72, 0, 0.33, 0, m), ...both(s => [
    box(0.22, 0.28, 0.66, s * 0.36, 0.2, 0, DARK),
    cyl(0.14, 0.14, 0.22, s * 0.36, 0.2, 0.33, DARK, [0, 0, Math.PI / 2]), cyl(0.14, 0.14, 0.22, s * 0.36, 0.2, -0.33, DARK, [0, 0, Math.PI / 2]),
    box(0.24, 0.05, 0.6, s * 0.36, 0.37, 0, k)])],
  dragonfly: (m, k) => [box(0.26, 0.2, 0.5, 0, 0.3, 0, m), cyl(0.04, 0.09, 0.72, 0, 0.32, -0.55, k, FWD), ...both(s => [
    box(0.03, 0.28, 0.03, s * 0.13, 0.13, 0.14, DARK, [0, 0, s * 0.3]), box(0.05, 0.03, 0.4, s * 0.17, 0.015, 0.06, DARK),
    box(0.78, 0.02, 0.16, s * 0.5, 0.42, 0.12, GLASS, [0, s * -0.25, s * 0.12]), box(0.66, 0.02, 0.14, s * 0.44, 0.4, -0.16, GLASS, [0, s * 0.3, s * 0.08])])],
  beetle: (m, k) => [box(0.5, 0.26, 0.66, 0, 0.3, 0, k), ...both(s => [
    dome(0.3, s * 0.42, 0.34, -0.12, m, [0, 0, s * -0.7]), box(0.62, 0.03, 0.3, s * 0.62, 0.24, -0.05, GLASS, [0, 0, s * 0.05]),
    cyl(0.09, 0.12, 0.14, s * 0.3, 0.13, 0.1, DARK)])],
}

/** 몸통의 높이, 반폭, 뒷면까지의 거리. 무기와 보조 부품을 붙일 자리를 정한다. */
type Size = { h: number; half: number; back: number }
const BODY_SIZE: Record<string, Size> = {
  sentry: { h: 0.4, half: 0.22, back: 0.19 }, shield: { h: 0.52, half: 0.36, back: 0.22 }, herald: { h: 0.38, half: 0.16, back: 0.14 },
  porter: { h: 0.44, half: 0.34, back: 0.3 }, watchtower: { h: 0.46, half: 0.2, back: 0.12 }, granary: { h: 0.56, half: 0.36, back: 0.38 },
}
const BODY_SHAPE: Record<string, (main: number, dark: number) => Shape[]> = {
  sentry: (m, k) => [box(0.42, 0.36, 0.38, 0, 0.18, 0, m), cyl(0.1, 0.1, 0.06, 0, 0.22, 0.2, GLASS, FWD), box(0.3, 0.06, 0.28, 0, 0.38, 0, k)],
  shield: (m, k) => [box(0.66, 0.5, 0.36, 0, 0.25, -0.04, k), box(0.84, 0.6, 0.09, 0, 0.27, 0.24, m), box(0.12, 0.44, 0.04, 0, 0.27, 0.3, PALE), box(0.34, 0.07, 0.03, 0, 0.44, 0.31, GLASS)],
  herald: (m, k) => [box(0.28, 0.34, 0.28, 0, 0.17, 0, m), ...both(s => [ball(0.11, s * 0.1, 0.36, 0.12, GLASS)]), cyl(0.012, 0.02, 0.6, 0, 0.66, -0.1, DARK), ball(0.045, 0, 0.97, -0.1, BRASS), box(0.2, 0.06, 0.2, 0, 0.35, -0.04, k)],
  porter: (m, k) => [cyl(0.3, 0.24, 0.42, 0, 0.21, 0, m), box(0.72, 0.16, 0.3, 0, 0.38, 0, k), box(0.24, 0.08, 0.04, 0, 0.26, 0.28, GLASS)],
  watchtower: (m, k) => [box(0.24, 0.4, 0.24, 0, 0.2, 0, m), box(0.46, 0.05, 0.46, 0, 0.42, 0, k), ...both(s => [box(0.03, 0.12, 0.46, s * 0.23, 0.5, 0, PALE)]), box(0.14, 0.08, 0.03, 0, 0.28, 0.13, GLASS)],
  granary: (m, k) => [cyl(0.36, 0.38, 0.46, 0, 0.23, 0, m, undefined, 12), cyl(0.38, 0.38, 0.05, 0, 0.14, 0, k, undefined, 12), cyl(0.2, 0.38, 0.12, 0, 0.51, 0, k, undefined, 12), box(0.26, 0.09, 0.04, 0, 0.32, 0.36, GLASS)],
}
const WEAPON_SHAPE: Record<string, (size: Size, main: number, dark: number) => Shape[]> = {
  drill: ({ h, half }, _m, k) => both(s => [box(0.15, 0.17, 0.3, s * (half + 0.12), h * 0.55, 0.06, k), cyl(0.15, 0.15, 0.08, s * (half + 0.12), h * 0.55, 0.24, STEEL, FWD), cyl(0, 0.14, 0.4, s * (half + 0.12), h * 0.55, 0.47, BRASS, FWD, 6)]),
  rapid: ({ h, half }, _m, k) => both(s => [box(0.13, 0.17, 0.26, s * (half + 0.1), h * 0.55, 0.04, k), ...[-0.035, 0.035].map(d => cyl(0.025, 0.025, 0.36, s * (half + 0.1) + d, h * 0.55, 0.32, DARK, FWD, 6))]),
  twin: ({ h, half }, _m, k) => both(s => [box(0.17, 0.17, 0.32, s * (half + 0.02), h + 0.08, -0.02, k), cyl(0.05, 0.06, 0.46, s * (half + 0.02), h + 0.09, 0.32, DARK, FWD), cyl(0.07, 0.07, 0.08, s * (half + 0.02), h + 0.09, 0.54, STEEL, FWD)]),
  flak: ({ h, half }, _m, k) => both(s => [box(0.27, 0.27, 0.34, s * (half + 0.08), h + 0.17, 0, k, [-0.5, 0, 0]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) =>
    cyl(0, 0.05, 0.14, s * (half + 0.08) + a * 0.065, h + 0.27 + b * 0.055, 0.2 - b * 0.03, PALE, [Math.PI / 2 - 0.5, 0, 0], 6))]),
  sniper: ({ h }, _m, k) => [box(0.2, 0.2, 0.42, 0, h + 0.14, -0.08, k), cyl(0.035, 0.05, 1.1, 0, h + 0.17, 0.62, DARK, FWD), box(0.11, 0.1, 0.14, 0, h + 0.17, 1.14, STEEL), cyl(0.05, 0.05, 0.24, 0, h + 0.3, -0.04, GLASS, FWD)],
  mortar: ({ h }, m, k) => [box(0.38, 0.12, 0.36, 0, h + 0.07, 0, k), cyl(0.18, 0.15, 0.56, 0, h + 0.32, 0.12, m, [0.7, 0, 0], 12), cyl(0.2, 0.2, 0.07, 0, h + 0.53, 0.3, DARK, [0.7, 0, 0], 12)],
}
const SUPPORT_SHAPE: Record<string, (size: Size) => Shape[]> = {
  saver: ({ h, back }) => [box(0.2, 0.24, 0.12, 0, h * 0.5, -back - 0.06, BRASS), box(0.08, 0.04, 0.06, 0, h * 0.5 + 0.14, -back - 0.06, DARK)],
  plate: ({ h, half }) => both(s => [box(0.05, h * 0.8, 0.42, s * (half + 0.02), h * 0.42, -0.04, PALE)]),
  amp: ({ h, back }) => [cyl(0.05, 0.05, 0.36, 0, h * 0.6, -back - 0.1, DARK), ...[0.45, 0.65, 0.85].map(f => cyl(0.11, 0.11, 0.05, 0, h * f, -back - 0.1, 0xe0672e))],
  scope: ({ h }) => [cyl(0.02, 0.02, 0.4, -0.14, h + 0.18, -0.18, DARK), cyl(0.09, 0.06, 0.24, -0.14, h + 0.4, -0.12, GLASS, FWD)],
}

export const MECH_MATERIAL = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
const cache = new Map<string, THREE.BufferGeometry>()
function merged(key: string, make: () => Shape[]): THREE.BufferGeometry {
  let g = cache.get(key)
  if (!g) { g = mergeGeometries(make()); cache.set(key, g) }
  return g
}

/** 공용 자원이 떠난 화면의 렌더러를 붙잡지 않게 놓아준다. 다시 그리면 알아서 올라간다. */
export function releaseMechs(): void {
  for (const g of cache.values()) g.dispose()
  MECH_MATERIAL.dispose()
  releaseModels()
}

/** 직접 만든 무기와 보조장치의 원점. 양옆에 붙는 것은 +x쪽 하나만 만들고 반대쪽은 뒤집어 쓴다. */
const ANCHOR: Record<string, (size: Size) => { at: Rot; pair?: boolean }> = {
  arm: ({ h, half }) => ({ at: [half, h * 0.55, 0], pair: true }),
  shoulder: ({ h, half }) => ({ at: [half, h, 0], pair: true }),
  tower: ({ h }) => ({ at: [0, h, 0] }),
  saver: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  amp: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  plate: ({ h, half }) => ({ at: [half, h * 0.42, 0], pair: true }),
  scope: ({ h }) => ({ at: [0, h, 0] }),
}

export function buildMech(b: Partial<Build>, side: Side): THREE.Group {
  const root = new THREE.Group(), main = SIDE_COLOR[side], dark = SIDE_DARK[side]
  /** 코드로 그린 부품은 한 메시로 합치고, 직접 만든 모델은 그 아래에 매단다. */
  const add = (name: string, y: number, key: string, shapes: (() => Shape[])[]): THREE.Object3D => {
    const o = shapes.length ? new THREE.Mesh(merged(key, () => shapes.flatMap(f => f())), MECH_MATERIAL) : new THREE.Group()
    o.name = name; o.position.y = y; o.castShadow = true
    root.add(o)
    return o
  }
  const leg = b.leg && LEGS[b.leg] ? b.leg : undefined
  if (leg) {
    const own = hasModel(leg), lower = add('lower', 0, `${side}/${leg}`, own ? [] : [() => LEG_SHAPE[leg](main, dark)])
    if (own) attachModel(lower, leg, main, 0, 0, 0)
  }
  if (!b.body && !b.weapon && !b.support) return root
  const size = BODY_SIZE[b.body ?? ''] ?? { h: 0.2, half: 0.2, back: 0.2 }
  const body = b.body && BODIES[b.body] ? b.body : '', weapon = b.weapon && WEAPONS[b.weapon] ? b.weapon : '', support = b.support && SUPPORTS[b.support] ? b.support : ''
  const shapes: (() => Shape[])[] = [], drawn: string[] = []
  const draw = (id: string, f: () => Shape[]) => { if (id && !hasModel(id)) { shapes.push(f); drawn.push(id) } }
  draw(body, () => BODY_SHAPE[body](main, dark))
  draw(weapon, () => WEAPON_SHAPE[weapon](size, main, dark))
  draw(support, () => SUPPORT_SHAPE[support](size))
  const upper = add('upper', leg ? LEG_TOP[leg] : 0.5, `${side}/${body}/${drawn.join('/')}`, shapes)
  if (hasModel(body)) attachModel(upper, body, main, 0, 0, 0)
  for (const [id, anchor] of [[weapon, weapon && WEAPONS[weapon].mount], [support, support]]) {
    if (!hasModel(id)) continue
    const { at: [x, y, z], pair } = ANCHOR[anchor](size)
    attachModel(upper, id, main, x, y, z)
    if (pair) attachModel(upper, id, main, -x, y, z, true)
  }
  return root
}
