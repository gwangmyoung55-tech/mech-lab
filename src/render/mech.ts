import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BODIES, LEGS, SUPPORTS, WEAPONS } from '../data/parts.ts'
import type { Build } from '../sim/assembly.ts'
import { PAINTS } from './paint.ts'
import { grip } from './motion.ts'
import { attachModels, hasModel, modelPieces, type Placed, releaseModels } from './models.ts'

/** 앞은 +z, 바닥은 y=0. 움직임이 다른 곳만 조각으로 나누고 나머지는 합쳐, 유닛 하나가 6덩어리를 넘지 않게 한다. */
const STEEL = 0x55605c, DARK = 0x2a3330, PALE = 0xe9e4d0, BRASS = 0xe0a32e, GLASS = 0xbfe6ea, HOT = 0xe0672e, GREEN = 0x3f9a5a

const { PI } = Math, H = PI / 2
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
/** 가운데가 부르고 끝이 [tx, tz]로 휘는 불길 한 줄기 */
const flare = (r: number, h: number, x: number, y: number, z: number, c: number, mid: [number, number], tx: number, tz: number) => {
  const g = new THREE.CylinderGeometry(0, r * 0.6, h, 5, 3), p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / h + 0.5, k = t > 0.2 && t < 0.5 ? r / (r * 0.6 * (1 - t)) : 1
    p.setX(i, p.getX(i) * k + (t > 0.2 && t < 0.5 ? mid[0] : t * t * tx)); p.setZ(i, p.getZ(i) * k + (t > 0.2 && t < 0.5 ? mid[1] : t * t * tz))
  }
  g.computeVertexNormals()
  return place(g, x, y + h / 2, z, c)
}
const both = (f: (s: 1 | -1) => Shape[]): Shape[] => [...f(1), ...f(-1)]

/** 하체 윗면의 높이 */
const LEG_TOP: Record<string, number> = { hopper: 0.78, biped: 0.76, crab: 0.46, track: 0.46, dragonfly: 0.42, beetle: 0.46, wheel: 0.74, strider: 0.62, centipede: 0.46, spider: 0.66, snail: 0.44, lizard: 0.59, moth: 0.44, cicada: 0.455 }
/** at은 조각이 도는 축의 위치. 모양의 좌표는 하체(또는 상체) 기준 그대로 적는다. */
type Piece = { name: string; at: Rot; shapes: Shape[] }
const LEG_PIECES: Record<string, (main: number, dark: number) => Piece[]> = {
  hopper: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.34, 0.14, 0.3, 0, 0.72, 0, k)] },
    { name: 'legA', at: [0, 0.72, 0], shapes: both(s => [
      box(0.11, 0.46, 0.14, s * 0.24, 0.6, -0.14, m, [0.75, 0, 0]),
      box(0.08, 0.5, 0.1, s * 0.24, 0.25, -0.17, STEEL, [-0.5, 0, 0]),
      box(0.15, 0.07, 0.34, s * 0.24, 0.035, 0, DARK)]) }],
  biped: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.46, 0.16, 0.34, 0, 0.58, 0, k)] },
    ...([1, -1] as const).map((s): Piece => ({ name: s > 0 ? 'legA' : 'legB', at: [s * 0.2, 0.56, 0], shapes: [
      box(0.2, 0.42, 0.22, s * 0.2, 0.36, 0, m), box(0.25, 0.14, 0.42, s * 0.2, 0.07, 0.04, DARK)] }))],
  crab: (m, k) => {
    // 세 다리씩 묶는다: 한쪽의 앞뒤와 반대쪽의 가운데
    const leg = (s: number, z: number) => [box(0.34, 0.08, 0.1, s * 0.46, 0.44, z, k, [0, 0, s * 0.35]), box(0.08, 0.46, 0.08, s * 0.64, 0.23, z * 1.35, DARK, [0, 0, s * 0.2])]
    return [
      { name: 'hull', at: [0, 0, 0], shapes: [box(0.66, 0.2, 0.56, 0, 0.36, 0, m), box(0.4, 0.08, 0.36, 0, 0.44, 0, k)] },
      { name: 'legA', at: [0, 0.4, 0], shapes: [...leg(1, 0.3), ...leg(1, -0.3), ...leg(-1, 0)] },
      { name: 'legB', at: [0, 0.4, 0], shapes: [...leg(-1, 0.3), ...leg(-1, -0.3), ...leg(1, 0)] }]
  },
  track: (m, k) => [{ name: 'hull', at: [0, 0, 0], shapes: [box(0.5, 0.24, 0.72, 0, 0.33, 0, m), ...both(s => [
    box(0.22, 0.28, 0.66, s * 0.36, 0.2, 0, DARK),
    cyl(0.14, 0.14, 0.22, s * 0.36, 0.2, 0.33, DARK, [0, 0, Math.PI / 2]), cyl(0.14, 0.14, 0.22, s * 0.36, 0.2, -0.33, DARK, [0, 0, Math.PI / 2]),
    box(0.24, 0.05, 0.6, s * 0.36, 0.37, 0, k)])] }],
  moth: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.24, 0.18, 0.84, 0, 0.34, 0, k), box(0.2, 0.06, 0.46, 0, 0.22, 0, DARK), ...both(s => [box(0.03, 0.03, 0.38, s * 0.13, 0.015, 0, DARK), box(0.03, 0.22, 0.05, s * 0.13, 0.13, 0, DARK)])] },
    ...([1, -1] as const).map((s): Piece => ({ name: s > 0 ? 'wingA' : 'wingB', at: [s * 0.12, 0.38, 0], shapes: [box(0.78, 0.03, 0.42, s * 0.5, 0.38, -0.08, m, [0, s * 0.35, 0])] }))],
  cicada: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.34, 0.26, 0.8, 0, 0.3, -0.04, k), ...both(s => [0.2, -0.2].map(z => box(0.05, 0.3, 0.06, s * 0.27, 0.13, z, DARK, [0, 0, s * 0.5])))] },
    ...([1, -1] as const).map((s): Piece => ({ name: s > 0 ? 'wingA' : 'wingB', at: [s * 0.14, 0.42, 0], shapes: [box(0.7, 0.02, 0.2, s * 0.42, 0.43, -0.2, m, [0, s * 0.7, 0])] }))],
  dragonfly: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.26, 0.2, 0.5, 0, 0.3, 0, m), cyl(0.04, 0.09, 0.72, 0, 0.32, -0.55, k, FWD), ...both(s => [
      box(0.03, 0.28, 0.03, s * 0.13, 0.13, 0.14, DARK, [0, 0, s * 0.3]), box(0.05, 0.03, 0.4, s * 0.17, 0.015, 0.06, DARK)])] },
    ...([1, -1] as const).map((s): Piece => ({ name: s > 0 ? 'wingA' : 'wingB', at: [s * 0.12, 0.4, 0], shapes: [
      box(0.78, 0.02, 0.16, s * 0.5, 0.42, 0.12, GLASS, [0, s * -0.25, s * 0.12]), box(0.66, 0.02, 0.14, s * 0.44, 0.4, -0.16, GLASS, [0, s * 0.3, s * 0.08])] }))],
  beetle: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.5, 0.26, 0.66, 0, 0.3, 0, k), ...both(s => [
      dome(0.3, s * 0.42, 0.34, -0.12, m, [0, 0, s * -0.7]), cyl(0.09, 0.12, 0.14, s * 0.3, 0.13, 0.1, DARK)])] },
    ...([1, -1] as const).map((s): Piece => ({ name: s > 0 ? 'wingA' : 'wingB', at: [s * 0.3, 0.24, 0], shapes: [
      box(0.62, 0.03, 0.3, s * 0.62, 0.24, -0.05, GLASS, [0, 0, s * 0.05])] }))],
  wheel: (m, k) => [
    { name: 'hull', at: [0, 0, 0], shapes: [box(0.32, 0.08, 0.4, 0, 0.7, 0, k), ...both(s => [box(0.05, 0.44, 0.2, s * 0.15, 0.52, 0, m)])] },
    { name: 'legA', at: [0, 0.36, 0], shapes: [cyl(0.36, 0.36, 0.16, 0, 0.36, 0, DARK, [0, 0, Math.PI / 2], 16), box(0.2, 0.44, 0.06, 0, 0.36, 0, STEEL)] }],
  strider: (m, k) => {
    const leg = (s: number, z: number) => [box(0.4, 0.06, 0.07, s * 0.36, 0.62, z, m, [0, 0, s * 0.45]), box(0.05, 0.75, 0.05, s * 0.7, 0.37, z * 1.8, DARK, [0, 0, s * 0.46]), box(0.28, 0.05, 0.2, s * 0.86, 0.035, z * 2, k)]
    return [
      { name: 'hull', at: [0, 0, 0], shapes: [box(0.34, 0.14, 0.5, 0, 0.55, 0, k)] },
      { name: 'legA', at: [0, 0.55, 0], shapes: [...leg(1, 0.2), ...leg(-1, -0.2)] }, { name: 'legB', at: [0, 0.55, 0], shapes: [...leg(-1, 0.2), ...leg(1, -0.2)] }]
  },
  centipede: (m, k) => {
    const zs = [0.44, 0.22, 0, -0.22, -0.44], legs = (odd: number) => both(s => zs.flatMap((z, i) => (i % 2 === (s > 0 ? odd : 1 - odd) ? [box(0.07, 0.34, 0.07, s * 0.36, 0.17, z, DARK, [0, 0, s * 0.3])] : [])))
    return [
      { name: 'hull', at: [0, 0, 0], shapes: [...zs.map((z, i) => box(0.44, 0.24, 0.2, 0, 0.33, z, i % 2 ? k : m)), box(0.24, 0.16, 0.2, 0, 0.27, 0.62, k)] },
      { name: 'legA', at: [0, 0.3, 0], shapes: legs(0) }, { name: 'legB', at: [0, 0.3, 0], shapes: legs(1) }]
  },
  spider: (m, k) => {
    const zs = [0.16, 0.05, -0.05, -0.16], legs = (odd: number) => both(s => zs.flatMap((z, i) => (i % 2 === (s > 0 ? odd : 1 - odd) ? [box(0.4, 0.06, 0.06, s * 0.34, 0.72, z * 1.6, m, [0, 0, s * 0.9]), box(0.05, 0.86, 0.05, s * 0.56, 0.44, z * 3, DARK, [0, 0, s * 0.2])] : [])))
    return [
      { name: 'hull', at: [0, 0, 0], shapes: [box(0.42, 0.2, 0.42, 0, 0.56, 0.02, k), box(0.3, 0.26, 0.36, 0, 0.58, -0.42, m)] },
      { name: 'legA', at: [0, 0.55, 0], shapes: legs(0) }, { name: 'legB', at: [0, 0.55, 0], shapes: legs(1) }]
  },
  snail: (m, k) => [{ name: 'hull', at: [0, 0, 0], shapes: [box(0.9, 0.16, 1.1, 0, 0.12, 0, DARK), box(0.64, 0.24, 0.78, 0, 0.32, -0.02, m), ...both(s => [box(0.08, 0.16, 0.8, s * 0.42, 0.25, 0, k), cyl(0.015, 0.015, 0.26, s * 0.13, 0.45, 0.42, STEEL, [0.5, 0, 0]), cyl(0.08, 0.09, 0.2, s * 0.19, 0.23, -0.55, STEEL, FWD)])] }],
  lizard: (m, k) => {
    const leg = (s: number, z: number) => [box(0.24, 0.1, 0.1, s * 0.26, 0.44, z, m), box(0.08, 0.42, 0.09, s * 0.35, 0.21, z, DARK)]
    return [
      { name: 'hull', at: [0, 0, 0], shapes: [box(0.28, 0.2, 0.56, 0, 0.47, 0, k), box(0.18, 0.14, 0.34, 0, 0.45, 0.44, m)] },
      { name: 'legA', at: [0, 0.46, 0], shapes: [...leg(1, 0.2), ...leg(-1, -0.2)] }, { name: 'legB', at: [0, 0.46, 0], shapes: [...leg(-1, 0.2), ...leg(1, -0.2)] },
      { name: 'tail', at: [0, 0.47, -0.28], shapes: [0, 1, 2, 3].map(i => box(0.16 - i * 0.03, 0.14 - i * 0.025, 0.2, 0, 0.45 - i * 0.03, -0.38 - i * 0.18, i % 2 ? m : k)) }]
  },
}

/** 몸통의 높이, 반폭, 뒷면까지의 거리. 무기와 보조 부품을 붙일 자리를 정한다. */
type Size = { h: number; half: number; back: number }
const BODY_SIZE: Record<string, Size> = {
  sentry: { h: 0.52, half: 0.22, back: 0.3 }, shield: { h: 0.52, half: 0.36, back: 0.22 }, herald: { h: 0.38, half: 0.16, back: 0.14 },
  porter: { h: 0.55, half: 0.37, back: 0.36 }, watchtower: { h: 0.5, half: 0.2, back: 0.24 }, granary: { h: 0.56, half: 0.36, back: 0.38 },
  brawler: { h: 0.46, half: 0.32, back: 0.22 }, turtle: { h: 0.5, half: 0.34, back: 0.4 }, candle: { h: 0.42, half: 0.2, back: 0.17 },
  urchin: { h: 0.48, half: 0.34, back: 0.31 }, jar: { h: 0.5, half: 0.29, back: 0.29 }, drummer: { h: 0.42, half: 0.24, back: 0.18 },
  goblin: { h: 0.4, half: 0.2, back: 0.2 }, junker: { h: 0.49, half: 0.33, back: 0.23 }, hive: { h: 0.5, half: 0.34, back: 0.29 },
  marksman: { h: 0.46, half: 0.2, back: 0.16 }, raccoon: { h: 0.46, half: 0.23, back: 0.18 }, can: { h: 0.5, half: 0.19, back: 0.17 }, bull: { h: 0.56, half: 0.34, back: 0.26 },
}
const BODY_SHAPE: Record<string, (main: number, dark: number) => Shape[]> = {
  marksman: (m, k) => [cyl(0.07, 0.09, 0.2, 0, 0.1, 0, DARK), box(0.3, 0.24, 0.2, 0, 0.32, 0, k), box(0.12, 0.15, 0.15, 0, 0.55, 0.01, m), box(0.08, 0.025, 0.02, 0, 0.56, 0.09, GLASS), box(0.26, 0.5, 0.025, 0, 0.16, -0.18, k), ...both(s => [box(0.09, 0.19, 0.22, s * 0.23, 0.38, 0, m)])],
  raccoon: (m, k) => [cyl(0.08, 0.1, 0.18, 0, 0.09, 0, DARK), box(0.34, 0.26, 0.24, 0, 0.31, 0, k), box(0.17, 0.15, 0.17, 0, 0.55, 0.02, m), box(0.19, 0.045, 0.03, 0, 0.56, 0.105, DARK), ...both(s => [box(0.035, 0.025, 0.02, s * 0.045, 0.56, 0.12, GLASS), cyl(0, 0.04, 0.09, s * 0.065, 0.665, 0, m, undefined, 4), box(0.08, 0.16, 0.2, s * 0.24, 0.36, 0, m), box(0.1, 0.1, 0.16, s * 0.09, 0.28, 0.13, m)]), ...[0, 1, 2].map(i => cyl(0.07 - i * 0.012, 0.075 - i * 0.012, 0.12, 0, 0.16 + i * 0.03, -0.2 - i * 0.11, i % 2 ? m : DARK, FWD, 8))],
  can: (m, k) => [cyl(0.07, 0.09, 0.14, 0, 0.07, 0, DARK), cyl(0.17, 0.15, 0.3, 0, 0.29, -0.01, m, undefined, 12), cyl(0.18, 0.18, 0.03, 0, 0.43, -0.01, STEEL, undefined, 12), cyl(0.18, 0.18, 0.025, 0, 0.2, -0.01, k, undefined, 12), box(0.13, 0.12, 0.13, 0, 0.44, 0.17, k), box(0.09, 0.03, 0.02, 0, 0.45, 0.24, GLASS), ...both(s => [box(0.07, 0.09, 0.12, s * 0.2, 0.37, 0, k), box(0.05, 0.2, 0.06, s * 0.21, 0.24, 0.02, STEEL)])],
  bull: (m, k) => [box(0.24, 0.18, 0.22, 0, 0.09, 0, DARK), box(0.52, 0.32, 0.36, 0, 0.36, -0.02, k), box(0.34, 0.2, 0.08, 0, 0.36, 0.18, m), box(0.17, 0.16, 0.18, 0, 0.5, 0.25, m), box(0.12, 0.03, 0.02, 0, 0.52, 0.345, GLASS), box(0.1, 0.05, 0.05, 0, 0.43, 0.34, STEEL), ...both(s => [cyl(0, 0.045, 0.26, s * 0.16, 0.62, 0.3, PALE, [0.5, 0, -s * 0.7], 6), box(0.18, 0.24, 0.36, s * 0.33, 0.42, 0, m, [0, 0, -s * 0.12]), box(0.1, 0.24, 0.12, s * 0.36, 0.2, 0.04, STEEL)])],
  sentry: (m, k) => [box(0.42, 0.36, 0.38, 0, 0.18, 0, m), cyl(0.1, 0.1, 0.06, 0, 0.22, 0.2, GLASS, FWD), box(0.3, 0.06, 0.28, 0, 0.38, 0, k)],
  shield: (m, k) => [box(0.66, 0.5, 0.36, 0, 0.25, -0.04, k), box(0.84, 0.6, 0.09, 0, 0.27, 0.24, m), box(0.12, 0.44, 0.04, 0, 0.27, 0.3, PALE), box(0.34, 0.07, 0.03, 0, 0.44, 0.31, GLASS)],
  herald: (m, k) => [box(0.28, 0.34, 0.28, 0, 0.17, 0, m), ...both(s => [ball(0.11, s * 0.1, 0.36, 0.12, GLASS)]), cyl(0.012, 0.02, 0.6, 0, 0.66, -0.1, DARK), ball(0.045, 0, 0.97, -0.1, BRASS), box(0.2, 0.06, 0.2, 0, 0.35, -0.04, k)],
  porter: (m, k) => [cyl(0.3, 0.24, 0.42, 0, 0.21, 0, m), box(0.72, 0.16, 0.3, 0, 0.38, 0, k), box(0.24, 0.08, 0.04, 0, 0.26, 0.28, GLASS)],
  watchtower: (m, k) => [box(0.24, 0.4, 0.24, 0, 0.2, 0, m), box(0.46, 0.05, 0.46, 0, 0.42, 0, k), ...both(s => [box(0.03, 0.12, 0.46, s * 0.23, 0.5, 0, PALE)]), box(0.14, 0.08, 0.03, 0, 0.28, 0.13, GLASS)],
  granary: (m, k) => [cyl(0.36, 0.38, 0.46, 0, 0.23, 0, m, undefined, 12), cyl(0.38, 0.38, 0.05, 0, 0.14, 0, k, undefined, 12), cyl(0.2, 0.38, 0.12, 0, 0.51, 0, k, undefined, 12), box(0.26, 0.09, 0.04, 0, 0.32, 0.36, GLASS)],
  brawler: (m, k) => [box(0.5, 0.4, 0.34, 0, 0.22, 0, k), box(0.18, 0.14, 0.2, 0, 0.47, 0.06, m), box(0.14, 0.03, 0.03, 0, 0.48, 0.17, GLASS), ...both(s => [box(0.18, 0.24, 0.36, s * 0.27, 0.38, 0, m, [0, 0, -s * 0.18])])],
  turtle: (m, k) => [box(0.48, 0.28, 0.4, 0, 0.18, 0, k), cyl(0.2, 0.37, 0.22, 0, 0.39, -0.08, m, [-0.3, 0, 0], 10), box(0.15, 0.11, 0.18, 0, 0.27, 0.28, m), box(0.16, 0.03, 0.05, 0, 0.29, 0.35, GLASS)],
  candle: (m, k) => [cyl(0.24, 0.17, 0.06, 0, 0.09, 0, k, undefined, 10), cyl(0.145, 0.165, 0.26, 0, 0.24, 0, m, undefined, 10), cyl(0.17, 0.13, 0.05, 0, 0.385, 0, k, undefined, 10), box(0.13, 0.05, 0.04, 0, 0.21, 0.16, GLASS)],
  urchin: (m, k) => [box(0.5, 0.38, 0.44, 0, 0.25, -0.06, k), box(0.36, 0.1, 0.3, 0, 0.44, 0.02, m), box(0.16, 0.13, 0.2, 0, 0.25, 0.25, m), box(0.17, 0.03, 0.05, 0, 0.29, 0.31, GLASS)],
  jar: (m, k) => [cyl(0.27, 0.17, 0.2, 0, 0.15, 0, m, undefined, 12), cyl(0.18, 0.28, 0.18, 0, 0.35, 0, m, undefined, 12), cyl(0.21, 0.19, 0.06, 0, 0.47, 0, k, undefined, 12), box(0.2, 0.05, 0.06, 0, 0.24, 0.27, GLASS)],
  goblin: (m, k) => [box(0.28, 0.32, 0.26, 0, 0.2, -0.01, k), box(0.2, 0.22, 0.08, 0, 0.24, 0.14, m), ...both(s => [cyl(0, 0.035, 0.24, s * 0.1, 0.48, 0.04, BRASS, [0, 0, -s * 0.25], 5), box(0.16, 0.05, 0.03, s * 0.2, 0.31, 0.02, m, [0, 0, s * 0.5]), box(0.05, 0.025, 0.02, s * 0.05, 0.26, 0.185, GLASS)])],
  junker: (m, k) => [box(0.36, 0.38, 0.4, 0, 0.25, 0, k), cyl(0.17, 0.19, 0.05, 0, 0.46, 0, STEEL, undefined, 10), box(0.2, 0.05, 0.05, 0, 0.33, 0.2, GLASS), box(0.05, 0.05, 0.24, 0, 0.1, 0.32, BRASS), ...both(s => [box(0.13, 0.24, 0.34, s * 0.265, 0.28, -0.03, m), box(0.09, 0.06, 0.1, s * 0.27, 0.42, 0, STEEL, [0.4, 0.3, 0.3])])],
  hive: (m, k) => [cyl(0.29, 0.21, 0.2, 0, 0.16, 0, m, undefined, 6), cyl(0.19, 0.28, 0.2, 0, 0.36, 0, m, undefined, 6), cyl(0.27, 0.27, 0.03, 0, 0.26, 0, k, undefined, 6), cyl(0.18, 0.2, 0.05, 0, 0.475, 0, k, undefined, 10), cyl(0.05, 0.05, 0.04, 0, 0.27, 0.25, BRASS, FWD, 6), ...both(s => [cyl(0.12, 0.12, 0.1, s * 0.29, 0.27, 0, BRASS, [0, 0, H], 6)])],
  drummer: (m, k) => [box(0.34, 0.34, 0.28, 0, 0.2, 0, k), cyl(0.21, 0.18, 0.18, 0, 0.5, -0.02, m, [0.45, 0, 0], 12), cyl(0.185, 0.185, 0.02, 0, 0.585, 0.02, PALE, [0.45, 0, 0], 12), box(0.18, 0.04, 0.04, 0, 0.26, 0.15, GLASS)],
}
/** 스스로 빛나는 불꽃과 화난 눈 */
export const LIT_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true })
/** 체력에 따라 움직이거나 나타나는 조각. 자리는 상체 기준 */
const EXTRA: Record<string, (main: number) => [string, Rot, Shape[]][]> = {
  brawler: () => [['rage', [0, 0, 0], [
    ...both(s => [box(0.055, 0.018, 0.02, s * 0.038, 0.508, 0.142, 0xff3b1c, [0, s * 0.5, s * 0.4]), box(0.016, 0.16, 0.03, s * 0.026, 0.27, 0.195, 0xff6a2a), box(0.02, 0.03, 0.2, s * 0.478, 0.33, -0.02, 0xff4a1c),
      box(0.1, 0.02, 0.03, s * 0.12, 0.17, 0.145, 0xff6a2a, [0, 0, s * 0.3]), box(0.07, 0.03, 0.16, s * 0.4, 0.44, -0.02, 0xff3b1c, [0, 0, -s * 0.5]), cyl(0, 0.05, 0.22, s * 0.11, 0.6, -0.325, 0xff7a1e, [-0.6, 0, 0], 6)]),
  ]]],
  turtle: main => [['shell', [0, 0.27, -0.02], [
    place(new THREE.SphereGeometry(0.45, 4, 4, 0, PI, 0, PI).scale(1, 0.78, 0.95), 0, 0.27, -0.02, main),
    ...[-PI / 4, 0, PI / 4].map(a => place(new THREE.TorusGeometry(0.455, 0.018, 4, 4, PI).rotateZ(-H).rotateY(-H + a).scale(1, 0.78, 0.95), 0, 0.27, -0.02, DARK)),
    place(new THREE.TorusGeometry(0.455, 0.022, 4, 4, PI).rotateX(H).scale(1, 1, 0.95), 0, 0.27, -0.02, DARK),
  ]]],
  urchin: main => [['spikes', [0, 0.28, -0.08], Array.from({ length: 17 }, (_, i) => {
    // 등과 어깨 위로 부채처럼 뻗는다
    const row = i < 5 ? 0 : i < 11 ? 1 : 2, n = [5, 6, 6][row], k = i - [0, 5, 11][row], a = ((k + 0.5) / n - 0.5) * 2.3, up = [1.25, 0.72, 0.2][row]
    const dir = new THREE.Vector3(Math.sin(a) * Math.cos(up), Math.sin(up), -Math.cos(a) * Math.cos(up)), at = dir.clone().multiplyScalar(0.36).add(new THREE.Vector3(0, 0.28, -0.08))
    const g = new THREE.CylinderGeometry(0, 0.042, 0.32, 5).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir))
    return place(g, at.x, at.y, at.z, k % 2 ? main : PALE)
  })]],
  drummer: () => [['sticks', [0, 0.52, -0.2], both(s => [cyl(0.014, 0.018, 0.34, s * 0.1, 0.64, -0.06, DARK, [1.2, 0, s * 0.25], 5), cyl(0.04, 0.03, 0.08, s * 0.075, 0.7, 0.1, BRASS, [1.2, 0, s * 0.25], 6)])]],
  candle: () => [['flame', [0, 0.43, 0], [
    // 소용돌이치며 솟는 날카로운 불길: 붉은 바깥, 주황, 가운데 노랑
    ...[0, 1, 2, 3, 4, 5].flatMap(i => {
      const a = i * PI / 3, x = Math.sin(a), z = Math.cos(a), h = i % 2 ? 0.3 : 0.42
      return [flare(0.055, h, x * 0.105, 0.44, z * 0.105, i % 2 ? 0xff8a1e : 0xf2481a, [z * 0.05, -x * 0.05], 0.09 * z + 0.02 * x, -0.09 * x + 0.02 * z)]
    }),
    flare(0.105, 0.56, 0, 0.43, 0, 0xff9a24, [0, 0], 0.03, -0.05), flare(0.05, 0.3, 0.05, 0.5, 0.09, 0xffe08a, [0, 0], -0.01, 0.0), flare(0.05, 0.3, -0.07, 0.5, 0.07, 0xffe08a, [0, 0], 0.03, 0.0),
  ]]],
}
type WeaponShape = { /** 몸통에 붙어 움직이지 않는 부분 */ fixed: Shape[]; pieces: Piece[]; /** 총구 위치(상체 기준) */ muzzles: Rot[] }
const pair = (f: (s: 1 | -1) => Piece): Piece[] => [f(1), f(-1)]
type Look = Size & { main: number; dark: number }
/** 양옆에 하나씩 다는 무기. 모양은 총의 축(양옆 x, 높이 y)을 원점으로 적는다. */
function mirrored(x: number, y: number, fixed: () => Shape[], gun: () => Shape[], tip: number, apart: boolean, rise = 0): WeaponShape {
  const at = (s: number, list: Shape[]) => list.map(g => g.translate(s * x, y, 0)), piece = (s: 1 | -1): Piece => ({ name: s > 0 ? 'gunA' : 'gunB', at: [s * x, y, 0], shapes: at(s, gun()) })
  return { fixed: both(s => at(s, fixed())), pieces: apart ? pair(piece) : [{ name: 'gunA', at: [0, y, 0], shapes: both(s => at(s, gun())) }], muzzles: [[x, y + rise, tip], [-x, y + rise, tip]] }
}
/** 손에 드는 무기. 총구는 팔꿈치 아래, 손의 높이에 있다 */
const arms = (s: Look, fixed: () => Shape[], gun: () => Shape[], tip: number, rise: number) => mirrored(s.half + 0.088, s.h * 0.55, fixed, gun, tip, true, rise)
const shoulders = (s: Look, out: number, up: number, fixed: () => Shape[], gun: () => Shape[], tip: number) => mirrored(s.half + out, s.h + up, fixed, gun, tip, false)
const WEAPON_PIECES: Record<string, (size: Size, main: number, dark: number) => WeaponShape> = {
  drill: ({ h, half }, _m, k) => {
    const x = half + 0.088, y = h * 0.55
    return {
      fixed: both(s => [box(0.15, 0.17, 0.3, s * x, y, 0.06, k)]),
      pieces: pair(s => ({ name: s > 0 ? 'gunA' : 'gunB', at: [s * x, y, 0], shapes: [cyl(0.15, 0.15, 0.08, s * x, y, 0.24, STEEL, FWD), cyl(0, 0.14, 0.4, s * x, y, 0.47, BRASS, FWD, 6)] })),
      muzzles: [[x, y - 0.195, 0.72], [-x, y - 0.195, 0.72]],
    }
  },
  rapid: ({ h, half }, _m, k) => {
    const x = half + 0.088, y = h * 0.55
    return {
      fixed: both(s => [box(0.13, 0.17, 0.26, s * x, y, 0.04, k)]),
      pieces: pair(s => ({ name: s > 0 ? 'gunA' : 'gunB', at: [s * x, y, 0], shapes: [-0.035, 0.035].map(d => cyl(0.025, 0.025, 0.36, s * x + d, y, 0.32, DARK, FWD, 6)) })),
      muzzles: [[x, y - 0.14, 0.78], [-x, y - 0.14, 0.78]], // 손에 든 총의 끝
    }
  },
  twin: ({ h, half }, _m, k) => {
    const x = half + 0.02
    return {
      fixed: both(s => [box(0.17, 0.17, 0.32, s * x, h + 0.08, -0.02, k)]),
      pieces: pair(s => ({ name: s > 0 ? 'gunA' : 'gunB', at: [s * x, h + 0.09, 0], shapes: [cyl(0.05, 0.06, 0.46, s * x, h + 0.09, 0.32, DARK, FWD), cyl(0.07, 0.07, 0.08, s * x, h + 0.09, 0.54, STEEL, FWD)] })),
      muzzles: [[x, h + 0.09, 0.58], [-x, h + 0.09, 0.58]],
    }
  },
  flak: ({ h, half }, _m, k) => ({
    fixed: [],
    pieces: [{ name: 'gunA', at: [0, h, 0], shapes: both(s => [box(0.27, 0.27, 0.34, s * (half + 0.08), h + 0.17, 0, k, [-0.5, 0, 0]), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) =>
      cyl(0, 0.05, 0.14, s * (half + 0.08) + a * 0.065, h + 0.27 + b * 0.055, 0.2 - b * 0.03, PALE, [Math.PI / 2 - 0.5, 0, 0], 6))]) }],
    muzzles: [[half + 0.08, h + 0.3, 0.25], [-half - 0.08, h + 0.3, 0.25]],
  }),
  sniper: ({ h }, _m, k) => ({
    fixed: [box(0.2, 0.2, 0.42, 0, h + 0.14, -0.08, k), cyl(0.05, 0.05, 0.24, 0, h + 0.3, -0.04, GLASS, FWD)],
    pieces: [{ name: 'gunA', at: [0, h + 0.17, 0], shapes: [cyl(0.035, 0.05, 1.1, 0, h + 0.17, 0.62, DARK, FWD), box(0.11, 0.1, 0.14, 0, h + 0.17, 1.14, STEEL)] }],
    muzzles: [[0, h + 0.17, 1.22]],
  }),
  mortar: ({ h }, m, k) => ({
    fixed: [box(0.38, 0.12, 0.36, 0, h + 0.07, 0, k)],
    pieces: [{ name: 'gunA', at: [0, h + 0.1, 0], shapes: [cyl(0.18, 0.15, 0.56, 0, h + 0.32, 0.12, m, [0.7, 0, 0], 12), cyl(0.2, 0.2, 0.07, 0, h + 0.53, 0.3, DARK, [0.7, 0, 0], 12)] }],
    muzzles: [[0, h + 0.58, 0.34]],
  }),
}
const MORE_WEAPONS: Record<string, (look: Look) => WeaponShape> = {
  beam: s => shoulders(s, 0.04, 0.14, () => [box(0.15, 0.15, 0.32, 0, 0, -0.08, s.dark)], () => [cyl(0.05, 0.07, 0.26, 0, 0, 0.2, PALE, FWD), ball(0.055, 0, 0, 0.36, HOT)], 0.54),
  rockets: s => shoulders(s, 0.07, 0.17, () => [box(0.06, 0.16, 0.1, 0, -0.1, 0, s.dark)], () => [cyl(0.14, 0.14, 0.34, 0, 0, 0, s.main, FWD, 9), ...[0, 1, 2].map(a => cyl(0, 0.045, 0.16, Math.sin(a * 2.1) * 0.066, Math.cos(a * 2.1) * 0.066, 0.24, PALE, FWD, 6))], 0.3),
  siege: ({ h, main, dark }) => ({
    fixed: [cyl(0.2, 0.23, 0.12, 0, h + 0.05, 0, dark)],
    pieces: [{ name: 'gunA', at: [0, h + 0.23, 0], shapes: [box(0.26, 0.26, 0.4, 0, h + 0.2, -0.1, main, [-0.38, 0, 0]), cyl(0.1, 0.11, 0.9, 0, h + 0.42, 0.46, STEEL, [Math.PI / 2 - 0.38, 0, 0], 10), cyl(0.14, 0.14, 0.18, 0, h + 0.56, 0.8, DARK, [Math.PI / 2 - 0.38, 0, 0], 8)] }],
    muzzles: [[0, h + 0.6, 0.92]],
  }),
  aegis: ({ h, main, dark }) => ({
    fixed: [cyl(0.17, 0.21, 0.1, 0, h + 0.04, 0, dark, undefined, 8), cyl(0.06, 0.12, 0.26, 0, h + 0.2, 0, main, undefined, 8)],
    pieces: [{ name: 'gunA', at: [0, h + 0.42, 0], shapes: [ball(0.1, 0, h + 0.45, 0, GLASS), cyl(0.22, 0.22, 0.05, 0, h + 0.4, 0, PALE, undefined, 12)] }],
    muzzles: [[0, h + 0.45, 0]],
  }),
  flame: s => arms(s, () => [cyl(0.09, 0.09, 0.28, 0, 0.02, -0.12, HOT, FWD)], () => [cyl(0.04, 0.04, 0.2, 0, 0, 0.26, STEEL, FWD, 8), cyl(0.085, 0.04, 0.12, 0, 0, 0.4, DARK, FWD, 8)], 0.64, -0.183),
  hammer: s => ({
    fixed: both(k => [box(0.17, 0.3, 0.18, k * (s.half + 0.088), s.h * 0.55 - 0.08, 0.02, s.dark)]),
    pieces: [{ name: 'gunA', at: [0, 0.25, 0.42], shapes: [cyl(0.03, 0.03, 0.74, 0, 0.28, 0.42, STEEL, undefined, 8), box(0.3, 0.28, 0.4, 0, 0.71, 0.45, s.main), box(0.36, 0.34, 0.08, 0, 0.71, 0.68, STEEL)] }],
    muzzles: [[0, 0.2, 0.95]], // 망치가 땅을 때리는 자리
  }),
  jammer: s => shoulders(s, 0.04, 0.14, () => [box(0.13, 0.13, 0.22, 0, 0, -0.06, s.dark)], () => [cyl(0.15, 0.05, 0.08, 0, 0, 0.18, PALE, FWD), cyl(0.012, 0.03, 0.14, 0, 0, 0.27, 0x8f6cf0, FWD, 6)], 0.36),
  frost: ({ h, main, dark }) => ({
    fixed: [cyl(0.15, 0.19, 0.1, 0, h + 0.04, 0, dark)],
    pieces: [{ name: 'gunA', at: [0, h + 0.24, 0], shapes: [ball(0.16, 0, h + 0.24, -0.1, GLASS), cyl(0.1, 0.09, 0.46, 0, h + 0.32, 0.25, main, [Math.PI / 2 - 0.3, 0, 0], 8)] }],
    muzzles: [[0, h + 0.4, 0.5]],
  }),
  shotgun: s => arms(s, () => [box(0.18, 0.18, 0.3, 0, 0, 0, s.dark)], () => [-0.05, 0.05].map(x => cyl(0.06, 0.05, 0.28, x, 0, 0.29, STEEL, FWD, 8)), 0.67, -0.11),
  lance: s => arms(s, () => [box(0.13, 0.14, 0.36, 0, 0, -0.03, s.dark)], () => [cyl(0.03, 0.03, 0.5, 0, 0, 0.36, STEEL, FWD, 6), cyl(0, 0.06, 0.26, 0, 0, 0.72, PALE, FWD, 4)], 0.95, -0.16),
  harpoon: s => mirrored(s.half + 0.055, s.h * 0.55, () => [box(0.08, 0.17, 0.09, 0, 0.05, -0.02, s.dark)], () => [box(0.09, 0.09, 0.24, 0, -0.045, 0.08, s.main), box(0.065, 0.065, 0.08, 0, -0.045, 0.27, STEEL), cyl(0.012, 0.012, 0.22, 0, 0.067, 0.24, STEEL, FWD, 6), cyl(0, 0.028, 0.1, 0, 0.067, 0.395, PALE, FWD, 4)], 0.44, true),
  scythe: s => shoulders(s, 0.05, 0.08, () => [box(0.1, 0.12, 0.14, 0, -0.02, 0, s.dark)], () => [cyl(0.016, 0.016, 0.56, 0, 0.2, 0, STEEL, undefined, 6), box(0.03, 0.09, 0.3, 0, 0.44, 0.14, PALE, [0.35, 0, 0]), box(0.022, 0.06, 0.2, 0, 0.35, 0.33, 0xc9b8ff, [0.9, 0, 0])], 0.4),
  fist: s => mirrored(s.half + 0.1, s.h * 0.55, () => [box(0.12, 0.2, 0.13, 0, 0.05, -0.04, s.dark)], () => [box(0.16, 0.16, 0.24, 0, 0, 0.1, s.main), cyl(0.05, 0.07, 0.06, 0, 0, -0.05, HOT, FWD, 8), box(0.15, 0.15, 0.13, 0, 0, 0.29, STEEL), ...[-0.05, 0, 0.05].map(y => box(0.16, 0.035, 0.05, 0, y, 0.37, PALE))], 0.42, true),
  tracker: s => shoulders(s, 0.05, 0.13, () => [box(0.1, 0.12, 0.16, 0, -0.06, -0.04, s.dark)], () => [box(0.14, 0.14, 0.4, 0, 0, 0.02, s.main), cyl(0.05, 0.05, 0.1, 0, 0, 0.25, DARK, FWD, 8), cyl(0, 0.04, 0.1, 0, 0, 0.3, BRASS, FWD, 6), box(0.05, 0.05, 0.12, 0, 0.1, 0.08, GLASS)], 0.36),
  popgun: ({ h, main, dark }) => ({
    fixed: [cyl(0.1, 0.13, 0.08, 0, h + 0.03, -0.04, dark)],
    pieces: [{ name: 'gunA', at: [0, h + 0.15, 0], shapes: [box(0.18, 0.15, 0.22, 0, h + 0.15, -0.04, main), ...both(s => [cyl(0.035, 0.035, 0.32, s * 0.05, h + 0.17, 0.2, STEEL, FWD, 8), cyl(0.05, 0.05, 0.05, s * 0.05, h + 0.17, 0.37, BRASS, FWD, 8)]), cyl(0.05, 0.05, 0.03, 0, h + 0.27, -0.02, GLASS, undefined, 8)] }],
    muzzles: [[0.05, h + 0.17, 0.42], [-0.05, h + 0.17, 0.42]],
  }),
  saw: ({ h, main, dark }) => ({
    fixed: [cyl(0.05, 0.1, 0.16, 0, h + 0.07, -0.02, dark, undefined, 8)],
    pieces: [{ name: 'gunA', at: [0, h + 0.18, -0.02], shapes: [cyl(0.42, 0.42, 0.03, 0, h + 0.18, -0.02, STEEL, undefined, 16), cyl(0.15, 0.15, 0.08, 0, h + 0.19, -0.02, main, undefined, 8), ...Array.from({ length: 10 }, (_, i) => box(0.09, 0.028, 0.09, Math.sin(i * 0.628) * 0.43, h + 0.18, -0.02 + Math.cos(i * 0.628) * 0.43, PALE, [0, i * 0.628 + 0.6, 0]))] }],
    muzzles: [[0, h + 0.18, 0.1]],
  }),
  wave: ({ h, main, dark }) => ({
    fixed: [cyl(0.13, 0.17, 0.12, 0, h + 0.05, -0.06, dark, undefined, 8)],
    pieces: [{ name: 'gunA', at: [0, h + 0.24, 0], shapes: [box(0.2, 0.2, 0.26, 0, h + 0.23, -0.1, main), cyl(0.24, 0.08, 0.2, 0, h + 0.23, 0.13, PALE, FWD, 10), cyl(0.18, 0.18, 0.03, 0, h + 0.23, 0.2, GLASS, FWD, 10), ...both(s => [box(0.04, 0.3, 0.1, s * 0.15, h + 0.27, -0.12, STEEL)])] }],
    muzzles: [[0, h + 0.23, 0.26]],
  }),
  leech: s => shoulders(s, 0.04, 0.13, () => [cyl(0.08, 0.08, 0.24, 0, 0, -0.13, GREEN, FWD)], () => [cyl(0.09, 0.06, 0.2, 0, 0, 0.1, s.dark, FWD), ball(0.055, 0, 0, 0.27, GREEN)], 0.36),
  burst: ({ h, main, dark }) => ({
    fixed: [cyl(0.17, 0.2, 0.08, 0, h + 0.03, 0, dark), ...both(s => [cyl(0.1, 0.1, 0.09, s * 0.2, h + 0.18, -0.06, STEEL, [0, 0, Math.PI / 2])])],
    pieces: [{ name: 'gunA', at: [0, h + 0.2, 0], shapes: [box(0.18, 0.18, 0.24, 0, h + 0.2, 0, main, [-0.35, 0, 0]), ...both(s => [-0.045, 0.045].map(y => cyl(0.03, 0.03, 0.5, s * 0.05, h + 0.32 + y, 0.32, DARK, [Math.PI / 2 - 0.35, 0, 0], 6)))] }],
    muzzles: [[0.05, h + 0.41, 0.58], [-0.05, h + 0.41, 0.58]],
  }),
}
const SUPPORT_SHAPE: Record<string, (size: Size) => Shape[]> = {
  saver: ({ h, back }) => [box(0.2, 0.24, 0.12, 0, h * 0.5, -back - 0.06, BRASS), box(0.08, 0.04, 0.06, 0, h * 0.5 + 0.14, -back - 0.06, DARK)],
  plate: ({ h, half }) => both(s => [box(0.05, h * 0.8, 0.42, s * (half + 0.02), h * 0.42, -0.04, PALE)]),
  amp: ({ h, back }) => [cyl(0.05, 0.05, 0.36, 0, h * 0.6, -back - 0.1, DARK), ...[0.45, 0.65, 0.85].map(f => cyl(0.11, 0.11, 0.05, 0, h * f, -back - 0.1, HOT))],
  scope: ({ h }) => [cyl(0.02, 0.02, 0.4, -0.14, h + 0.18, -0.18, DARK), cyl(0.09, 0.06, 0.24, -0.14, h + 0.4, -0.12, GLASS, FWD)],
  repair: ({ h, back }) => [cyl(0.11, 0.11, 0.3, 0, h * 0.5, -back - 0.1, PALE), box(0.14, 0.05, 0.03, 0, h * 0.5, -back - 0.21, GREEN), box(0.05, 0.14, 0.03, 0, h * 0.5, -back - 0.21, GREEN)],
  fin: ({ h, half }) => both(s => [box(0.04, 0.3, 0.26, s * (half + 0.06), h * 0.95, -0.12, BRASS, [-0.35, 0, -s * 0.5])]),
  dash: ({ h, back }) => both(s => [cyl(0.06, 0.06, 0.24, s * 0.1, h * 0.4, -back - 0.1, STEEL, FWD), cyl(0.06, 0.1, 0.1, s * 0.1, h * 0.4, -back - 0.26, HOT, FWD)]),
  overheat: ({ h, back }) => [box(0.28, 0.2, 0.1, 0, h * 0.5, -back - 0.05, DARK), ...[-0.09, 0, 0.09].map(x => box(0.04, 0.22, 0.08, x, h * 0.5, -back - 0.12, HOT)), ...both(s => [cyl(0.03, 0.03, 0.26, s * 0.1, h * 0.5 + 0.2, -back - 0.05, STEEL)])],
  barrel: ({ h, half }) => [cyl(0.03, 0.03, 0.8, half * 0.5, h + 0.1, 0.4, STEEL, FWD), cyl(0.05, 0.05, 0.12, half * 0.5, h + 0.1, 0.82, BRASS, FWD), box(0.08, 0.08, 0.16, half * 0.5, h + 0.06, 0.02, DARK)],
  kit: ({ h, back }) => [box(0.32, 0.26, 0.16, 0, h * 0.5, -back - 0.08, 0x5f8f4e), box(0.34, 0.04, 0.18, 0, h * 0.5 + 0.05, -back - 0.08, PALE), box(0.1, 0.04, 0.04, 0, h * 0.5 + 0.16, -back - 0.08, DARK)],
}

/** 보초 쌍둥이 한 기의 크기(배) */
export const TWIN = 0.8
export const MECH_MATERIAL = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
const cache = new Map<string, THREE.BufferGeometry>()
/** 조각을 합쳐 축 기준으로 옮긴 모양. 같은 조합끼리는 함께 쓴다. */
function merged(key: string, at: Rot, make: () => Shape[]): THREE.BufferGeometry {
  let g = cache.get(key)
  if (!g) { g = mergeGeometries(make())!.translate(-at[0], -at[1], -at[2]); cache.set(key, g) }
  return g
}

/** 공용 자원이 떠난 화면의 렌더러를 붙잡지 않게 놓아준다. 다시 그리면 알아서 올라간다. */
export function releaseMechs(): void {
  for (const g of cache.values()) g.dispose()
  MECH_MATERIAL.dispose(); LIT_MATERIAL.dispose()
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
  repair: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  dash: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  overheat: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  kit: ({ h, back }) => ({ at: [0, h * 0.5, -back] }),
  fin: ({ h, half }) => ({ at: [half, h * 0.95, 0], pair: true }),
  barrel: ({ h }) => ({ at: [0, h, 0] }),
}

const BACK = ['saver', 'amp', 'repair', 'dash', 'overheat', 'kit'], TOP = ['scope', 'barrel']
/** 장사의 보조 부품 둘이 같은 자리에 붙으면 양옆으로 비켜 놓는 거리 */
function shiftOf(ids: string[], i: number): number {
  return ids.length > 1 && [BACK, TOP].some(g => ids.every(id => g.includes(id))) ? (i ? 0.17 : -0.17) : 0
}

/** 하체 묶음 lower와 상체 묶음 upper를 가진 로봇. 조각 이름: hull legA legB wingA wingB / torso gunA gunB */
export function buildMech(b: Partial<Build>, paint: number): THREE.Group {
  const root = new THREE.Group(), { main, dark } = PAINTS[paint]
  const group = (name: string, y: number): THREE.Group => {
    const g = new THREE.Group()
    g.name = name; g.position.y = y; g.userData.y = y; g.rotation.order = 'YXZ'
    root.add(g)
    return g
  }
  const add = (to: THREE.Group, name: string, at: Rot, key: string, make: () => Shape[]) => {
    const m = new THREE.Mesh(merged(`${paint}/${key}/${name}`, at, make), MECH_MATERIAL)
    m.name = name; m.position.set(...at); m.userData.at = at; m.castShadow = true
    to.add(m)
  }
  /** 직접 만든 모델도 이름 붙은 조각에 담아, 코드로 그린 조각처럼 움직이게 한다. */
  const own = (to: THREE.Group, name: string, at: Rot, items: Placed[]): void => {
    const g = new THREE.Group()
    g.name = name; g.position.set(...at); g.userData.at = at
    attachModels(g, items, main); to.add(g)
  }
  const leg = b.leg && LEGS[b.leg] ? b.leg : undefined
  if (leg) {
    const lower = group('lower', 0)
    if (hasModel(leg)) {
      own(lower, 'hull', [0, 0, 0], [{ id: leg, at: [0, 0, 0] }])
      for (const [name, axis] of modelPieces(leg)) own(lower, name, axis.toArray(), [{ id: leg, at: [0, 0, 0], piece: name }])
    } else for (const p of LEG_PIECES[leg](main, dark)) add(lower, p.name, p.at, leg, () => p.shapes)
  }
  if (b.body === 'drone') { // 벌통의 드론. 부품이 아니라 작은 기계 벌이다
    const up = group('upper', 0.35)
    add(up, 'torso', [0, 0, 0], 'drone', () => [
      ball(0.15, 0, 0, -0.02, main), cyl(0.155, 0.155, 0.05, 0, 0, -0.07, BRASS, FWD, 8), cyl(0.02, 0.09, 0.14, 0, -0.01, -0.2, dark, [-H, 0, 0], 6),
      box(0.17, 0.05, 0.07, 0, 0.04, 0.1, main), cyl(0.022, 0.026, 0.2, 0, -0.08, 0.14, STEEL, FWD, 6), cyl(0.018, 0.018, 0.12, 0, 0.17, -0.02, STEEL, undefined, 5),
      ...both(s => [box(0.12, 0.03, 0.05, s * 0.18, 0, -0.02, dark), cyl(0.05, 0.05, 0.05, s * 0.25, 0, -0.02, STEEL, undefined, 6)]),
    ])
    add(up, 'rotor', [0, 0.23, -0.02], 'drone', () => [box(0.56, 0.012, 0.03, 0, 0.23, -0.02, STEEL), box(0.03, 0.012, 0.56, 0, 0.23, -0.02, STEEL)])
    up.userData.muzzles = [new THREE.Vector3(0, -0.08, 0.26)]
    return root
  }
  if (!b.body && !b.weapon && !b.support) return root
  const size = BODY_SIZE[b.body ?? ''] ?? { h: 0.2, half: 0.2, back: 0.2 }
  const upper = group('upper', leg ? LEG_TOP[leg] : 0.5)
  const body = b.body && BODIES[b.body] ? b.body : '', weapon = b.weapon && WEAPONS[b.weapon] ? b.weapon : '', supports = [b.support, b.support2].filter((id): id is string => !!id && !!SUPPORTS[id])
  const gun = weapon ? WEAPON_PIECES[weapon]?.(size, main, dark) ?? MORE_WEAPONS[weapon]({ ...size, main, dark }) : null, drawn = (id: string) => !!id && !hasModel(id)
  const torso = [
    ...(drawn(body) ? BODY_SHAPE[body](main, dark) : []), ...(gun && drawn(weapon) ? gun.fixed : []),
    ...supports.flatMap((id, i) => (drawn(id) ? SUPPORT_SHAPE[id](size).map(s => s.translate(shiftOf(supports, i), 0, 0)) : [])),
  ]
  const key = [body, ...[body, weapon, ...supports].map(id => (drawn(id) ? id : ''))].join('/')
  if (torso.length) add(upper, 'torso', [0, 0, 0], key, () => torso)
  if (gun && drawn(weapon)) for (const p of gun.pieces) add(upper, p.name, p.at, key, () => p.shapes)
  const still: Placed[] = hasModel(body) ? [{ id: body, at: [0, 0, 0] }] : []
  /** 양옆에 붙는 부품은 +x쪽 모델을 뒤집어 하나 더 붙인다. */
  const sides = (id: string, [x, y, z]: Rot, pair = false, piece = ''): Placed[] =>
    [{ id, at: [x, y, z], piece }, ...(pair ? [{ id, at: [-x, y, z] as Rot, flip: true, piece }] : [])]
  if (hasModel(weapon)) {
    // gun 그룹이 있으면 그 부분만 움직이고 나머지는 몸통에 고정한다
    const mount = WEAPONS[weapon].mount, { at, pair } = ANCHOR[mount](size), moving = modelPieces(weapon), [name, axis] = moving.find(([n]) => n === 'gun') ?? ['', new THREE.Vector3()]
    if (name) still.push(...sides(weapon, at, pair))
    const [x, y, z] = [at[0] + axis.x, at[1] + axis.y, at[2] + axis.z]
    if (weapon === 'hammer') { // 한 자루를 두 손으로 쥔다. 두 팔은 자루를 따라 굽는다
      own(upper, 'gunA', [0, axis.y, axis.z], [{ id: weapon, at: [0, 0, 0], piece: name }])
      for (const [n, p] of moving) if (n !== name) for (const [side, flip] of [['A', false], ['B', true]] as const) own(upper, n + side, [(at[0] + p.x) * (flip ? -1 : 1), at[1] + p.y, at[2] + p.z], [{ id: weapon, at: [0, 0, 0], flip, piece: n }])
    } else if (mount === 'arm' || weapon === 'twin') { // 양팔과 쌍발포는 따로 움직인다
      own(upper, 'gunA', [x, y, z], [{ id: weapon, at: [0, 0, 0], piece: name }])
      own(upper, 'gunB', [-x, y, z], [{ id: weapon, at: [0, 0, 0], flip: true, piece: name }])
    } else own(upper, 'gunA', [0, y, z], sides(weapon, [x, 0, 0], pair, name))
  }
  supports.forEach((id, i) => {
    if (!hasModel(id)) return
    const { at: [x, y, z], pair } = ANCHOR[id](size)
    still.push(...sides(id, [x + shiftOf(supports, i), y, z], pair))
  })
  for (const [name, at, shapes] of EXTRA[body]?.(main) ?? []) {
    add(upper, name, at, body, () => shapes)
    const m = upper.children[upper.children.length - 1] as THREE.Mesh
    if (name === 'flame' || name === 'rage') { m.material = LIT_MATERIAL; m.castShadow = false }
    m.visible = name !== 'rage' && name !== 'shell'
  }
  if (still.length) own(upper, 'torso', [0, 0, 0], still)
  if (weapon === 'hammer') grip(upper, Infinity)
  upper.userData.muzzles = (gun?.muzzles ?? [[0, 0.3, 0.3]]).map(v => new THREE.Vector3(...(v as Rot)))
  return root
}
