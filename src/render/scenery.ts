import * as THREE from 'three'
import { DEFAULT_BASE, type BaseBuild } from '../data/baseParts.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { GameMap, MapId } from '../data/map.ts'
import { attachModels, hasModel, modelPieces } from './models.ts'
import { PAINTS } from './paint.ts'

/** 전장과 조립실의 배경. 파랑과 빨강은 진영을 나타내므로 배경에는 쓰지 않는다. */
const FRAME = 0x1b2127, ARMOR = 0x47525c, PANEL = 0x5f6b76, STEEL = 0x333d46, LAMP = 0xffd9a0
type Vec3 = [number, number, number]

/** 도형을 놓고 한 가지 색을 칠한다. 같은 재질끼리 합칠 수 있게 형식을 맞춘다. */
function tinted(g: THREE.BufferGeometry, color: number, at: Vec3 = [0, 0, 0], rot: Vec3 = [0, 0, 0]): THREE.BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g
  o.deleteAttribute('uv')
  o.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).setPosition(...at))
  const c = new THREE.Color(color), n = o.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(a, i * 3)
  return o.setAttribute('color', new THREE.BufferAttribute(a, 3))
}
/** 위로 갈수록 좁아지는 상자. 바닥은 y=0 */
function taper(w: number, h: number, d: number, k: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) if (p.getY(i) > h / 2) p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k)
  g.computeVertexNormals()
  return g
}
const metal = (): THREE.Material => new THREE.MeshPhongMaterial({ vertexColors: true, flatShading: true, specular: 0x2c3238, shininess: 30 })
const glowing = (): THREE.Material => new THREE.MeshBasicMaterial({ vertexColors: true })
const oct = (r0: number, r1: number, h: number, n = 8) => new THREE.CylinderGeometry(r0, r1, h, n).rotateY(Math.PI / n)

/** 늘 같은 무늬가 나오는 난수 */
const random = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647

/** 바닥에 그리는 길 */
const LANES: Record<MapId, number[][][]> = {
  canyon: [[[4, 16], [12, 8.5], [15, 5], [33, 5], [38, 11], [44, 16]], [[4, 16], [44, 16]], [[4, 16], [10, 21], [15, 27], [33, 27], [36, 23.5], [44, 16]]],
  // 변마다 바위 바깥 길과 구멍을 따라 도는 길. 90도씩 돌려 네 번 그린다.
  pit: [0, 1, 2, 3].flatMap(t => [[[10, 10], [24, 8.5], [48, 8.5], [62, 10]], [[10, 10], [15.5, 14.5], [24, 17.5], [48, 17.5], [56.5, 14.5], [62, 10]]].map(p => p.map(([x, y]) => { for (let i = 0; i < t; i++) [x, y] = [72 - y, x]; return [x, y] }))),
  front: [
    [[24, 28], [80, 28]], [[24, 28], [31, 14], [38, 8], [66, 8], [73, 14], [80, 28]], [[24, 28], [31, 42], [38, 48], [66, 48], [73, 42], [80, 28]],
    ...[[9, 12], [9, 44]].flatMap(([x, y]) => [[[x, y], [38, y < 28 ? 8 : 48]], [[104 - x, y], [66, y < 28 ? 8 : 48]]]),
  ],
  factory: [[26, 5], [8, 36], [26, 67], [62, 67], [80, 36], [62, 5]].map(p => [p, [44, 36]]),
}
/** 뚫린 구멍의 칸인지 */
export const hollow = (map: GameMap, x: number, y: number): boolean => map.pits.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1)

/** 금속판을 이어 붙인 바닥과 길. 구멍은 투명하게 비운다. */
export function paintGround(c: HTMLCanvasElement, map: GameMap): void {
  const k = 32, W = map.width * k, H = map.height * k, rnd = random(7), lanes = LANES[map.id]
  c.width = W; c.height = H
  const g = c.getContext('2d')!
  g.fillStyle = '#5c666f'; g.fillRect(0, 0, W, H)
  const tiles = (size: number, spread: number, line: string) => {
    for (let y = 0; y < H; y += size) for (let x = 0; x < W; x += size) {
      const v = (rnd() - 0.5) * spread
      g.fillStyle = v > 0 ? `rgba(190,205,218,${v})` : `rgba(8,14,20,${-v})`; g.fillRect(x, y, size, size)
      g.strokeStyle = line; g.lineWidth = 1.5; g.strokeRect(x, y, size, size)
    }
  }
  tiles(k * 2, 0.26, 'rgba(14,20,26,.5)')
  const path = (pts: number[][]) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x * k, y * k) : g.moveTo(x * k, y * k))); g.stroke() }
  g.lineCap = g.lineJoin = 'round'
  for (const [w, style] of [[80, 'rgba(20,27,33,.8)'], [75, '#737e88']] as const) { g.lineWidth = w; g.strokeStyle = style; lanes.forEach(path) }
  // 길 양쪽의 유도등
  g.setLineDash([5, 59]); g.lineCap = 'butt'; g.lineWidth = 62; g.strokeStyle = 'rgba(255,217,160,.75)'; lanes.forEach(path); g.setLineDash([])
  g.lineWidth = 54; g.strokeStyle = '#737e88'; lanes.forEach(path)
  g.globalAlpha = 0.35; g.lineWidth = 2; g.strokeStyle = '#1b2127'; lanes.forEach(path); g.globalAlpha = 1
  // 배기구, 점검구, 그을음
  for (let i = 0; i < 90; i++) {
    const x = Math.floor(rnd() * map.width) * k + 7, y = Math.floor(rnd() * map.height) * k + 7
    g.fillStyle = 'rgba(16,22,28,.55)'; g.fillRect(x, y, 18, 18)
    g.fillStyle = 'rgba(150,164,176,.55)'
    if (i % 2) for (let j = 0; j < 4; j++) g.fillRect(x + 2, y + 2 + j * 4, 14, 1.5); else g.fillRect(x + 3, y + 3, 12, 12)
  }
  for (let i = 0; i < 60; i++) {
    const x = rnd() * W, y = rnd() * H, r = 14 + rnd() * 34, s = g.createRadialGradient(x, y, 0, x, y, r)
    s.addColorStop(0, 'rgba(10,14,18,.2)'); s.addColorStop(1, 'rgba(10,14,18,0)')
    g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2)
  }
  for (const [x0, y0, x1, y1] of map.pits) { // 구멍 둘레의 노랑·검정 빗금
    const m = 0.55 * k, x = x0 * k, y = y0 * k, w = (x1 - x0) * k, h = (y1 - y0) * k
    g.save(); g.beginPath(); g.rect(x - m, y - m, w + m * 2, h + m * 2); g.clip()
    g.fillStyle = '#20262c'; g.fillRect(x - m, y - m, w + m * 2, h + m * 2)
    g.strokeStyle = '#c9912f'; g.lineWidth = 9
    for (let a = -h - m; a < w + m; a += 26) { g.beginPath(); g.moveTo(x + a, y + h + m); g.lineTo(x + a + h + m * 2, y - m); g.stroke() }
    g.restore(); g.clearRect(x, y, w, h)
  }
}

/** 구멍 아래로 이어지는 수직갱. 내려갈수록 어두워지고 바닥에서 불빛이 비친다. */
export function shaft(map: GameMap): THREE.Group {
  const group = new THREE.Group(), DEPTH = 15, solid: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = []
  for (const [x0, y0, x1, y1] of map.pits) {
    const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
    for (let i = 0; i < 4; i++) {
      const across = i % 2 ? h : w, away = (i % 2 ? w : h) / 2, turn = (i * Math.PI) / 2, sx = Math.sin(turn), sz = Math.cos(turn), rot: Vec3 = [0, turn, 0]
      const at = (d: number, y: number): Vec3 => [cx + sx * d, y, cy + sz * d]
      // 벽판. 깊을수록 어두운 네 단
      ;[0x49545e, 0x323b44, 0x1e252c, 0x10151a].forEach((c, j) => solid.push(tinted(new THREE.BoxGeometry(across + 1, DEPTH / 4 - 0.12, 0.4), c, at(away + 0.2 + j * 0.02, -(j + 0.5) * DEPTH / 4), rot)))
      ;[0.35, DEPTH / 4, DEPTH / 2].forEach((y, j) => solid.push(tinted(new THREE.BoxGeometry(across - j * 0.4, 0.34, 0.5 + j * 0.25), [0x2a3138, 0x232a31, 0x171c21][j], at(away - 0.2, -y), rot)))
      for (let a = -across / 2 + 2; a < across / 2; a += 4) {
        solid.push(tinted(new THREE.CylinderGeometry(0.16, 0.16, DEPTH, 6), 0x1b2127, [cx + sx * (away - 0.15) + sz * a, -DEPTH / 2, cy + sz * (away - 0.15) - sx * a]))
        light.push(tinted(new THREE.BoxGeometry(0.9, 0.08, 0.06), 0xd9a24a, [cx + sx * (away - 0.48) + sz * (a + 2), -0.42, cy + sz * (away - 0.48) - sx * (a + 2)], rot))
        light.push(tinted(new THREE.BoxGeometry(0.5, 0.07, 0.06), 0x6d4a1c, [cx + sx * (away - 0.6) + sz * (a + 2), -DEPTH / 2, cy + sz * (away - 0.6) - sx * (a + 2)], rot))
      }
    }
    solid.push(tinted(new THREE.BoxGeometry(w, 0.2, h), 0x0a0d10, [cx, -DEPTH, cy]))
    const r = Math.min(w, h) / 2
    for (const [q, c] of [[0.82, 0x5a3512], [0.5, 0x8a531c], [0.2, 0xd98a35]] as const) light.push(tinted(new THREE.RingGeometry(r * q - 0.35, r * q, 48).rotateX(-Math.PI / 2), c, [cx, -DEPTH + 0.15, cy]))
    for (let i = 0; i < 6; i++) solid.push(tinted(new THREE.BoxGeometry(r * 1.7, 0.5, 0.7), 0x151a1f, [cx, -DEPTH + 0.5, cy], [0, (i * Math.PI) / 6, 0]))
  }
  group.add(new THREE.Mesh(mergeGeometries(solid), metal()), new THREE.Mesh(mergeGeometries(light), glowing()))
  return group
}

/** 막힌 칸에 서는 산업 구조물. 두 칸씩 높이를 맞춰 큰 건물처럼 보이게 한다. */
export function blocks(cells: [number, number][], map: GameMap): THREE.Group {
  const wall = mergeGeometries([
    tinted(taper(1, 0.82, 1, 0.9), ARMOR), tinted(new THREE.BoxGeometry(0.94, 0.07, 0.94), FRAME, [0, 0.845, 0]), tinted(taper(0.84, 0.12, 0.84, 0.8), PANEL, [0, 0.88, 0]),
    ...[0, 1, 2, 3].map(i => tinted(new THREE.BoxGeometry(0.5, 0.34, 0.02), FRAME, [Math.sin(i * Math.PI / 2) * 0.478, 0.42, Math.cos(i * Math.PI / 2) * 0.478], [0, i * Math.PI / 2, 0])),
    ...[-0.12, 0, 0.12].map(z => tinted(new THREE.BoxGeometry(0.4, 0.02, 0.05), FRAME, [0, 1, z])),
  ])
  const lamp = mergeGeometries([1, -1].map(s => tinted(new THREE.BoxGeometry(0.34, 0.035, 0.02), LAMP, [0, 0.55, s * 0.482])))
  const group = new THREE.Group(), rnd = random(11), m = new THREE.Matrix4(), color = new THREE.Color()
  const heights = Array.from({ length: Math.ceil(map.width / 2) * Math.ceil(map.height / 2) }, () => [0.85, 1.1, 1.1, 1.45][Math.floor(rnd() * 4)])
  const put = (name: string, g: THREE.BufferGeometry, mat: THREE.Material, list: [number, number][]) => {
    const o = new THREE.InstancedMesh(g, mat, list.length)
    list.forEach(([x, y], i) => {
      const h = heights[(y >> 1) * Math.ceil(map.width / 2) + (x >> 1)]
      o.setMatrixAt(i, m.makeScale(1, h, 1).setPosition(x + 0.5, 0, y + 0.5))
      if (name === 'walls') o.setColorAt(i, color.setScalar(0.86 + ((x * 7 + y * 13) % 5) * 0.06))
    })
    o.name = name; o.castShadow = o.receiveShadow = name === 'walls'
    group.add(o)
  }
  put('walls', wall, metal(), cells)
  put('lamps', lamp, glowing(), cells.filter(([x, y]) => (x + y * 2) % 4 === 0))
  return group
}

/** 그 부품을 달면 기본 기지에서 빠지는 조각 */
const TURRETS = ['turretA', 'turretB']
const SWAPS: Record<string, string[]> = {
  bastion: ['tower'], carrier: ['tower'], howitzer: TURRETS, flakpod: TURRETS, longgun: TURRETS, torch: TURRETS, tesla: TURRETS, scanner: ['radar'], antenna: ['radar'],
  tracks: ['jetAA', 'jetAB', 'jetBA', 'jetBB'], leaper: ['jetAA', 'jetAB', 'jetBA', 'jetBB'],
  anchor: ['jetAA', 'jetAB', 'jetBA', 'jetBB', 'bladeA1', 'bladeA2', 'bladeA3', 'bladeB1', 'bladeB2', 'bladeB3'],
}
/** 진영의 기지. 가운데가 원점, 문은 +x를 본다. 문짝·포탑·동력로는 이름 붙은 그룹이고, 단 부품은 같은 이름의 조각에 붙는다. */
export function baseModel(paint: number, kit: BaseBuild = DEFAULT_BASE): THREE.Group {
  if (!hasModel('base')) return plainBase(paint)
  const group = new THREE.Group(), body = new THREE.Group(), color = PAINTS[paint].main
  group.userData.gun = kit.gun; group.userData.engine = kit.engine
  body.rotation.y = Math.PI / 2 // 모델은 앞(+z)을 본다
  attachModels(body, [{ id: 'base', at: [0, 0, 0] }], color)
  const worn = Object.values(kit).filter(hasModel), gone = new Set(worn.flatMap(id => SWAPS[id] ?? []))
  const pieces = new Map([...worn.flatMap(modelPieces), ...modelPieces('base')]); pieces.delete('mine') // 지뢰는 전투 화면이 땅에 놓는다
  for (const [piece, axis] of pieces) {
    const o = new THREE.Group(); o.name = piece; o.position.copy(axis)
    attachModels(o, [...(gone.has(piece) ? [] : ['base']), ...worn].map(id => ({ id, at: [0, 0, 0], piece })), color)
    body.add(o)
  }
  body.traverse(o => { if (o instanceof THREE.Mesh) o.receiveShadow = o.castShadow })
  group.add(body)
  // 앞 몸체에 문·포탑·활주로가, 뒤 몸체에 탑이, 날개에 깃이 붙어 함께 움직인다
  const part = (name: string) => body.getObjectByName(name)
  const hang: [string, string[]][] = [['bow', ['ramp', 'jawA', 'jawB', 'doorA', 'doorB', 'turretA', 'turretB', 'jetAA', 'jetBA', 'skinC']], ['stern', ['tower', 'jetAB', 'jetBB', 'skinD']],
    ['tower', ['radar']], ['heart', ['core']], ['wingA', ['skinA', 'bladeA1', 'bladeA2', 'bladeA3']], ['wingB', ['skinB', 'bladeB1', 'bladeB2', 'bladeB3']]]
  for (const [to, names] of hang) for (const name of names) {
    const c = part(name), p = part(to)
    if (c && p) { c.position.sub(p.position); p.add(c) }
  }
  return group
}
/** 모델 파일을 못 읽었을 때의 기지 */
function plainBase(paint: number): THREE.Group {
  const team = PAINTS[paint].main, solid: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [], P = Math.PI
  const s = (g: THREE.BufferGeometry, c: number, at?: Vec3, rot?: Vec3) => solid.push(tinted(g, c, at, rot)), l = (g: THREE.BufferGeometry, at?: Vec3, rot?: Vec3, c: number = team) => light.push(tinted(g, c, at, rot))
  s(oct(1.95, 2.15, 0.3), FRAME, [0, 0.15, 0]); l(oct(1.965, 1.965, 0.04), [0, 0.31, 0]); s(oct(1.8, 1.92, 0.12), STEEL, [0, 0.36, 0])
  s(oct(1.3, 1.6, 0.85), ARMOR, [0, 0.84, 0]); s(oct(1.36, 1.36, 0.1), FRAME, [0, 1.3, 0]); s(oct(1.0, 1.25, 0.28), PANEL, [0, 1.48, 0])
  // 네 귀퉁이의 버팀 탑
  for (let i = 0; i < 4; i++) {
    const a = P / 4 + i * P / 2, x = Math.sin(a), z = Math.cos(a), rot: Vec3 = [0, a, 0]
    s(taper(0.62, 1.55, 0.7, 0.62), team, [x * 1.42, 0.3, z * 1.42], rot); s(taper(0.4, 1.3, 0.2, 0.7), FRAME, [x * 1.72, 0.3, z * 1.72], rot)
    s(new THREE.BoxGeometry(0.44, 0.1, 0.5), STEEL, [x * 1.42, 1.88, z * 1.42], rot)
    l(new THREE.BoxGeometry(0.07, 0.75, 0.03), [x * 1.79, 0.95, z * 1.79], [0, a, 0])
    s(new THREE.CylinderGeometry(0.02, 0.035, 0.7, 5), STEEL, [x * 1.42, 2.25, z * 1.42]); l(new THREE.BoxGeometry(0.06, 0.06, 0.06), [x * 1.42, 2.6, z * 1.42])
  }
  // 빛나는 동력로
  l(oct(0.5, 0.5, 0.62), [0, 1.9, 0])
  for (let i = 0; i < 6; i++) { const a = i * P / 3; s(new THREE.BoxGeometry(0.16, 0.7, 0.14), FRAME, [Math.sin(a) * 0.54, 1.92, Math.cos(a) * 0.54], [0, a, 0]) }
  s(oct(0.42, 0.72, 0.2), ARMOR, [0, 2.32, 0]); s(oct(0.3, 0.4, 0.14), team, [0, 2.48, 0]); s(new THREE.CylinderGeometry(0.05, 0.12, 0.3, 6), STEEL, [0, 2.68, 0])
  // 격납고 문
  const d = 1
  s(new THREE.BoxGeometry(0.5, 0.95, 1.25), STEEL, [d * 1.42, 0.8, 0]); s(new THREE.BoxGeometry(0.05, 0.72, 0.9), FRAME, [d * 1.68, 0.74, 0])
  for (const y of [0.52, 0.7, 0.88]) s(new THREE.BoxGeometry(0.03, 0.04, 0.84), PANEL, [d * 1.71, y, 0])
  for (const z of [1, -1]) { l(new THREE.BoxGeometry(0.04, 0.78, 0.05), [d * 1.7, 0.74, z * 0.52]); l(new THREE.BoxGeometry(0.42, 0.02, 0.05), [d * 1.82, 0.43, z * 0.4], undefined, LAMP) }
  l(new THREE.BoxGeometry(0.04, 0.05, 1.0), [d * 1.7, 1.16, 0])
  // 뒤쪽 배기탑과 옆면 배기구
  for (const z of [0.42, -0.42]) s(new THREE.CylinderGeometry(0.16, 0.22, 0.9, 8), STEEL, [-d * 1.22, 1.6, z])
  for (const z of [1, -1]) for (const y of [0.7, 0.85, 1.0]) s(new THREE.BoxGeometry(0.8, 0.05, 0.08), FRAME, [0, y, z * (1.53 - y * 0.12)])
  const group = new THREE.Group()
  for (const [g, m] of [[solid, metal()], [light, glowing()]] as const) {
    const o = new THREE.Mesh(mergeGeometries(g), m)
    o.castShadow = o.receiveShadow = g === solid
    group.add(o)
  }
  return group
}

/** 발전소 탑. 빛나는 곳은 주인 색으로 바꿀 수 있게 따로 둔다. 가운데 기둥은 유닛이 지나가도 가리지 않게 가늘다. */
export function plantModel(): { root: THREE.Group; glow: THREE.MeshBasicMaterial } {
  const solid: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [], P = Math.PI
  const s = (g: THREE.BufferGeometry, c: number, at?: Vec3, rot?: Vec3) => solid.push(tinted(g, c, at, rot)), l = (g: THREE.BufferGeometry, at?: Vec3, rot?: Vec3) => light.push(tinted(g, 0xffffff, at, rot))
  s(oct(0.95, 1.15, 0.16), FRAME, [0, 0.08, 0]); s(oct(0.7, 0.85, 0.3), STEEL, [0, 0.3, 0]); l(oct(0.88, 0.88, 0.04), [0, 0.17, 0])
  for (let i = 0; i < 3; i++) { // 기둥을 받치는 다리 셋
    const a = (i * P * 2) / 3, x = Math.sin(a), z = Math.cos(a)
    s(new THREE.BoxGeometry(0.16, 1.7, 0.26), ARMOR, [x * 0.5, 1.1, z * 0.5], [-0.22 * z, 0, 0.22 * x]); s(new THREE.BoxGeometry(0.34, 0.3, 0.4), PANEL, [x * 0.72, 0.3, z * 0.72], [0, a, 0])
    l(new THREE.BoxGeometry(0.05, 0.5, 0.05), [x * 0.68, 0.95, z * 0.68], [-0.22 * z, 0, 0.22 * x])
  }
  l(oct(0.24, 0.24, 1.5), [0, 1.25, 0]); for (const y of [0.75, 1.25, 1.75]) s(new THREE.TorusGeometry(0.36, 0.05, 6, 20).rotateX(P / 2), STEEL, [0, y, 0])
  s(oct(0.46, 0.34, 0.2), ARMOR, [0, 2.1, 0]); s(oct(0.2, 0.42, 0.22), PANEL, [0, 2.3, 0]); l(new THREE.OctahedronGeometry(0.2), [0, 2.72, 0]); s(new THREE.CylinderGeometry(0.03, 0.05, 0.3, 6), STEEL, [0, 2.5, 0])
  const root = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ vertexColors: true }), body = new THREE.Mesh(mergeGeometries(solid), metal())
  body.castShadow = body.receiveShadow = true
  root.add(body, new THREE.Mesh(mergeGeometries(light), glow))
  return { root, glow }
}

/** 조립실과 시험 사격장의 받침. 윗면이 y=0.06 */
export function platform(r: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  const parts = [
    tinted(new THREE.CylinderGeometry(r, r * 1.06, 0.12, 48), STEEL), tinted(new THREE.CylinderGeometry(r * 0.95, r * 0.95, 0.002, 48), 0x9fd8e2, [0, 0.0605, 0]),
    tinted(new THREE.CylinderGeometry(r * 0.925, r * 0.925, 0.002, 48), ARMOR, [0, 0.0615, 0]), tinted(new THREE.CylinderGeometry(r * 0.6, r * 0.6, 0.002, 48), FRAME, [0, 0.0625, 0]),
    tinted(new THREE.CylinderGeometry(r * 0.585, r * 0.585, 0.002, 48), 0x3d4852, [0, 0.0635, 0]),
  ]
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6
    parts.push(tinted(new THREE.BoxGeometry(i % 3 ? 0.012 : 0.05, 0.002, r * 0.2), i % 3 ? FRAME : LAMP, [Math.sin(a) * r * 0.77, 0.064, Math.cos(a) * r * 0.77], [0, a, 0]))
  }
  const o = new THREE.Mesh(mergeGeometries(parts), new THREE.MeshLambertMaterial({ vertexColors: true }))
  o.receiveShadow = true
  return o
}

/** 조립실을 둘러싼 격납고. 카메라 쪽(+z)은 비어 있고 바닥은 받침 밑면에 맞춘다. */
export function hangar(): THREE.Group {
  const solid: THREE.BufferGeometry[] = [], light: THREE.BufferGeometry[] = [], rnd = random(5), Z = -5.4, Y = -0.12
  const s = (g: THREE.BufferGeometry, c: number, at: Vec3, rot?: Vec3) => solid.push(tinted(g, c, at, rot)), l = (w: number, h: number, d: number, at: Vec3) => light.push(tinted(new THREE.BoxGeometry(w, h, d), LAMP, at))
  const flat = (w: number, d: number) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)
  // 바닥: 어두운 틈 위에 금속판을 깔고, 문에서 받침까지 유도등을 놓는다
  s(flat(48, 24), 0x12171c, [0, Y - 0.012, 4])
  for (let x = -15; x <= 15; x++) for (let z = -3; z < 9; z++) s(flat(1.47, 1.47), [0x343e47, 0x38434d, 0x303941][Math.floor(rnd() * 3)], [x * 1.5, Y, z * 1.5])
  for (const x of [-1.95, 1.95]) for (let z = -4.6; z < 6; z += 0.8) l(0.09, 0.012, 0.16, [x, Y + 0.006, z])
  // 뒷벽: 기둥과 벽판, 가운데 큰 문
  s(new THREE.BoxGeometry(48, 8, 0.3), 0x1d242b, [0, 3.8, Z - 0.35])
  for (let i = -5; i <= 5; i++) {
    const x = i * 3 + (i < 0 ? -0.6 : i > 0 ? 0.6 : 0)
    if (i) {
      s(new THREE.BoxGeometry(2.5, 1.5, 0.12), 0x2b353e, [x, 0.75, Z - 0.16]); s(new THREE.BoxGeometry(2.5, 1.9, 0.12), 0x26303a, [x, 2.6, Z - 0.16])
      for (const y of [0.45, 0.62, 0.79]) s(new THREE.BoxGeometry(1.3, 0.06, 0.05), FRAME, [x, y, Z - 0.08])
      l(0.7, 0.05, 0.03, [x, 1.28, Z - 0.09])
    }
  }
  for (const side of [1, -1]) for (let i = 0; i < 6; i++) {
    const x = side * (2.1 + i * 3)
    s(taper(0.5, 7, 0.7, 0.9), STEEL, [x, Y, Z + 0.05]); s(new THREE.BoxGeometry(0.62, 0.5, 0.85), FRAME, [x, Y + 0.25, Z + 0.05]); l(0.05, 1.1, 0.02, [x, 1.9, Z + 0.39])
  }
  for (let i = 0; i < 6; i++) s(new THREE.BoxGeometry(3.6, 0.44, 0.1), i % 2 ? 0x323d47 : 0x2c3640, [0, 0.12 + i * 0.47, Z - 0.12 + (i % 2) * 0.03])
  l(3.5, 0.05, 0.03, [0, 2.98, Z]); s(new THREE.BoxGeometry(48, 0.34, 0.9), STEEL, [0, 3.3, Z + 0.15])
  // 양옆에 쌓인 구조물
  for (const [x, z, w, h] of [[-4.1, -3.5, 1.3, 0.95], [-5.4, -3.2, 1.2, 1.4], [4.3, -3.4, 1.2, 1.3], [5.5, -3.1, 1.2, 0.85], [-7, -1.6, 1.5, 1.1], [7.2, -1.5, 1.5, 1.4]] as const) {
    s(taper(w, h, w, 0.92), 0x3a454f, [x, Y, z]); s(new THREE.BoxGeometry(w * 0.9, 0.06, w * 0.9), FRAME, [x, Y + h + 0.02, z]); s(taper(w * 0.8, 0.1, w * 0.8, 0.85), 0x4a5661, [x, Y + h + 0.04, z])
    s(new THREE.BoxGeometry(w * 0.5, h * 0.4, 0.02), FRAME, [x, Y + h * 0.5, z + w * 0.485]); l(w * 0.34, 0.035, 0.02, [x, Y + h * 0.62, z + w * 0.5])
  }
  const group = new THREE.Group()
  for (const [g, m] of [[solid, new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x86adee })], [light, glowing()]] as const) {
    const o = new THREE.Mesh(mergeGeometries(g), m)
    o.receiveShadow = g === solid
    group.add(o)
  }
  return group
}

/** 부대가 선 격납고의 창밖. 밝은 하늘과 도시를 뒷벽 앞에 세운다. */
export function skyline(): THREE.Group {
  const rnd = random(11), W = 15, Z = -4.55, sky = new THREE.PlaneGeometry(W, 4.2).translate(0, 2.3, Z), at = sky.getAttribute('position')
  const low = new THREE.Color(0x8fdcff), high = new THREE.Color(0x1f5fa6)
  sky.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => (at.getY(i) > 2 ? high : low).toArray()).flat(), 3))
  const city: THREE.BufferGeometry[] = [], frame: THREE.BufferGeometry[] = []
  for (const [far, color] of [[0, 0x5fb0de], [1, 0x3a83b5], [2, 0x23577f]] as const) for (let x = -W / 2; x < W / 2;) {
    const w = 0.35 + rnd() * 0.6, h = (2.7 - far * 0.65) * (0.45 + rnd() * 0.55)
    city.push(tinted(new THREE.BoxGeometry(w, h, 0.01), color, [x + w / 2, 0.2 + h / 2, Z + 0.02 + far * 0.03]))
    if (far === 2 && rnd() > 0.4) city.push(tinted(new THREE.BoxGeometry(w * 0.5, 0.035, 0.01), 0xc9f2ff, [x + w / 2, 0.2 + h * 0.7, Z + 0.1]))
    x += w + rnd() * 0.25
  }
  frame.push(tinted(new THREE.BoxGeometry(W + 3, 0.3, 0.5), STEEL, [0, 0.05, Z + 0.2]), tinted(new THREE.BoxGeometry(W + 3, 0.5, 0.6), STEEL, [0, 4.4, Z + 0.2]))
  for (const side of [-1, 1]) {
    frame.push(tinted(new THREE.BoxGeometry(3, 6, 0.5), STEEL, [side * (W / 2 + 0.9), 2.2, Z + 0.2], [0, 0, side * 0.3]))
    for (const x of [W / 6]) frame.push(tinted(new THREE.BoxGeometry(0.12, 4.2, 0.2), FRAME, [side * x, 2.3, Z + 0.2]))
  }
  const group = new THREE.Group()
  for (const [g, m] of [[sky, new THREE.MeshBasicMaterial({ vertexColors: true })], [mergeGeometries(city), new THREE.MeshBasicMaterial({ vertexColors: true })], [mergeGeometries(frame), new THREE.MeshLambertMaterial({ vertexColors: true, color: 0x86adee })]] as const) {
    const o = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(g, m); o.name = 'sky'; group.add(o)
  }
  return group
}
