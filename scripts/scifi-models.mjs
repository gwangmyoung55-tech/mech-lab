// SF 스타일 부품 모델을 만든다. 사용: npm run models -- mortar biped, 전부는 all (적은 부품의 src/models/*.glb를 덮어쓴다)
import fs from 'node:fs'
import * as T from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

const OUT = new URL('../src/models/', import.meta.url), wanted = process.argv.slice(2)
if (!wanted.length) { console.log('만들 부품 id를 적어 주세요. 예: mortar biped, 전부는 all (직접 고친 파일이 있으면 덮어씁니다)'); process.exit(1) }
globalThis.FileReader ??= class { readAsArrayBuffer(b) { b.arrayBuffer().then(r => { this.result = r; this.onloadend?.() }) } }
// 금속끼리 거칠기가 같아야 게임에서 한 번에 그릴 수 있다
const mat = (name, color, metalness = 0, roughness = 1, glow = 0) => new T.MeshStandardMaterial({ name, color, metalness, roughness, emissive: glow, emissiveIntensity: 1 })
const TEAM = mat('team', 0xc4c4c4, 1, 0.5), GLOW = mat('team_glow', 0xffffff, 0, 1, 0xffffff), ARMOR = mat('armor', 0x505a64, 1, 0.5), PANEL = mat('panel', 0x6a7580, 1, 0.5), FRAME = mat('frame', 0x171b20, 1, 0.5), STEEL = mat('steel', 0x3b444d, 1, 0.5), VISOR = mat('visor', 0x9ff4ff, 0, 1, 0x35c8e0)
const VIOLET = mat('violet', 0xd8c4ff, 0, 1, 0x7c4dff)
const { PI } = Math, H = PI / 2
const AMBER = mat('amber', 0xffb066, 0, 1, 0xd9641e), LIME = mat('lime', 0xc8ffd8, 0, 1, 0x35b868)
const raw = (to, name, g, m, x = 0, y = 0, z = 0, r = [0, 0, 0]) => {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); g.computeVertexNormals()
  const o = new T.Mesh(g, m); o.name = name; o.position.set(x, y, z); o.rotation.set(...r); to.add(o); return o
}
const faced = (pts, w, axis, g) => { g.userData = { pts, w, axis }; return g }
const inside = ([x, y], pts) => pts.reduce((on, [x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return (y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1 ? !on : on }, false)
/** 판의 바깥 면에 얹는 얇은 다각형. sign은 면이 보는 쪽 */
function face(pts, sign, d, axis) {
  const g = new T.ShapeGeometry(new T.Shape(pts.map(p => new T.Vector2(...p)))).toNonIndexed(), p = g.attributes.position
  if (sign < 0) for (let i = 0; i < p.count; i += 3) { const [x, y] = [p.getX(i + 1), p.getY(i + 1)]; p.setXY(i + 1, p.getX(i + 2), p.getY(i + 2)); p.setXY(i + 2, x, y) }
  g.translate(0, 0, sign * d)
  return axis === 'x' ? g.rotateY(-H) : axis === 'y' ? g.rotateX(-H) : g
}
/** 부품을 붙인다. 넓은 장갑판에는 패널 선, 안쪽 판, 볼트를 자동으로 새긴다. */
const put = (to, name, g, m, x = 0, y = 0, z = 0, r = [0, 0, 0]) => {
  const { pts, w, axis } = g.userData, o = raw(to, name, g, m, x, y, z, r)
  if (!pts || (m !== TEAM && m !== ARMOR)) return o
  let area = 0, cx = 0, cy = 0
  pts.forEach(([x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length], k = x1 * y2 - x2 * y1; area += k / 2; cx += (x1 + x2) * k / 6; cy += (y1 + y2) * k / 6 })
  cx /= area; cy /= area
  const at = k => pts.map(([px, py]) => [cx + (px - cx) * k, cy + (py - cy) * k])
  if (Math.abs(area) < 0.007 || !at(0.8).every(p => inside(p, pts))) return o
  // 몸 안쪽을 보는 면은 보이지 않으니 건너뛴다
  const signs = axis === 'x' ? (Math.abs(x) > 0.02 ? [-Math.sign(x)] : [1, -1]) : [1]
  for (const s of signs) {
    raw(o, 'seam', face(at(0.79), s, w / 2 + 0.0015, axis), FRAME)
    raw(o, 'inlay', face(at(0.71), s, w / 2 + 0.003, axis), m === TEAM ? ARMOR : PANEL)
    const corners = at(0.87).filter((_, i) => i % 2 === 0)
    for (const [bx, by] of corners) raw(o, 'bolt', face([0, 1, 2, 3, 4].map(i => [bx + Math.cos(i * 1.257) * 0.0065, by + Math.sin(i * 1.257) * 0.0065]), s, w / 2 + 0.002, axis), FRAME)
  }
  return o
}
/** 옆모습 [z, y]를 폭 w로 밀어내고 모서리를 깎은 장갑판 */
const plate = (pts, w, b = 0.012) => {
  const s = new T.Shape(pts.map(p => new T.Vector2(...p)))
  return faced(pts, w, 'x', new T.ExtrudeGeometry(s, { depth: w - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, -(w - 2 * b) / 2).rotateY(-H))
}
/** 위에서 본 모습 [x, z]를 두께 h로 세운 판 */
const top = (pts, h, b = 0.01) => faced(pts.map(([x, z]) => [x, -z]), h, 'y', new T.ExtrudeGeometry(new T.Shape(pts.map(([x, z]) => new T.Vector2(x, -z))), { depth: h - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, -(h - 2 * b) / 2).rotateX(-H))
/** 앞에서 본 모습 [x, y]를 두께 d로 세운 판 */
const front = (pts, d, b = 0.012) => faced(pts, d, 'z', new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(...p))), { depth: d - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 }).translate(0, 0, -(d - 2 * b) / 2))
/** 모서리를 깎은 상자 */
const cbox = (w, h, d, b = 0.012) => plate([[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2, h / 2], [-d / 2, h / 2]], w, b)
const cyl = (a, b, h, n = 8) => new T.CylinderGeometry(a, b, h, n), axle = [0, 0, H], FWD = [H, 0, 0], OCT = [0, PI / 8, 0]
const group = (to, name, x = 0, y = 0, z = 0, rx = 0) => { const g = new T.Group(); g.name = name; g.position.set(x, y, z); g.rotation.x = rx; to.add(g); return g }
const both = f => { f(1); f(-1) }
const mirror = (pts, s) => pts.map(([x, y]) => [x * s, y])
const made = []
/** 가장 뾰족한 꼭짓점을 잘라 항공기 날개 끝처럼 만든다. */
const clip = pts => {
  const n = pts.length, sharp = pts.map((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], u = [a[0] - p[0], a[1] - p[1]], v = [b[0] - p[0], b[1] - p[1]]; return (u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v) })
  const i = sharp.indexOf(Math.max(...sharp)), p = pts[i], to = (q, k) => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]
  return pts.flatMap((q, j) => (j === i ? [to(pts[(i + n - 1) % n], 0.42), to(pts[(i + 1) % n], 0.56)] : [q]))
}
/** 뒤로 뻗은 날개판. 실루엣을 날렵하게 만든다. */
const fin = (to, pts, x, m = ARMOR, w = 0.026, r) => raw(to, 'fin', plate(clip(pts), w, 0.006), m, x, 0, 0, r)
/** 검은 틈 위에 놓인 가로 살 n개 */
const vent = (to, x, y, z, w, h, r = [0, 0, 0], n = 3) => {
  const g = group(to, 'vent', x, y, z); g.rotation.set(...r)
  raw(g, 'slot', new T.BoxGeometry(w, h, 0.012), FRAME)
  for (let i = 0; i < n; i++) raw(g, 'slat', new T.BoxGeometry(w * 0.9, h / n * 0.45, 0.012), PANEL, 0, ((i + 0.5) / n - 0.5) * h, 0.007, [0.5, 0, 0])
}
const cable = (to, pts, radius = 0.011) => raw(to, 'cable', new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), 7, radius, 5), FRAME)
const DETAIL = {
  biped(root) {
    vent(root, 0, 0.57, -0.172, 0.14, 0.06, [0, PI, 0])
    both(s => {
      const g = root.getObjectByName(s > 0 ? 'legA' : 'legB'), up = pts => pts.map(([z, y]) => [z, y - 0.56])
      fin(g, up([[0.13, 0.4], [0.16, 0.5], [0.2, 0.63], [0.205, 0.47], [0.2, 0.36]]), 0, STEEL)
      fin(g, up([[-0.09, 0.34], [-0.27, 0.4], [-0.2, 0.26], [-0.15, 0.2]]), 0, ARMOR, 0.03)
      fin(g, up([[-0.07, 0.62], [-0.27, 0.66], [-0.09, 0.51]]), s * 0.08, TEAM)
      cable(g, [[-s * 0.03, 0, -0.09], [-s * 0.05, -0.1, -0.14], [-s * 0.04, -0.24, -0.09], [-s * 0.03, -0.32, -0.12]])
    })
  },
  hopper(root) {
    vent(root, 0, 0.71, -0.172, 0.15, 0.05, [0, PI, 0])
    const g = root.getObjectByName('legA'), up = pts => pts.map(([z, y]) => [z, y - 0.72])
    both(s => {
      fin(g, up([[-0.2, 0.66], [-0.45, 0.78], [-0.31, 0.5]]), s * 0.29, TEAM)
      fin(g, up([[-0.03, 0.15], [-0.16, 0.28], [-0.07, 0.08]]), s * 0.24, STEEL)
      fin(g, up([[0.04, 0.74], [0.16, 0.8], [0.09, 0.67]]), s * 0.29, ARMOR)
      cable(g, [[s * 0.2, 0, -0.04], [s * 0.17, -0.09, -0.16], [s * 0.2, -0.28, -0.25]])
    })
  },
  crab(root) {
    vent(root, 0, 0.36, -0.322, 0.2, 0.07, [0, PI, 0])
    both(s => {
      fin(root, [[-0.14, 0.44], [-0.4, 0.55], [-0.27, 0.38]], s * 0.15, ARMOR)
      fin(root, [[0.28, 0.33], [0.5, 0.27], [0.32, 0.28]], s * 0.1, STEEL)
      vent(root, s * 0.2, 0.463, 0.1, 0.08, 0.1, [-H, 0, 0])
    })
    root.traverse(g => { if (g.name === 'leg') { const s = Math.sign(g.children[0].position.x); raw(g, 'spike', front(mirror([[0.53, 0.55], [0.68, 0.7], [0.59, 0.49]], s), 0.03, 0.006), STEEL) } })
  },
  track(root) {
    vent(root, 0, 0.462, -0.05, 0.28, 0.18, [-H, 0, 0], 5)
    both(s => {
      fin(root, [[0.38, 0.24], [0.64, 0.1], [0.42, 0.08]], s * 0.36, STEEL, 0.05)
      fin(root, [[-0.3, 0.4], [-0.58, 0.48], [-0.42, 0.26]], s * 0.455, TEAM, 0.03)
      raw(root, 'stack', cyl(0.03, 0.036, 0.16, 6), STEEL, s * 0.2, 0.45, -0.33, [-0.5, 0, 0])
      raw(root, 'lamp', cbox(0.05, 0.03, 0.02, 0.005), AMBER, s * 0.36, 0.235, 0.45)
    })
  },
  dragonfly(root) {
    fin(root, [[-0.08, 0.41], [-0.38, 0.58], [-0.24, 0.36]], 0, TEAM)
    raw(root, 'probe', cyl(0.004, 0.012, 0.3, 5), STEEL, 0, 0.27, 0.54, FWD)
    both(s => {
      fin(root, [[0.28, 0.28], [0.52, 0.2], [0.34, 0.2]], s * 0.06, STEEL)
      fin(root, [[-0.12, 0.38], [-0.4, 0.46], [-0.22, 0.27]], s * 0.13, ARMOR)
      vent(root, s * 0.148, 0.33, 0.0, 0.12, 0.05, [0, s * H, 0])
    })
  },
  beetle(root) {
    vent(root, 0, 0.38, -0.39, 0.26, 0.07, [0.3, PI, 0])
    both(s => {
      fin(root, [[-0.26, 0.46], [-0.7, 0.54], [-0.42, 0.24]], s * 0.4, TEAM, 0.035)
      fin(root, [[0.34, 0.24], [0.56, 0.2], [0.38, 0.16]], s * 0.12, STEEL)
      cable(root, [[s * 0.2, 0.44, 0.1], [s * 0.27, 0.5, -0.05], [s * 0.24, 0.45, -0.22]])
    })
  },
  sentry(root) {
    vent(root, 0, 0.1, 0.172, 0.15, 0.055, [0.75, 0, 0])
    both(s => {
      fin(root, [[-0.1, 0.41], [-0.36, 0.55], [-0.18, 0.29]], s * 0.21, TEAM)
      fin(root, [[0.13, 0.38], [0.02, 0.5], [-0.12, 0.52], [0.02, 0.38]], s * 0.1, ARMOR)
      cable(root, [[s * 0.1, 0.04, 0.06], [s * 0.15, 0.08, 0.14], [s * 0.14, 0.17, 0.13]])
      vent(root, s * 0.06, 0.29, -0.188, 0.06, 0.05, [0, PI, 0])
    })
  },
  shield(root) {
    both(s => {
      raw(root, 'spike', front(mirror([[0.27, 0.58], [0.36, 0.78], [0.42, 0.52]], s), 0.04, 0.008), ARMOR, 0, 0, 0.24)
      raw(root, 'spike', front(mirror([[0.2, -0.03], [0.34, -0.14], [0.36, 0.02]], s), 0.04, 0.008), STEEL, 0, 0, 0.24)
      fin(root, [[-0.12, 0.52], [-0.4, 0.66], [-0.2, 0.36]], s * 0.31, TEAM, 0.035)
      raw(root, 'mark', cbox(0.05, 0.014, 0.01, 0.003), AMBER, s * 0.36, 0.47, 0.284)
      raw(root, 'tank', cyl(0.045, 0.045, 0.2, 8), STEEL, s * 0.22, 0.27, -0.2)
      vent(root, s * 0.09, 0.4, -0.215, 0.1, 0.05, [0, PI, 0])
    })
  },
  herald(root) {
    both(s => {
      fin(root, [[-0.1, 0.35], [-0.42, 0.5], [-0.2, 0.17]], s * 0.14, TEAM)
      fin(root, [[0.07, 0.42], [-0.08, 0.5], [-0.24, 0.52], [-0.06, 0.4]], s * 0.05, ARMOR)
      cable(root, [[s * 0.06, 0.03, 0.03], [s * 0.1, 0.07, 0.1], [s * 0.08, 0.14, 0.11]], 0.009)
    })
    vent(root, 0, 0.17, -0.122, 0.12, 0.09, [0, PI, 0])
  },
  porter(root) {
    vent(root, 0, 0.13, 0.245, 0.18, 0.06, [0.6, 0, 0])
    both(s => {
      fin(root, [[-0.17, 0.4], [-0.48, 0.5], [-0.2, 0.2]], s * 0.33, TEAM, 0.035)
      fin(root, [[0.13, 0.3], [0.34, 0.24], [0.13, 0.17]], s * 0.33, ARMOR, 0.035)
      cable(root, [[s * 0.14, 0.05, 0.08], [s * 0.21, 0.1, 0.18], [s * 0.17, 0.19, 0.22]], 0.014)
      raw(root, 'mark', cbox(0.05, 0.014, 0.01, 0.003), AMBER, s * 0.24, 0.39, 0.186)
    })
  },
  watchtower(root) {
    vent(root, 0, 0.13, 0.186, 0.13, 0.06, [0.6, 0, 0])
    both(s => {
      fin(root, [[-0.1, 0.46], [-0.42, 0.62], [-0.18, 0.27]], s * 0.175, TEAM)
      fin(root, [[0.14, 0.42], [0.02, 0.5], [-0.02, 0.44]], s * 0.13, ARMOR)
      cable(root, [[s * 0.07, 0.04, 0.05], [s * 0.13, 0.08, 0.12], [s * 0.11, 0.17, 0.14]])
    })
  },
  granary(root) {
    root.traverse(g => { if (g.name === 'segment') { fin(g, [[0.31, 0.45], [0.45, 0.66], [0.39, 0.36]], 0, ARMOR, 0.035); vent(g, 0, 0.13, 0.372, 0.13, 0.04, [0.3, 0, 0], 2) } })
    both(s => {
      for (const z of [-0.1, 0.1]) raw(root, 'pipe', cyl(0.018, 0.018, 0.34, 6), STEEL, s * 0.315, 0.27, z)
      raw(root, 'mark', cbox(0.03, 0.05, 0.01, 0.003), AMBER, s * 0.08, 0.22, 0.39)
    })
  },
  brawler(root) {
    both(s => {
      fin(root, [[-0.12, 0.44], [-0.4, 0.6], [-0.22, 0.32]], s * 0.2, TEAM, 0.035)
      raw(root, 'spike', front(mirror([[0.26, 0.4], [0.37, 0.56], [0.36, 0.36]], s), 0.05, 0.008), STEEL, 0, 0, 0.02)
      cable(root, [[s * 0.1, 0.05, 0.08], [s * 0.18, 0.1, 0.16], [s * 0.16, 0.2, 0.17]], 0.013)
    })
    vent(root, 0, 0.24, -0.222, 0.2, 0.09, [0, PI, 0])
  },
  turtle(root) {
    both(s => {
      fin(root, [[-0.28, 0.2], [-0.46, 0.16], [-0.3, 0.08]], s * 0.2, STEEL, 0.04)
      raw(root, 'mark', cbox(0.05, 0.014, 0.01, 0.003), AMBER, s * 0.16, 0.12, 0.222)
    })
    vent(root, 0, 0.1, 0.216, 0.16, 0.05, [0.3, 0, 0])
  },
  candle(root) {
    both(s => {
      cable(root, [[s * 0.08, 0.04, 0.05], [s * 0.14, 0.12, 0.13], [s * 0.1, 0.24, 0.14]])
      fin(root, [[-0.12, 0.3], [-0.34, 0.42], [-0.18, 0.16]], s * 0.1, TEAM)
    })
    vent(root, 0, 0.14, -0.172, 0.12, 0.08, [0, PI, 0])
  },
  urchin(root) {
    both(s => {
      fin(root, [[-0.2, 0.3], [-0.44, 0.36], [-0.26, 0.16]], s * 0.24, TEAM, 0.035)
      raw(root, 'spike', front(mirror([[0.3, 0.42], [0.46, 0.6], [0.4, 0.36]], s), 0.05, 0.008), STEEL, 0, 0, 0.06)
      cable(root, [[s * 0.12, 0.05, 0.08], [s * 0.2, 0.1, 0.17], [s * 0.17, 0.2, 0.19]], 0.013)
    })
    vent(root, 0, 0.12, 0.222, 0.16, 0.05, [0.4, 0, 0])
  },
  jar(root) {
    both(s => {
      cable(root, [[s * 0.1, 0.03, 0.08], [s * 0.2, 0.08, 0.16], [s * 0.24, 0.2, 0.15]])
      fin(root, [[-0.16, 0.36], [-0.38, 0.46], [-0.24, 0.22]], s * 0.15, TEAM)
    })
    vent(root, 0, 0.24, -0.288, 0.14, 0.09, [0, PI, 0])
  },
  drummer(root) {
    both(s => {
      fin(root, [[-0.13, 0.34], [-0.36, 0.44], [-0.2, 0.18]], s * 0.15, TEAM)
      cable(root, [[s * 0.08, 0.04, 0.05], [s * 0.15, 0.1, 0.13], [s * 0.13, 0.2, 0.15]])
    })
    vent(root, 0, 0.17, -0.185, 0.14, 0.08, [0, PI, 0])
  },
  goblin(root) {
    both(s => {
      fin(root, [[-0.12, 0.2], [-0.4, 0.26], [-0.3, 0.02], [-0.14, 0.06]], s * 0.12, TEAM, 0.03)
      cable(root, [[s * 0.07, 0.04, 0.06], [s * 0.14, 0.09, 0.12], [s * 0.12, 0.17, 0.13]], 0.011)
    })
    vent(root, 0, 0.2, -0.165, 0.12, 0.07, [0, PI, 0])
  },
  junker(root) {
    both(s => {
      cable(root, [[s * 0.1, 0.03, 0.1], [s * 0.2, 0.06, 0.2], [s * 0.2, 0.18, 0.2]])
      raw(root, 'junk', cbox(0.09, 0.05, 0.12, 0.01), STEEL, s * 0.28, 0.4, -0.05, [0.5, 0.4, 0.3])
      raw(root, 'junk_rod', cyl(0.012, 0.012, 0.2, 5), AMBER, s * 0.26, 0.43, 0.07, [0.7, 0, s * 0.5])
      raw(root, 'junk_nut', cyl(0.04, 0.04, 0.03, 6), FRAME, s * 0.3, 0.43, 0.03, [0.9, 0.2, 0])
    })
    vent(root, 0, 0.22, -0.235, 0.18, 0.1, [0, PI, 0])
  },
  hive(root) {
    both(s => {
      fin(root, [[-0.2, 0.36], [-0.42, 0.44], [-0.28, 0.2]], s * 0.16, TEAM)
      cable(root, [[s * 0.1, 0.03, 0.12], [s * 0.18, 0.06, 0.25], [s * 0.14, 0.14, 0.29]])
    })
    vent(root, 0, 0.2, -0.31, 0.18, 0.1, [0, PI, 0])
  },
  drill(root) {
    fin(root, [[-0.1, 0.115], [-0.42, 0.22], [-0.16, 0.0]], 0.13, TEAM)
    cable(root, [[0.07, 0.05, -0.05], [0.04, 0.1, 0.05], [0.07, 0.06, 0.17]])
    vent(root, 0.195, 0.035, -0.04, 0.09, 0.04, [0, H, 0])
  },
  rapid(root) {
    fin(root, [[-0.1, 0.11], [-0.38, 0.19], [-0.16, 0.0]], 0.11, TEAM)
    vent(root.getObjectByName('gun'), 0, 0.048, 0.2, 0.06, 0.12, [-H, 0, 0], 4)
    cable(root, [[0.06, -0.06, -0.08], [0.02, -0.12, -0.02], [0.06, -0.07, 0.1]])
  },
  twin(root) {
    fin(root, [[-0.12, 0.2], [-0.44, 0.29], [-0.2, 0.08]], 0.03, TEAM)
    fin(root.getObjectByName('gun'), [[0.34, 0.05], [0.5, 0.1], [0.5, 0.04]], 0, STEEL, 0.02)
    cable(root, [[0.02, 0.04, -0.18], [0.02, -0.03, -0.14], [0.0, 0.0, -0.03]])
  },
  flak(root) {
    const pod = root.getObjectByName('pod')
    both(s => fin(pod, [[-0.1, 0.12], [-0.36, 0.24], [-0.18, 0]], s * 0.13, TEAM))
    vent(pod, 0, 0, -0.182, 0.12, 0.12, [0, PI, 0], 4)
    raw(pod, 'mark', cbox(0.09, 0.012, 0.012, 0.003), AMBER, 0, 0, 0.164)
  },
  sniper(root) {
    both(s => fin(root, [[-0.16, 0.22], [-0.48, 0.36], [-0.28, 0.1]], s * 0.092, TEAM))
    const gun = root.getObjectByName('gun')
    for (const y of [1, -1]) fin(gun, [[0.98, y * 0.05], [1.2, y * 0.12], [1.19, y * 0.05]], 0, STEEL, 0.022)
    vent(root, 0, 0.245, -0.18, 0.08, 0.09, [-H, 0, 0], 4)
  },
  shotgun(root) {
    fin(root, [[-0.12, 0.13], [-0.4, 0.2], [-0.18, 0.0]], 0.125, TEAM)
    vent(root, 0.125, 0.142, -0.03, 0.1, 0.08, [-H, 0, 0], 3)
  },
  flame(root) {
    fin(root, [[-0.22, 0.14], [-0.48, 0.24], [-0.28, 0.05]], 0.13, TEAM)
    cable(root, [[0.13, -0.06, -0.2], [0.13, -0.15, -0.02], [0.12, -0.1, 0.2], [0.12, -0.04, 0.26]], 0.015)
  },
  hammer(root) {
    fin(root, [[-0.12, 0.14], [-0.42, 0.24], [-0.2, 0.02]], 0.135, TEAM)
    cable(root, [[0.08, 0.05, -0.1], [0.02, 0.11, 0.02], [0.08, 0.08, 0.14]], 0.014)
    vent(root, 0.216, -0.03, -0.04, 0.1, 0.06, [0, H, 0])
  },
  jammer(root) {
    fin(root, [[-0.12, 0.2], [-0.38, 0.27], [-0.2, 0.1]], 0.04, TEAM)
    cable(root, [[0.09, 0.09, -0.12], [0.13, 0.05, -0.03], [0.05, 0.1, 0.08]])
  },
  frost(root) {
    both(s => { fin(root, [[-0.04, 0.18], [-0.36, 0.3], [-0.12, 0.04]], s * 0.15, TEAM); cable(root, [[s * 0.11, 0.08, 0.02], [s * 0.19, 0.12, -0.08], [s * 0.12, 0.22, -0.15]], 0.014) })
  },
  beam(root) {
    fin(root, [[-0.16, 0.24], [-0.44, 0.34], [-0.24, 0.13]], 0.04, TEAM)
    cable(root, [[0.1, 0.09, -0.2], [0.15, 0.06, -0.06], [0.08, 0.1, 0.09]], 0.013)
  },
  rockets(root) {
    const pod = root.getObjectByName('pod')
    both(s => fin(pod, [[-0.1, 0.1], [-0.34, 0.2], [-0.16, 0.0]], s * 0.13, TEAM))
  },
  siege(root) {
    both(s => { fin(root, [[-0.08, 0.27], [-0.42, 0.36], [-0.14, 0.1]], s * 0.2, TEAM); cable(root, [[s * 0.1, 0.08, -0.2], [s * 0.18, 0.16, -0.26], [s * 0.08, 0.24, -0.24]], 0.016) })
  },
  aegis(root) {
    for (const a of [0, 1, 2, 3]) { const c = group(root, 'wire'); c.rotation.y = a * H; cable(c, [[0, 0.07, 0.15], [0, 0.16, 0.13], [0, 0.26, 0.06]], 0.011) }
  },
  lance(root) {
    fin(root, [[-0.16, 0.11], [-0.5, 0.17], [-0.22, -0.02]], 0.115, TEAM)
    cable(root, [[0.06, -0.04, -0.12], [0.03, -0.1, 0], [0.07, -0.08, 0.14]])
  },
  leech(root) {
    fin(root, [[-0.14, 0.24], [-0.42, 0.34], [-0.22, 0.17]], 0.04, TEAM)
    cable(root, [[0.11, 0.1, -0.2], [0.17, 0.12, -0.05], [0.09, 0.13, 0.09]], 0.013)
  },
  burst(root) {
    both(s => { fin(root, [[0.0, 0.3], [-0.26, 0.42], [-0.04, 0.12]], s * 0.13, TEAM); cable(root, [[s * 0.18, 0.09, -0.1], [s * 0.14, 0.04, -0.17], [s * 0.05, 0.08, -0.15]], 0.013) })
  },
  mortar(root) {
    both(s => {
      cable(root, [[s * 0.1, 0.08, -0.13], [s * 0.13, 0.17, -0.2], [s * 0.07, 0.19, -0.1]], 0.013)
    })
    const barrel = root.getObjectByName('barrel')
    for (const a of [0, 1, 2, 3]) { const g = group(barrel, 'cooler'); g.rotation.y = PI / 4 + a * H; for (const y of [0.29, 0.34, 0.39]) raw(g, 'cooling', cbox(0.1, 0.012, 0.02, 0.003), STEEL, 0, y, 0.105) }
  },
  saver(root) { both(s => fin(root, [[-0.03, 0.13], [-0.22, 0.24], [-0.12, 0.03]], s * 0.115, ARMOR)); vent(root, 0, -0.105, -0.115, 0.14, 0.03, [0.5, PI, 0], 2) },
  plate(root) { fin(root, [[-0.02, 0.185], [-0.34, 0.33], [-0.21, 0.08]], 0.035, TEAM); fin(root, [[0.1, 0.1], [0.32, 0.06], [0.17, -0.04]], 0.035, STEEL) },
  amp(root) { both(s => raw(root, 'prong', front(mirror([[0.03, 0.22], [0.13, 0.27], [0.1, 0.42], [0.09, 0.3], [0.03, 0.27]], s), 0.025, 0.005), STEEL, 0, 0, -0.11)); cable(root, [[0.04, 0, -0.03], [0.12, 0.04, -0.06], [0.05, 0.12, -0.05]]) },
  repair(root) { both(s => cable(root, [[s * 0.03, 0.12, -0.12], [s * 0.12, 0.09, -0.09], [s * 0.11, -0.06, -0.05], [s * 0.05, -0.1, -0.09]])); fin(root, [[-0.05, 0.12], [-0.2, 0.25], [-0.1, 0.06]], 0, ARMOR) },
  fin(root) { fin(root, [[0.02, -0.05], [-0.28, 0.0], [-0.16, -0.13]], 0.05, ARMOR); fin(root, [[0.0, -0.06], [0.15, -0.09], [0.0, -0.13]], 0.045, STEEL) },
  dash(root) { both(s => fin(root, [[-0.05, 0.03], [-0.27, 0.19], [-0.16, 0.01]], s * 0.15, ARMOR, 0.026, [0, 0, -s * 0.5])); vent(root, 0, 0.0, -0.052, 0.07, 0.07, [0, PI, 0]); cable(root, [[-0.06, -0.06, -0.06], [0, -0.1, -0.09], [0.06, -0.06, -0.06]]) },
  overheat(root) { both(s => fin(root, [[0, 0.02], [-0.2, 0.09], [-0.12, -0.06]], s * 0.13, ARMOR)) },
  barrel(root) { fin(root, [[-0.14, 0.29], [-0.36, 0.38], [-0.24, 0.24]], 0.13, ARMOR); cable(root, [[0.13, 0.03, -0.2], [0.16, 0.12, -0.25], [0.14, 0.23, -0.21]], 0.007) },
  kit(root) { fin(root, [[-0.1, 0.12], [-0.3, 0.2], [-0.18, 0.05]], 0.1, ARMOR); fin(root, [[-0.1, 0.12], [-0.3, 0.2], [-0.18, 0.05]], -0.1, ARMOR); vent(root, 0, -0.095, -0.158, 0.16, 0.03, [0, PI, 0], 2) },
  scope(root) {
    fin(root, [[-0.16, 0.47], [-0.4, 0.58], [-0.25, 0.4]], -0.14, TEAM)
    raw(root, 'needle', cyl(0.003, 0.006, 0.2, 5), STEEL, -0.19, 0.56, -0.12, [-0.2, 0, 0])
    raw(root, 'side_lens', cyl(0.018, 0.018, 0.05, 6), VISOR, -0.215, 0.41, -0.02, FWD)
    cable(root, [[-0.14, 0.03, -0.2], [-0.11, 0.18, -0.26], [-0.13, 0.35, -0.21]], 0.007)
  },
}
const save = async (root, id) => {
  if (!wanted.includes(id) && !wanted.includes('all')) return
  made.push(id); DETAIL[id]?.(root)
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
  const b = group(group(root, 'gun'), 'barrel', 0, 0.106, -0.06, 0.7)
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
const part = async (id, f) => { const root = new T.Group(); root.name = id; f(root, (name, g, m, x, y, z, r) => put(root, name, g, m, x, y, z, r)); await save(root, id) }

// ── 다리
await part('hopper', (root, at) => {
  at('pelvis', plate([[-0.17, 0.7], [-0.1, 0.78], [0.12, 0.78], [0.18, 0.7], [0.08, 0.63], [-0.1, 0.63]], 0.26), FRAME)
  at('pelvis_front', plate([[0.1, 0.775], [0.17, 0.76], [0.23, 0.68], [0.12, 0.62]], 0.16), ARMOR)
  at('pelvis_light', cbox(0.08, 0.016, 0.012, 0.003), GLOW, 0, 0.722, 0.208, [-0.65, 0, 0])
  at('axle', cyl(0.045, 0.045, 0.5, 8), STEEL, 0, 0.71, 0, axle)
  const leg = group(root, 'legA', 0, 0.72, 0)
  both(s => {
    const a = (name, g, m, x = 0, y = 0, z = 0, r) => put(leg, name, g, m, s * 0.24 + x, y - 0.72, z, r)
    a('hip', cyl(0.075, 0.075, 0.12, 8), FRAME, 0, 0.71, 0, axle)
    a('hip_light', cyl(0.035, 0.035, 0.135, 6), GLOW, 0, 0.71, 0, axle)
    a('thigh_frame', plate([[0.06, 0.74], [-0.02, 0.77], [-0.3, 0.46], [-0.28, 0.38], [0.02, 0.64]], 0.07), FRAME)
    a('thigh_armor', plate([[0.09, 0.76], [-0.02, 0.82], [-0.2, 0.67], [-0.31, 0.52], [-0.24, 0.51], [0.05, 0.69]], 0.045), TEAM, s * 0.05)
    a('knee', cyl(0.055, 0.055, 0.12, 8), STEEL, 0, 0.42, -0.28, axle)
    a('knee_spur', plate([[-0.27, 0.49], [-0.4, 0.5], [-0.34, 0.39]], 0.06), ARMOR)
    a('shin', plate([[-0.32, 0.4], [-0.22, 0.44], [0.05, 0.13], [0.02, 0.07], [-0.05, 0.09]], 0.05), ARMOR)
    a('shin_light', plate([[-0.25, 0.36], [-0.22, 0.38], [-0.03, 0.17], [-0.05, 0.14]], 0.058, 0.004), GLOW)
    a('spring', cyl(0.016, 0.016, 0.34, 6), STEEL, -s * 0.045, 0.36, -0.12, [0.72, 0, 0])
    a('ankle', cyl(0.04, 0.04, 0.09, 8), STEEL, 0, 0.09, 0, axle)
    a('foot', plate([[-0.13, 0.03], [-0.04, 0.09], [0.07, 0.085], [0.17, 0.035], [0.17, 0], [-0.13, 0]], 0.1), FRAME)
    both(t => a('toe', plate([[0.12, 0.055], [0.24, 0.015], [0.24, 0], [0.12, 0]], 0.04), STEEL, t * 0.032))
  })
})
await part('crab', (root, at) => {
  const hex = (x, z) => [[-x * 0.6, z], [x * 0.6, z], [x, z * 0.4], [x, -z * 0.5], [x * 0.55, -z], [-x * 0.55, -z], [-x, -z * 0.5], [-x, z * 0.4]]
  at('hull', top(hex(0.34, 0.32), 0.14), FRAME, 0, 0.35, 0)
  at('shell', top(hex(0.29, 0.29), 0.07), ARMOR, 0, 0.425, 0)
  at('belly_light', top(hex(0.2, 0.18), 0.03), GLOW, 0, 0.275, 0)
  at('nose', plate([[0.24, 0.42], [0.36, 0.36], [0.34, 0.3], [0.22, 0.29]], 0.22), ARMOR)
  both(s => {
    at('eye', cbox(0.05, 0.022, 0.014, 0.004), VISOR, s * 0.06, 0.365, 0.35)
    at('side_armor', plate([[-0.2, 0.36], [-0.14, 0.45], [0.12, 0.45], [0.2, 0.36], [0.1, 0.3], [-0.12, 0.3]], 0.05), TEAM, s * 0.33)
  })
  const legs = [group(root, 'legA', 0, 0.4, 0), group(root, 'legB', 0, 0.4, 0)]
  both(s => [1, 0, -1].forEach(z => {
    const g = group(legs[(s > 0) === (z !== 0) ? 0 : 1], 'leg', 0, -0.4, z * 0.2); g.rotation.y = -s * z * 0.42
    put(g, 'coxa', cyl(0.05, 0.05, 0.1, 8), STEEL, s * 0.32, 0.38, 0, FWD)
    put(g, 'upper', front(mirror([[0.28, 0.35], [0.3, 0.42], [0.5, 0.55], [0.57, 0.53], [0.55, 0.45], [0.38, 0.35]], s), 0.075), FRAME)
    put(g, 'upper_armor', front(mirror([[0.33, 0.45], [0.48, 0.575], [0.58, 0.565], [0.56, 0.52], [0.5, 0.51], [0.38, 0.43]], s), 0.1), TEAM)
    put(g, 'knee', cyl(0.036, 0.036, 0.1, 8), STEEL, s * 0.545, 0.49, 0, FWD)
    put(g, 'lower', front(mirror([[0.52, 0.48], [0.59, 0.5], [0.66, 0.3], [0.7, 0], [0.67, 0], [0.56, 0.24]], s), 0.065), ARMOR)
    put(g, 'lower_light', front(mirror([[0.565, 0.4], [0.59, 0.41], [0.63, 0.27], [0.61, 0.26]], s), 0.072, 0.004), GLOW)
  }))
})
await part('track', (root, at) => {
  at('hull', plate([[-0.38, 0.18], [-0.36, 0.38], [-0.22, 0.46], [0.22, 0.46], [0.42, 0.34], [0.36, 0.18]], 0.46), FRAME)
  at('glacis', plate([[0.16, 0.465], [0.24, 0.47], [0.45, 0.34], [0.4, 0.24], [0.34, 0.3]], 0.4), ARMOR)
  at('front_light', cbox(0.2, 0.018, 0.014, 0.004), VISOR, 0, 0.42, 0.335, [-0.55, 0, 0])
  at('engine', plate([[-0.3, 0.44], [-0.4, 0.4], [-0.45, 0.28], [-0.36, 0.22]], 0.34), ARMOR)
  both(s => {
    at('exhaust', cbox(0.1, 0.05, 0.02, 0.006), GLOW, s * 0.1, 0.31, -0.435)
    at('pod', plate([[-0.45, 0.2], [-0.35, 0.34], [0.33, 0.34], [0.47, 0.22], [0.36, 0.02], [-0.33, 0.02]], 0.17), FRAME, s * 0.36)
    for (let i = 0; i < 9; i++) at('tread', cbox(0.2, 0.024, 0.045, 0.006), STEEL, s * 0.36, 0.016, -0.32 + i * 0.08)
    for (const z of [-0.41, 0.42]) at('tread_end', cbox(0.2, 0.024, 0.13, 0.006), STEEL, s * 0.36, 0.12, z, [z > 0 ? -1.08 : 0.98, 0, 0])
    at('skirt', plate([[-0.42, 0.27], [-0.32, 0.41], [0.3, 0.41], [0.44, 0.27], [0.3, 0.2], [-0.28, 0.2]], 0.05), TEAM, s * 0.455)
    at('fender', top(mirror([[0.27, -0.34], [0.47, -0.32], [0.47, 0.3], [0.27, 0.36]], s), 0.035), ARMOR, 0, 0.38, 0)
    at('skirt_light', cbox(0.012, 0.018, 0.34, 0.004), GLOW, s * 0.482, 0.31, 0)
    for (const z of [-0.24, 0, 0.24]) at('wheel', cyl(0.075, 0.075, 0.2, 8), STEEL, s * 0.365, 0.11, z, axle)
  })
})
await part('dragonfly', (root, at) => {
  at('fuselage', plate([[-0.3, 0.3], [-0.2, 0.4], [0.12, 0.42], [0.3, 0.36], [0.26, 0.22], [0.02, 0.18], [-0.2, 0.22]], 0.22), FRAME)
  at('nose', plate([[0.1, 0.43], [0.28, 0.39], [0.42, 0.27], [0.36, 0.22], [0.2, 0.3]], 0.17), ARMOR)
  at('boom', plate([[-0.22, 0.38], [-0.88, 0.36], [-0.92, 0.31], [-0.24, 0.25]], 0.07), FRAME)
  for (const z of [-0.4, -0.58, -0.76]) at('boom_ring', cbox(0.095, 0.105 + (z + 0.76) * 0.12, 0.03, 0.006), GLOW, 0, 0.33, z)
  at('tail_fin', plate([[-0.68, 0.36], [-0.88, 0.54], [-0.98, 0.54], [-0.9, 0.31]], 0.028, 0.006), TEAM)
  both(s => {
    at('eye', cyl(0.05, 0.065, 0.05, 6), VISOR, s * 0.075, 0.31, 0.35, [H - 0.3, 0, -s * 0.5])
    at('side_armor', plate([[-0.24, 0.3], [-0.14, 0.41], [0.14, 0.42], [0.2, 0.32], [0.06, 0.25]], 0.05), TEAM, s * 0.12)
    at('tail_plane', top(mirror([[0.02, -0.72], [0.2, -0.86], [0.2, -0.92], [0.02, -0.88]], s), 0.022, 0.005), TEAM, 0, 0.34, 0)
    at('thruster', cyl(0.045, 0.06, 0.1, 8), STEEL, s * 0.1, 0.17, -0.02)
    at('thruster_light', cyl(0.042, 0.042, 0.014, 8), GLOW, s * 0.1, 0.117, -0.02)
    at('strut', plate([[0.06, 0.2], [0.14, 0.2], [0.2, 0.02], [0.17, 0.02]], 0.025, 0.006), STEEL, s * 0.12)
    at('skid', plate([[-0.1, 0.03], [0.24, 0.03], [0.3, 0.06], [0.27, 0], [-0.1, 0]], 0.035, 0.008), FRAME, s * 0.12)
    const w = group(root, s > 0 ? 'wingA' : 'wingB', s * 0.12, 0.4, 0), blade = (name, pts, h, m, y) => put(w, name, top(mirror(pts, s), h, 0.004), m, 0, y, 0)
    put(w, 'wing_joint', cyl(0.05, 0.05, 0.07, 8), STEEL, 0, 0.01, 0)
    blade('front_spar', [[0, 0.09], [0.76, 0.27], [0.84, 0.23], [0.02, 0.03]], 0.026, FRAME, 0.03)
    blade('front_blade', [[0.1, 0.07], [0.82, 0.24], [0.8, 0.13], [0.62, 0.06], [0.12, 0.0]], 0.012, GLOW, 0.028)
    blade('rear_spar', [[0, -0.02], [0.64, -0.21], [0.7, -0.26], [0.02, -0.08]], 0.026, FRAME, 0.01)
    blade('rear_blade', [[0.1, -0.08], [0.68, -0.25], [0.6, -0.34], [0.42, -0.31], [0.1, -0.17]], 0.012, GLOW, 0.008)
  })
})
await part('beetle', (root, at) => {
  at('hull', plate([[-0.4, 0.24], [-0.34, 0.42], [-0.2, 0.46], [0.22, 0.46], [0.36, 0.36], [0.34, 0.2], [0.1, 0.15], [-0.26, 0.15]], 0.46), FRAME)
  at('head', plate([[0.2, 0.45], [0.36, 0.4], [0.48, 0.28], [0.4, 0.18], [0.24, 0.2]], 0.3), ARMOR)
  at('horn', plate([[0.38, 0.32], [0.56, 0.46], [0.64, 0.6], [0.52, 0.36], [0.44, 0.22]], 0.05), ARMOR)
  at('rear_light', cbox(0.28, 0.03, 0.014, 0.004), GLOW, 0, 0.3, -0.385, [0.35, 0, 0])
  both(s => {
    at('eye', cbox(0.08, 0.035, 0.016, 0.005), VISOR, s * 0.09, 0.33, 0.438, [-0.7, 0, 0])
    at('shell', plate([[-0.48, 0.26], [-0.42, 0.46], [-0.16, 0.6], [0.12, 0.54], [0.26, 0.36], [0.16, 0.26]], 0.1), TEAM, s * 0.46, -0.02, 0, [0, 0, s * 0.3])
    at('shell_inner', plate([[-0.46, 0.28], [-0.36, 0.44], [-0.1, 0.5], [0.16, 0.44], [0.22, 0.32]], 0.16), ARMOR, s * 0.34, -0.02, 0)
    at('shell_light', plate([[-0.34, 0.4], [-0.32, 0.43], [-0.1, 0.52], [0.06, 0.48], [0.05, 0.45], [-0.1, 0.48]], 0.014, 0.004), GLOW, s * 0.508, -0.02, 0, [0, 0, s * 0.3])
    for (const z of [-0.18, 0.16]) {
      at('thruster', cyl(0.07, 0.1, 0.13, 8), STEEL, s * 0.24, 0.11, z)
      at('thruster_light', cyl(0.075, 0.075, 0.016, 8), GLOW, s * 0.24, 0.043, z)
    }
    const w = group(root, s > 0 ? 'wingA' : 'wingB', s * 0.3, 0.24, 0), blade = (name, pts, h, m) => put(w, name, top(mirror(pts, s), h, 0.005), m, 0, 0, 0)
    blade('spar', [[0, 0.1], [0.6, 0.14], [0.68, 0.08], [0.02, 0.02]], 0.035, FRAME)
    blade('blade', [[0.12, 0.06], [0.66, 0.1], [0.68, -0.04], [0.52, -0.2], [0.12, -0.2]], 0.014, GLOW)
    blade('rib', [[0.1, -0.04], [0.5, -0.12], [0.5, -0.15], [0.1, -0.09]], 0.03, FRAME)
  })
})

// ── 몸통
// ── 새 다리. 안쪽 끝이 몸통에 닿는 다리 한 짝을 [x, y]로 그려 z 자리와 벌린 각도로 놓는다
const limbs = (root, y, spots, draw) => {
  const legs = [group(root, 'legA', 0, y, 0), group(root, 'legB', 0, y, 0)]
  both(s => spots.forEach(([z, yaw], i) => {
    const g = group(legs[(i + (s > 0 ? 0 : 1)) % 2], 'leg', 0, -y, z); g.rotation.y = -s * yaw
    draw((name, pts, d, m, b) => put(g, name, front(mirror(pts, s), d, b), m), (name, x, y, r, w, m = STEEL) => put(g, name, cyl(r, r, w, 8), m, s * x, y, 0, FWD), g, s, i)
  }))
}
await part('wheel', (root, at) => {
  const w = group(root, 'legA', 0, 0.36, 0), ring = (r, t, m, n = 6) => raw(w, 'ring', new T.TorusGeometry(r, t, n, 20).rotateY(H), m)
  ring(0.29, 0.06, FRAME); ring(0.232, 0.022, GLOW, 4)
  both(s => raw(w, 'rim', new T.TorusGeometry(0.262, 0.02, 4, 20).rotateY(H), ARMOR, s * 0.05))
  for (let i = 0; i < 16; i++) { const a = i * PI / 8; raw(w, 'tread', cbox(0.15, 0.03, 0.07, 0.008), i % 2 ? STEEL : PANEL, 0, Math.cos(a) * 0.342, Math.sin(a) * 0.342, [a, 0, 0]) }
  for (let i = 0; i < 3; i++) raw(w, 'spoke', cbox(0.05, 0.44, 0.045, 0.01), STEEL, 0, 0, 0, [i * PI / 3, 0, 0])
  put(w, 'hub', cyl(0.075, 0.075, 0.2, 8), STEEL, 0, 0, 0, axle)
  at('saddle', top([[-0.13, 0.2], [0.13, 0.2], [0.17, 0.05], [0.15, -0.2], [-0.15, -0.2], [-0.17, 0.05]], 0.06), ARMOR, 0, 0.71, 0)
  at('neck', cbox(0.2, 0.05, 0.24), FRAME, 0, 0.7, 0)
  both(s => {
    at('fork', plate([[-0.06, 0.32], [0.06, 0.32], [0.13, 0.52], [0.12, 0.73], [-0.14, 0.73], [-0.13, 0.5]], 0.045), FRAME, s * 0.135)
    at('fork_armor', plate([[-0.03, 0.36], [0.07, 0.4], [0.2, 0.58], [0.16, 0.72], [-0.2, 0.72], [-0.13, 0.5]], 0.045), TEAM, s * 0.172)
    at('axle_cap', cyl(0.06, 0.05, 0.05, 6), STEEL, s * 0.17, 0.36, 0, axle); at('axle_light', cyl(0.03, 0.03, 0.02, 6), GLOW, s * 0.2, 0.36, 0, axle)
    fin(root, [[-0.12, 0.7], [-0.52, 0.66], [-0.36, 0.52], [-0.12, 0.56]], s * 0.13, TEAM, 0.03); fin(root, [[0.14, 0.7], [0.44, 0.56], [0.16, 0.58]], s * 0.12, ARMOR, 0.03)
    at('lamp', cbox(0.04, 0.03, 0.02, 0.005), VISOR, s * 0.09, 0.68, 0.225)
    cable(root, [[s * 0.13, 0.68, -0.14], [s * 0.2, 0.52, -0.2], [s * 0.16, 0.4, -0.06]])
  })
  vent(root, 0, 0.67, -0.205, 0.16, 0.06, [0, PI, 0])
})
await part('strider', (root, at) => {
  const kite = (x, f, b) => [[0, f], [x, f * 0.35], [x * 0.8, -b * 0.6], [x * 0.3, -b], [-x * 0.3, -b], [-x * 0.8, -b * 0.6], [-x, f * 0.35]]
  at('hull', top(kite(0.2, 0.36, 0.3), 0.1), FRAME, 0, 0.53, 0); at('shell', top(kite(0.17, 0.3, 0.25), 0.05), ARMOR, 0, 0.595, 0); at('belly', top(kite(0.12, 0.2, 0.18), 0.03), GLOW, 0, 0.472, 0)
  both(s => { at('eye', cbox(0.05, 0.02, 0.05, 0.006), VISOR, s * 0.07, 0.55, 0.25, [0, s * 0.7, 0]); fin(root, [[-0.1, 0.59], [-0.44, 0.7], [-0.26, 0.52]], s * 0.13, TEAM) })
  limbs(root, 0.55, [[0.13, 0.62], [-0.12, -0.62]], (p, j) => {
    j('hip', 0.17, 0.55, 0.05, 0.1)
    p('upper', [[0.15, 0.52], [0.15, 0.58], [0.5, 0.74], [0.54, 0.7]], 0.055, FRAME); p('upper_armor', [[0.22, 0.6], [0.46, 0.76], [0.56, 0.75], [0.52, 0.68], [0.28, 0.57]], 0.075, TEAM)
    j('knee', 0.52, 0.71, 0.035, 0.09)
    p('shin', [[0.5, 0.72], [0.55, 0.72], [0.88, 0.07], [0.84, 0.05]], 0.04, STEEL, 0.008); p('shin_light', [[0.57, 0.62], [0.585, 0.63], [0.76, 0.29], [0.745, 0.28]], 0.048, GLOW, 0.004)
    p('float', [[0.7, 0.035], [0.78, 0.07], [0.94, 0.07], [1.0, 0.035], [0.94, 0.012], [0.76, 0.012]], 0.2, ARMOR); p('float_light', [[0.76, 0.0], [0.76, 0.014], [0.94, 0.014], [0.94, 0.0]], 0.16, GLOW, 0.003)
  })
})
await part('centipede', (root, at) => {
  const zs = [0.44, 0.22, 0, -0.22, -0.44]
  zs.forEach((z, i) => {
    const k = [0.86, 1, 1, 0.96, 0.8][i], h = [0.4, 0.43, 0.46, 0.43, 0.38][i]
    at('core', cbox(0.3 * k, 0.17, 0.2), FRAME, 0, h - 0.14, z)
    at('shell', front([[-0.24 * k, h - 0.13], [-0.19 * k, h - 0.03], [-0.1, h], [0.1, h], [0.19 * k, h - 0.03], [0.24 * k, h - 0.13]], 0.205), i % 2 ? ARMOR : TEAM, 0, 0, z)
    at('rib_light', cbox(0.2 * k, 0.012, 0.02, 0.003), GLOW, 0, h - 0.035, z - 0.112)
    if (i !== 2) raw(root, 'ridge', plate([[z + 0.05, h - 0.01], [z - 0.02, h + 0.02], [z - 0.11, h + 0.07], [z - 0.07, h - 0.01]], 0.03, 0.006), STEEL)
  })
  at('head', plate([[0.5, 0.36], [0.64, 0.33], [0.74, 0.24], [0.68, 0.17], [0.5, 0.18]], 0.24), ARMOR)
  both(s => {
    at('eye', cbox(0.05, 0.025, 0.02, 0.005), VISOR, s * 0.075, 0.3, 0.69, [-0.6, 0, 0]); raw(root, 'jaw', top(mirror([[0.05, 0.68], [0.13, 0.7], [0.12, 0.84], [0.04, 0.92], [0.075, 0.8]], s), 0.03, 0.006), STEEL, 0, 0.2, 0)
    raw(root, 'feeler', cyl(0.004, 0.009, 0.3, 5), STEEL, s * 0.13, 0.42, 0.76, [0.95, 0, -s * 0.4]); fin(root, [[-0.5, 0.35], [-0.86, 0.45], [-0.62, 0.24]], s * 0.08, TEAM)
  })
  limbs(root, 0.3, [[0.46, 0.3], [0.23, 0.12], [0, 0], [-0.23, -0.12], [-0.46, -0.3]], p => {
    p('upper', [[0.13, 0.28], [0.14, 0.33], [0.32, 0.36], [0.36, 0.31], [0.3, 0.28]], 0.07, STEEL)
    p('lower', [[0.29, 0.35], [0.37, 0.34], [0.45, 0.0], [0.41, 0.0], [0.32, 0.18]], 0.055, ARMOR); p('lower_light', [[0.348, 0.26], [0.362, 0.265], [0.4, 0.12], [0.386, 0.115]], 0.062, GLOW, 0.003)
  })
})
await part('spider', (root, at) => {
  const hex = (x, z) => [[-x * 0.55, z], [x * 0.55, z], [x, 0], [x * 0.55, -z], [-x * 0.55, -z], [-x, 0]]
  at('hull', top(hex(0.24, 0.23), 0.16), FRAME, 0, 0.55, 0.02); at('deck', top(hex(0.2, 0.19), 0.05), ARMOR, 0, 0.635, 0.02)
  at('abdomen', plate([[-0.18, 0.5], [-0.24, 0.66], [-0.4, 0.74], [-0.58, 0.68], [-0.64, 0.54], [-0.5, 0.44], [-0.28, 0.44]], 0.26, 0.03), ARMOR)
  at('abdomen_top', plate([[-0.25, 0.68], [-0.4, 0.77], [-0.58, 0.71], [-0.62, 0.64], [-0.4, 0.7]], 0.17), TEAM)
  for (const z of [-0.34, -0.45, -0.56]) at('web_tank', cbox(0.275, 0.12, 0.035, 0.006), GLOW, 0, 0.57, z)
  at('spinner', cyl(0.03, 0.06, 0.1, 6), STEEL, 0, 0.5, -0.66, [H + 0.5, 0, 0]); at('spinner_light', cyl(0.024, 0.024, 0.02, 6), VISOR, 0, 0.47, -0.71, [H + 0.5, 0, 0])
  at('face', plate([[0.2, 0.6], [0.32, 0.56], [0.34, 0.49], [0.22, 0.47]], 0.2), ARMOR)
  both(s => { for (const [x, y, z] of [[0.035, 0.545, 0.338], [0.08, 0.57, 0.31]]) at('eye', cbox(0.032, 0.026, 0.02, 0.005), VISOR, s * x, y, z, [-0.4, 0, 0]); raw(root, 'fang', plate([[0.3, 0.49], [0.38, 0.46], [0.35, 0.34], [0.32, 0.44]], 0.025, 0.006), STEEL, s * 0.06) })
  limbs(root, 0.55, [[0.13, 0.85], [0.05, 0.3], [-0.04, -0.25], [-0.12, -0.75]], (p, j) => {
    j('hip', 0.22, 0.54, 0.042, 0.08)
    p('upper', [[0.2, 0.51], [0.2, 0.57], [0.42, 0.88], [0.47, 0.85]], 0.05, FRAME); p('upper_armor', [[0.25, 0.65], [0.4, 0.92], [0.49, 0.92], [0.46, 0.84], [0.3, 0.62]], 0.068, TEAM)
    j('knee', 0.46, 0.87, 0.032, 0.08)
    p('lower', [[0.43, 0.88], [0.5, 0.88], [0.64, 0.4], [0.72, 0], [0.7, 0], [0.57, 0.4]], 0.045, ARMOR, 0.008); p('lower_light', [[0.51, 0.74], [0.525, 0.745], [0.615, 0.42], [0.6, 0.415]], 0.052, GLOW, 0.003)
  })
})
await part('snail', (root, at) => {
  const oct = (x, z, c) => [[-x + c, z], [x - c, z], [x, z - c], [x, -z + c], [x - c, -z], [-x + c, -z], [-x, -z + c], [-x, z - c]]
  at('skirt', top(oct(0.46, 0.56, 0.16), 0.13), FRAME, 0, 0.1, 0); at('under_light', top(oct(0.4, 0.5, 0.14), 0.02), GLOW, 0, 0.03, 0)
  at('skirt_armor', top(oct(0.43, 0.52, 0.15), 0.06), ARMOR, 0, 0.19, 0); at('hull', top(oct(0.33, 0.4, 0.12), 0.18), FRAME, 0, 0.29, -0.02); at('deck', top(oct(0.29, 0.35, 0.1), 0.05), ARMOR, 0, 0.415, -0.02)
  at('glacis', plate([[0.32, 0.4], [0.52, 0.24], [0.5, 0.2], [0.3, 0.22]], 0.4), ARMOR)
  both(s => {
    at('side', plate([[-0.42, 0.17], [-0.36, 0.33], [0.28, 0.33], [0.42, 0.17]], 0.06), TEAM, s * 0.4); at('side_light', cbox(0.02, 0.018, 0.4, 0.004), GLOW, s * 0.435, 0.25, -0.03)
    raw(root, 'stalk', cyl(0.012, 0.018, 0.26, 6), STEEL, s * 0.13, 0.45, 0.42, [0.5, 0, -s * 0.25]); at('stalk_eye', cbox(0.045, 0.045, 0.045, 0.01), VISOR, s * 0.16, 0.565, 0.485)
    raw(root, 'emitter', cyl(0.07, 0.09, 0.2, 8), STEEL, s * 0.19, 0.23, -0.53, FWD); at('emitter_light', cyl(0.055, 0.055, 0.02, 8), GLOW, s * 0.19, 0.23, -0.635, FWD)
    fin(root, [[-0.3, 0.34], [-0.66, 0.5], [-0.46, 0.24]], s * 0.36, TEAM, 0.035); at('mark', cbox(0.06, 0.014, 0.012, 0.003), AMBER, s * 0.2, 0.2, 0.525)
    vent(root, s * 0.31, 0.443, -0.02, 0.05, 0.3, [-H, 0, 0], 5)
  })
  for (const z of [-0.3, 0, 0.3]) both(s => at('pad', cyl(0.09, 0.11, 0.06, 8), STEEL, s * 0.34, 0.03, z))
})
await part('lizard', (root, at) => {
  at('hull', plate([[-0.3, 0.42], [-0.24, 0.55], [0.18, 0.57], [0.32, 0.5], [0.28, 0.38], [-0.1, 0.36]], 0.24), FRAME); at('back', plate([[-0.26, 0.55], [-0.18, 0.585], [0.16, 0.585], [0.27, 0.53], [0.1, 0.52], [-0.16, 0.51]], 0.28), ARMOR)
  at('head', plate([[0.28, 0.55], [0.44, 0.53], [0.66, 0.42], [0.64, 0.37], [0.4, 0.37], [0.27, 0.42]], 0.17), ARMOR); at('brow', plate([[0.3, 0.56], [0.44, 0.555], [0.58, 0.47], [0.4, 0.49]], 0.12), TEAM)
  let z = -0.28, y = 0.47
  const tail = group(group(root, 'tail', 0, y, z), 'joint', 0, -y, -z)
  for (let i = 0; i < 6; i++) {
    const w = 0.17 - i * 0.022, l = 0.15
    put(tail, 'segment', plate([[z, y + w * 0.45], [z - l, y + w * 0.36 - 0.03], [z - l, y - w * 0.36 - 0.03], [z, y - w * 0.45]], w), i % 2 ? ARMOR : FRAME); raw(tail, 'crest', plate([[z - 0.02, y + w * 0.4], [z - 0.13, y + w * 0.4 + 0.07], [z - 0.12, y + w * 0.2]], 0.022, 0.005), TEAM)
    z -= l - 0.012; y -= i < 3 ? 0.045 : 0.012
    put(tail, 'ring', cbox(w * 0.85, w * 0.62, 0.02, 0.004), GLOW, 0, y - 0.005 + 0.012, z)
  }
  both(s => { at('eye', cbox(0.03, 0.022, 0.05, 0.005), VISOR, s * 0.082, 0.47, 0.46); at('flank', plate([[-0.22, 0.42], [-0.16, 0.54], [0.12, 0.54], [0.22, 0.43], [0.02, 0.39]], 0.04), TEAM, s * 0.14) })
  limbs(root, 0.46, [[0.17, 0.35], [-0.18, -0.35]], (p, j) => {
    j('hip', 0.16, 0.46, 0.055, 0.12)
    p('upper', [[0.14, 0.42], [0.14, 0.5], [0.34, 0.45], [0.38, 0.38], [0.32, 0.36]], 0.085, FRAME); p('upper_armor', [[0.18, 0.51], [0.32, 0.5], [0.42, 0.42], [0.37, 0.37], [0.24, 0.45]], 0.105, TEAM)
    j('knee', 0.36, 0.4, 0.045, 0.11)
    p('lower', [[0.32, 0.42], [0.4, 0.4], [0.35, 0.05], [0.27, 0.05]], 0.075, ARMOR); p('foot', [[0.24, 0.0], [0.26, 0.08], [0.37, 0.09], [0.46, 0.0]], 0.13, STEEL)
  })
})
await part('moth', (root, at) => {
  at('fuselage', plate([[-0.42, 0.34], [-0.2, 0.43], [0.2, 0.43], [0.42, 0.34], [0.36, 0.24], [-0.34, 0.24]], 0.24), FRAME); at('back', plate([[-0.38, 0.36], [-0.18, 0.445], [0.18, 0.445], [0.36, 0.38], [0.1, 0.38]], 0.18), ARMOR)
  at('nose', plate([[0.34, 0.37], [0.56, 0.29], [0.52, 0.24], [0.34, 0.25]], 0.16), ARMOR); at('visor', cbox(0.13, 0.03, 0.03, 0.006), VISOR, 0, 0.325, 0.485, [-0.4, 0, 0])
  at('bay', cbox(0.2, 0.05, 0.46), STEEL, 0, 0.225, -0.02)
  for (const z of [0.14, -0.02, -0.18]) both(s => { at('bomb', cyl(0.04, 0.03, 0.11, 6), FRAME, s * 0.055, 0.16, z); at('bomb_light', cyl(0.028, 0.02, 0.02, 6), AMBER, s * 0.055, 0.1, z) })
  both(s => {
    raw(root, 'antenna', plate([[0.42, 0.37], [0.62, 0.52], [0.66, 0.52], [0.5, 0.36]], 0.014, 0.004), STEEL, s * 0.06); at('engine', cyl(0.07, 0.055, 0.22, 8), STEEL, s * 0.12, 0.33, -0.44, FWD); at('engine_light', cyl(0.05, 0.05, 0.02, 8), GLOW, s * 0.12, 0.33, -0.555, FWD)
    at('skid', plate([[-0.2, 0.0], [0.16, 0.0], [0.2, 0.03], [0.04, 0.03], [0.05, 0.24], [-0.02, 0.24], [-0.05, 0.03], [-0.2, 0.03]], 0.03, 0.006), FRAME, s * 0.13)
    const w = group(root, s > 0 ? 'wingA' : 'wingB', s * 0.12, 0.38, 0), blade = (name, pts, h, m, y) => put(w, name, top(mirror(pts, s), h, 0.006), m, 0, y, 0)
    put(w, 'joint', cyl(0.05, 0.05, 0.3, 8), STEEL, 0, 0, 0.02, FWD)
    blade('wing', [[0.0, 0.26], [0.2, 0.24], [0.86, -0.22], [0.9, -0.42], [0.5, -0.3], [0.0, -0.26]], 0.035, FRAME, 0); blade('wing_armor', [[0.06, 0.21], [0.2, 0.2], [0.76, -0.2], [0.74, -0.3], [0.44, -0.22], [0.06, -0.18]], 0.03, TEAM, 0.022)
    blade('edge', [[0.24, 0.225], [0.86, -0.205], [0.85, -0.24], [0.24, 0.19]], 0.012, GLOW, 0.022); blade('rear', [[0.02, -0.2], [0.4, -0.3], [0.46, -0.58], [0.32, -0.54], [0.02, -0.34]], 0.026, ARMOR, -0.02)
  })
})
await part('cicada', (root, at) => {
  at('fuselage', plate([[-0.44, 0.24], [-0.38, 0.36], [-0.1, 0.44], [0.2, 0.44], [0.34, 0.36], [0.32, 0.2], [0.0, 0.15], [-0.3, 0.16]], 0.3, 0.02), FRAME); at('back', plate([[-0.3, 0.38], [-0.08, 0.455], [0.18, 0.455], [0.3, 0.39], [0.0, 0.37]], 0.24), ARMOR)
  at('head', plate([[0.28, 0.4], [0.42, 0.36], [0.44, 0.24], [0.3, 0.2]], 0.34), ARMOR); for (const y of [0.31, 0.27]) at('grille', cbox(0.16, 0.014, 0.02, 0.003), GLOW, 0, y, 0.445)
  for (const z of [-0.18, -0.27, -0.36]) at('drum', cbox(0.315, 0.1, 0.03, 0.006), GLOW, 0, 0.27, z)
  both(s => {
    at('eye', cyl(0.05, 0.06, 0.06, 6), VISOR, s * 0.18, 0.33, 0.36, [0, 0, H]); at('thruster', cyl(0.05, 0.07, 0.1, 8), STEEL, s * 0.19, 0.17, -0.08); at('thruster_light', cyl(0.05, 0.05, 0.014, 8), GLOW, s * 0.19, 0.117, -0.08)
    at('shoulder', plate([[-0.14, 0.32], [-0.08, 0.43], [0.18, 0.43], [0.26, 0.32], [0.1, 0.25]], 0.05), TEAM, s * 0.18)
    for (const [z, d] of [[0.18, 1], [-0.16, -1]]) { raw(root, 'strut', front(mirror([[0.13, 0.2], [0.16, 0.26], [0.32, 0.16], [0.34, 0.02], [0.3, 0.02], [0.28, 0.13]], s), 0.045, 0.008), STEEL, 0, 0, z + d * 0.04); at('claw', cbox(0.09, 0.03, 0.14, 0.008), ARMOR, s * 0.33, 0.015, z + d * 0.05) }
    const w = group(root, s > 0 ? 'wingA' : 'wingB', s * 0.14, 0.42, 0), blade = (name, pts, h, m, y) => put(w, name, top(mirror(pts, s), h, 0.005), m, 0, y, 0)
    put(w, 'joint', cyl(0.045, 0.045, 0.08, 8), STEEL, 0, 0.01, 0.06)
    blade('spar', [[0, 0.12], [0.34, 0.06], [0.62, -0.5], [0.58, -0.56], [0.3, -0.02], [0, 0.04]], 0.03, TEAM, 0.02); blade('film', [[0.04, 0.03], [0.3, -0.03], [0.57, -0.54], [0.44, -0.6], [0.2, -0.38], [0.06, -0.12]], 0.012, GLOW, 0.016)
    blade('vein', [[0.08, 0.02], [0.12, 0.02], [0.46, -0.56], [0.43, -0.58]], 0.022, FRAME, 0.016)
  })
  vent(root, 0, 0.3, -0.445, 0.2, 0.06, [0.4, PI, 0])
})
await part('sentry', (root, at) => {
  at('waist', cyl(0.11, 0.14, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.15, 0.05], [-0.18, 0.3], [-0.1, 0.385], [0.09, 0.385], [0.15, 0.3], [0.12, 0.05]], 0.34), FRAME)
  at('chest', plate([[0.06, 0.04], [0.13, 0.04], [0.21, 0.13], [0.18, 0.17], [0.08, 0.17]], 0.26), ARMOR)
  at('brow', plate([[0.04, 0.4], [0.13, 0.395], [0.22, 0.32], [0.19, 0.3], [0.06, 0.33]], 0.28), ARMOR)
  at('eye_ring', cyl(0.085, 0.1, 0.07, 8), STEEL, 0, 0.235, 0.165, FWD)
  at('eye', cyl(0.055, 0.055, 0.085, 8), VISOR, 0, 0.235, 0.167, FWD)
  at('deck', cyl(0.12, 0.15, 0.03, 8), STEEL, 0, 0.385, -0.02, OCT)
  at('pack', plate([[-0.14, 0.33], [-0.19, 0.29], [-0.19, 0.12], [-0.13, 0.08]], 0.2), ARMOR)
  at('pack_light', cbox(0.1, 0.02, 0.012, 0.004), GLOW, 0, 0.21, -0.187)
  both(s => {
    at('shoulder', plate([[-0.17, 0.29], [-0.13, 0.42], [0.1, 0.43], [0.17, 0.33], [0.1, 0.27]], 0.1), TEAM, s * 0.195, 0, 0, [0, 0, -s * 0.14])
    at('shoulder_light', cbox(0.012, 0.018, 0.17, 0.004), GLOW, s * 0.244, 0.32, 0, [0, 0, -s * 0.14])
    at('hip_plate', plate([[-0.12, 0.03], [-0.13, 0.13], [0.11, 0.13], [0.1, 0.03]], 0.04), TEAM, s * 0.175)
  })
})
await part('shield', (root, at) => {
  at('waist', cyl(0.13, 0.17, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.18, 0.05], [-0.21, 0.36], [-0.12, 0.5], [0.12, 0.5], [0.16, 0.05]], 0.56), FRAME)
  const half = [[0.2, -0.05], [0.36, 0.0], [0.4, 0.12], [0.34, 0.19], [0.34, 0.37], [0.44, 0.42], [0.42, 0.54], [0.3, 0.6]]
  at('shield_wall', front([...half, ...mirror(half, -1).reverse()], 0.08), TEAM, 0, 0, 0.24)
  const inner = [[0.13, 0.02], [0.24, 0.08], [0.26, 0.36], [0.16, 0.4]]
  at('shield_plate', front([...inner, ...mirror(inner, -1).reverse()], 0.05), ARMOR, 0, 0, 0.29)
  at('visor_frame', front([[-0.26, 0.42], [0.26, 0.42], [0.2, 0.54], [-0.2, 0.54]], 0.05), FRAME, 0, 0, 0.285)
  at('visor', cbox(0.3, 0.032, 0.014, 0.005), VISOR, 0, 0.475, 0.312)
  at('emitter', cyl(0.075, 0.085, 0.03, 6), STEEL, 0, 0.22, 0.32, FWD)
  at('emitter_light', cyl(0.045, 0.045, 0.036, 6), GLOW, 0, 0.22, 0.322, FWD)
  at('pack', plate([[-0.16, 0.44], [-0.22, 0.38], [-0.22, 0.14], [-0.15, 0.08]], 0.34), ARMOR)
  both(s => {
    at('energy_line', front(mirror([[0.1, 0.2], [0.2, 0.3], [0.2, 0.33], [0.1, 0.235]], s), 0.012, 0.003), GLOW, 0, 0, 0.318)
    at('energy_line', front(mirror([[0.1, 0.225], [0.2, 0.13], [0.2, 0.1], [0.1, 0.195]], s), 0.012, 0.003), GLOW, 0, 0, 0.318)
    at('shoulder', plate([[-0.18, 0.38], [-0.12, 0.53], [0.12, 0.54], [0.18, 0.4]], 0.12), ARMOR, s * 0.3)
    at('side', cbox(0.08, 0.2, 0.2), STEEL, s * 0.3, 0.24, 0)
    at('vent_light', cbox(0.03, 0.12, 0.012, 0.004), GLOW, s * 0.09, 0.26, -0.217)
  })
})
await part('herald', (root, at) => {
  at('waist', cyl(0.07, 0.1, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.1, 0.05], [-0.13, 0.28], [-0.07, 0.35], [0.08, 0.35], [0.13, 0.24], [0.07, 0.05]], 0.22), FRAME)
  at('chest', plate([[0.04, 0.04], [0.1, 0.05], [0.18, 0.18], [0.13, 0.24], [0.06, 0.24]], 0.17), ARMOR)
  at('head', plate([[-0.1, 0.32], [-0.08, 0.41], [0.08, 0.42], [0.2, 0.34], [0.16, 0.27], [0, 0.29]], 0.15), ARMOR)
  at('visor', plate([[0.08, 0.385], [0.17, 0.345], [0.155, 0.3], [0.06, 0.32]], 0.165, 0.006), VISOR)
  at('mast', cyl(0.01, 0.018, 0.56, 6), STEEL, 0, 0.66, -0.1)
  at('mast_fin', plate([[-0.12, 0.52], [-0.19, 0.74], [-0.17, 0.9], [-0.11, 0.8]], 0.02, 0.005), TEAM)
  at('beacon', cyl(0.022, 0.022, 0.06, 6), GLOW, 0, 0.95, -0.1)
  for (const y of [0.6, 0.68]) at('mast_ring', cyl(0.045, 0.045, 0.014, 8), GLOW, 0, y, -0.1)
  both(s => {
    at('side_fin', plate([[-0.18, 0.12], [-0.2, 0.33], [-0.06, 0.37], [0.09, 0.28], [0.05, 0.12]], 0.045), TEAM, s * 0.135)
    at('fin_light', cbox(0.012, 0.016, 0.15, 0.004), GLOW, s * 0.159, 0.24, -0.05)
    at('ear', plate([[-0.12, 0.38], [-0.2, 0.56], [-0.15, 0.56], [-0.02, 0.4]], 0.022, 0.006), ARMOR, s * 0.085, 0, 0, [0, 0, -s * 0.25])
  })
})
await part('porter', (root, at) => {
  at('waist', cyl(0.15, 0.19, 0.1, 8), STEEL, 0, 0.04, 0, OCT)
  at('core', plate([[-0.2, 0.08], [-0.26, 0.28], [-0.16, 0.42], [0.14, 0.42], [0.24, 0.28], [0.16, 0.08]], 0.46), FRAME)
  at('chest', plate([[0.1, 0.07], [0.19, 0.08], [0.28, 0.2], [0.22, 0.24], [0.1, 0.24]], 0.34), ARMOR)
  at('yoke', plate([[-0.17, 0.34], [-0.14, 0.44], [0.14, 0.44], [0.2, 0.36], [0.12, 0.32]], 0.68), ARMOR)
  at('brow', plate([[0.12, 0.42], [0.2, 0.4], [0.29, 0.32], [0.24, 0.3], [0.12, 0.34]], 0.3), ARMOR)
  at('visor', plate([[0.14, 0.325], [0.255, 0.315], [0.25, 0.24], [0.14, 0.235]], 0.25, 0.006), VISOR)
  both(s => {
    at('shoulder', plate([[-0.19, 0.18], [-0.21, 0.36], [-0.12, 0.45], [0.12, 0.45], [0.2, 0.34], [0.13, 0.18]], 0.09), TEAM, s * 0.315)
    at('shoulder_light', plate([[-0.14, 0.27], [-0.12, 0.3], [0.12, 0.3], [0.13, 0.27]], 0.012, 0.004), GLOW, s * 0.362)
    at('piston', cyl(0.025, 0.025, 0.2, 6), STEEL, s * 0.23, 0.12, 0.05, [0, 0, -s * 0.5])
    at('exhaust', cyl(0.05, 0.065, 0.16, 8), STEEL, s * 0.12, 0.3, -0.24, [-0.5, 0, 0])
    at('exhaust_light', cyl(0.036, 0.036, 0.012, 8), GLOW, s * 0.12, 0.372, -0.279, [-0.5, 0, 0])
  })
  at('pack', plate([[-0.22, 0.28], [-0.29, 0.22], [-0.27, 0.1], [-0.18, 0.08]], 0.34), ARMOR)
})
await part('granary', (root, at) => {
  at('base', cyl(0.3, 0.26, 0.08, 8), STEEL, 0, 0.04, 0, OCT)
  at('tank', cyl(0.31, 0.31, 0.4, 8), FRAME, 0, 0.26, 0, OCT)
  for (const y of [0.13, 0.4]) at('tank_light', cyl(0.322, 0.322, 0.02, 8), GLOW, 0, y, 0, OCT)
  at('collar', cyl(0.26, 0.35, 0.07, 8), ARMOR, 0, 0.475, 0, OCT)
  at('deck', cyl(0.19, 0.23, 0.05, 8), FRAME, 0, 0.535, 0, OCT)
  for (let i = 0; i < 4; i++) { // 대각선 네 곳의 장갑
    const g = group(root, 'segment'); g.rotation.y = PI / 4 + i * H
    put(g, 'segment_armor', plate([[0.28, 0.06], [0.35, 0.1], [0.385, 0.2], [0.385, 0.36], [0.33, 0.47], [0.28, 0.47]], 0.24), TEAM)
    put(g, 'segment_inset', cbox(0.1, 0.13, 0.014, 0.004), FRAME, 0, 0.28, 0.383)
    put(g, 'segment_cell', cbox(0.05, 0.09, 0.016, 0.004), GLOW, 0, 0.28, 0.386)
  }
  at('face', plate([[0.24, 0.12], [0.33, 0.13], [0.385, 0.22], [0.38, 0.4], [0.3, 0.45], [0.24, 0.45]], 0.24), ARMOR)
  at('visor', cbox(0.17, 0.05, 0.016, 0.005), VISOR, 0, 0.335, 0.384)
  at('back', plate([[-0.26, 0.42], [-0.36, 0.36], [-0.37, 0.16], [-0.26, 0.1]], 0.24), ARMOR)
  both(s => {
    at('side_joint', cyl(0.09, 0.09, 0.09, 8), STEEL, s * 0.31, 0.27, 0, axle)
    at('vent', cbox(0.05, 0.14, 0.016, 0.005), STEEL, s * 0.05, 0.26, -0.367)
  })
})

// ── 무기: gun 그룹만 쏠 때 움직인다
await part('brawler', (root, at) => {
  at('waist', cyl(0.13, 0.17, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.17, 0.05], [-0.21, 0.32], [-0.1, 0.42], [0.1, 0.42], [0.18, 0.3], [0.12, 0.05]], 0.44), FRAME)
  at('belly', plate([[0.06, 0.04], [0.14, 0.05], [0.2, 0.14], [0.17, 0.18], [0.06, 0.18]], 0.24), ARMOR)
  at('jaw', plate([[0.08, 0.32], [0.2, 0.34], [0.27, 0.41], [0.22, 0.44], [0.06, 0.42]], 0.17), ARMOR)
  at('head', plate([[-0.08, 0.4], [-0.07, 0.52], [0.06, 0.54], [0.19, 0.5], [0.17, 0.42]], 0.18), TEAM)
  at('crest', plate([[-0.14, 0.46], [-0.18, 0.62], [0, 0.6], [0.2, 0.53], [0.06, 0.52]], 0.035), ARMOR)
  at('chest_scar', cbox(0.03, 0.03, 0.02, 0.004), AMBER, 0, 0.255, 0.19)
  both(s => {
    at('eye', front(mirror([[0.02, 0.45], [0.085, 0.475], [0.08, 0.495], [0.02, 0.475]], s), 0.03, 0.004), VISOR, 0, 0, 0.18)
    at('pec', front(mirror([[0.02, 0.19], [0.18, 0.21], [0.22, 0.32], [0.12, 0.36], [0.02, 0.33]], s), 0.07), TEAM, 0, 0, 0.165, [0, s * 0.18, 0])
    at('pauldron', plate([[-0.17, 0.26], [-0.19, 0.4], [-0.09, 0.5], [0.1, 0.5], [0.19, 0.38], [0.15, 0.26]], 0.17), TEAM, s * 0.27, 0, 0, [0, 0, -s * 0.18])
    at('pauldron_rim', plate([[-0.17, 0.25], [-0.17, 0.29], [0.16, 0.29], [0.15, 0.25]], 0.185), FRAME, s * 0.268, 0, 0, [0, 0, -s * 0.18])
    at('pauldron_light', cbox(0.012, 0.02, 0.18, 0.004), GLOW, s * 0.36, 0.33, 0, [0, 0, -s * 0.18])
    at('exhaust', cyl(0.04, 0.05, 0.2, 8), STEEL, s * 0.12, 0.43, -0.2, [-0.45, 0, 0])
    at('exhaust_light', cyl(0.028, 0.028, 0.012, 8), GLOW, s * 0.12, 0.522, -0.244, [-0.45, 0, 0])
  })
})
await part('turtle', (root, at) => {
  at('waist', cyl(0.15, 0.19, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.2, 0.05], [-0.24, 0.24], [-0.1, 0.34], [0.14, 0.33], [0.2, 0.2], [0.14, 0.05]], 0.48), FRAME)
  at('plastron', plate([[0.08, 0.04], [0.17, 0.05], [0.23, 0.15], [0.2, 0.22], [0.08, 0.22]], 0.38), ARMOR)
  at('neck', cyl(0.05, 0.06, 0.14, 8), STEEL, 0, 0.27, 0.2, FWD)
  at('head', plate([[0.18, 0.23], [0.2, 0.33], [0.3, 0.34], [0.38, 0.29], [0.37, 0.24], [0.28, 0.21]], 0.15), TEAM)
  at('visor', plate([[0.29, 0.315], [0.36, 0.29], [0.355, 0.265], [0.28, 0.285]], 0.162, 0.005), VISOR)
  // 등딱지: 둥근 여섯모 판을 세 단으로 쌓는다
  const ring = (z, y, r, h, k, m, name) => { const g = new T.CylinderGeometry(r * k, r, h, 10); g.rotateY(PI / 10); at(name, g, m, 0, y, z, [-0.3, 0, 0]) }
  ring(-0.06, 0.3, 0.37, 0.1, 0.98, FRAME, 'shell_rim')
  ring(-0.075, 0.37, 0.355, 0.1, 0.82, TEAM, 'shell_low')
  ring(-0.1, 0.45, 0.28, 0.08, 0.7, TEAM, 'shell_mid')
  ring(-0.115, 0.5, 0.19, 0.045, 0.6, ARMOR, 'shell_top')
  const spine = group(root, 'spine', -0, 0.37, -0.075, -0.3)
  for (let i = 0; i < 10; i++) { // 판 사이의 골과 빛
    const a = i / 10 * PI * 2, g = group(spine, 'rib'); g.rotation.y = a
    put(g, 'rib_bar', cbox(0.022, 0.03, 0.16, 0.006), FRAME, 0, 0.03, 0.31, [0.62, 0, 0])
    if (i % 2) put(g, 'rib_light', cbox(0.05, 0.014, 0.012, 0.003), GLOW, 0, -0.065, 0.365)
  }
  both(s => {
    at('hatch', cbox(0.05, 0.13, 0.22), ARMOR, s * 0.29, 0.17, 0.02)
    at('hatch_light', cbox(0.012, 0.018, 0.14, 0.003), GLOW, s * 0.318, 0.17, 0.02)
  })
})
await part('candle', (root, at) => {
  at('waist', cyl(0.09, 0.13, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('dish', cyl(0.24, 0.17, 0.05, 10), ARMOR, 0, 0.085, 0)
  at('dish_rim', cyl(0.25, 0.25, 0.018, 10), FRAME, 0, 0.115, 0)
  at('column', cyl(0.145, 0.165, 0.25, 10), TEAM, 0, 0.24, 0)
  for (const [y, r] of [[0.17, 0.168], [0.3, 0.155]]) at('band', cyl(r, r, 0.02, 10), FRAME, 0, y, 0)
  for (const [a, h] of [[0.5, 0.14], [1.7, 0.09], [2.9, 0.16], [4.1, 0.1], [5.3, 0.13]]) at('wax', cbox(0.05, h, 0.03, 0.012), PANEL, Math.sin(a) * 0.148, 0.365 - h / 2, Math.cos(a) * 0.148, [0, a, 0])
  at('brow', plate([[0.09, 0.3], [0.17, 0.29], [0.215, 0.24], [0.18, 0.225], [0.09, 0.25]], 0.17), ARMOR)
  at('visor', plate([[0.1, 0.235], [0.178, 0.228], [0.172, 0.18], [0.1, 0.175]], 0.13, 0.005), VISOR)
  at('cup', cyl(0.17, 0.13, 0.05, 10), FRAME, 0, 0.385, 0)
  at('cup_glow', cyl(0.12, 0.12, 0.012, 10), AMBER, 0, 0.412, 0)
  at('wick', cyl(0.012, 0.016, 0.07, 6), STEEL, 0, 0.44, 0)
  both(s => {
    at('arm', plate([[-0.06, 0.24], [-0.08, 0.36], [0.06, 0.37], [0.08, 0.26]], 0.06), ARMOR, s * 0.18)
    at('arm_light', cbox(0.012, 0.018, 0.09, 0.003), GLOW, s * 0.214, 0.31, 0)
    at('prong', plate([[-0.02, 0.38], [-0.05, 0.5], [0, 0.56], [0.03, 0.48], [0.02, 0.38]], 0.02, 0.005), STEEL, s * 0.155)
  })
})
await part('urchin', (root, at) => {
  at('waist', cyl(0.14, 0.18, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.24, 0.05], [-0.31, 0.24], [-0.24, 0.42], [-0.02, 0.47], [0.14, 0.36], [0.18, 0.2], [0.12, 0.05]], 0.5), FRAME)
  at('belly', plate([[0.06, 0.04], [0.15, 0.05], [0.22, 0.14], [0.19, 0.2], [0.06, 0.2]], 0.34), ARMOR)
  at('snout', plate([[0.12, 0.22], [0.13, 0.33], [0.26, 0.29], [0.36, 0.22], [0.34, 0.18], [0.2, 0.18]], 0.16), TEAM)
  at('nose', cbox(0.05, 0.035, 0.03, 0.008), FRAME, 0, 0.205, 0.355)
  at('visor', plate([[0.17, 0.3], [0.25, 0.275], [0.245, 0.245], [0.16, 0.265]], 0.172, 0.005), VISOR)
  at('hood', plate([[-0.12, 0.46], [0.02, 0.5], [0.17, 0.39], [0.21, 0.31], [0.12, 0.33], [-0.02, 0.43]], 0.34), TEAM)
  at('spine', plate([[-0.33, 0.2], [-0.27, 0.43], [-0.08, 0.5], [-0.06, 0.45], [-0.23, 0.38], [-0.28, 0.2]], 0.12), ARMOR)
  both(s => {
    at('shoulder', plate([[-0.2, 0.16], [-0.22, 0.36], [-0.12, 0.45], [0.1, 0.42], [0.17, 0.3], [0.12, 0.16]], 0.1), TEAM, s * 0.285)
    at('shoulder_light', plate([[-0.15, 0.27], [-0.13, 0.3], [0.09, 0.3], [0.11, 0.27]], 0.012, 0.004), GLOW, s * 0.338)
    at('socket', cyl(0.05, 0.06, 0.05, 6), STEEL, s * 0.15, 0.44, -0.14, [-0.5, 0, 0])
    at('back_light', cbox(0.03, 0.09, 0.012, 0.004), GLOW, s * 0.12, 0.25, -0.316)
  })
})
await part('jar', (root, at) => {
  at('waist', cyl(0.12, 0.16, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  const lathe = (pts, n = 12) => new T.LatheGeometry(pts.map(p => new T.Vector2(...p)), n)
  at('pot', lathe([[0.001, 0.06], [0.16, 0.06], [0.25, 0.14], [0.285, 0.24], [0.27, 0.34], [0.19, 0.42], [0.17, 0.45], [0.001, 0.45]]), TEAM)
  for (const [y, r] of [[0.15, 0.262], [0.335, 0.278]]) at('band', cyl(r, r, 0.024, 12), FRAME, 0, y, 0)
  at('glow_band', cyl(0.291, 0.291, 0.022, 12), GLOW, 0, 0.24, 0)
  at('lip', cyl(0.21, 0.19, 0.04, 12), ARMOR, 0, 0.455, 0)
  at('deck', cyl(0.16, 0.18, 0.03, 12), FRAME, 0, 0.485, 0)
  at('face', plate([[0.22, 0.27], [0.3, 0.27], [0.3, 0.2], [0.22, 0.19]], 0.2), ARMOR)
  at('visor', cbox(0.14, 0.03, 0.014, 0.005), VISOR, 0, 0.236, 0.302)
  for (let i = 0; i < 6; i++) { // 보호막을 뿜는 여섯 판
    const g = group(root, 'emitter'); g.rotation.y = i / 6 * PI * 2 + PI / 6
    put(g, 'emitter_plate', plate([[0.24, 0.3], [0.29, 0.31], [0.25, 0.4], [0.2, 0.4]], 0.09), ARMOR)
    put(g, 'emitter_light', cbox(0.045, 0.05, 0.012, 0.003), GLOW, 0, 0.352, 0.278, [-0.5, 0, 0])
  }
  both(s => at('handle', new T.TorusGeometry(0.075, 0.018, 5, 8, PI), STEEL, s * 0.265, 0.26, 0, [0, 0, -s * H]))
})
await part('drummer', (root, at) => {
  at('waist', cyl(0.1, 0.14, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.15, 0.05], [-0.18, 0.3], [-0.08, 0.38], [0.1, 0.36], [0.15, 0.24], [0.1, 0.05]], 0.3), FRAME)
  at('belly', plate([[0.05, 0.04], [0.12, 0.05], [0.19, 0.14], [0.16, 0.19], [0.05, 0.19]], 0.22), ARMOR)
  at('visor', plate([[0.12, 0.29], [0.175, 0.28], [0.17, 0.235], [0.11, 0.23]], 0.18, 0.005), VISOR)
  at('brow', plate([[0.06, 0.36], [0.15, 0.35], [0.21, 0.3], [0.17, 0.285], [0.06, 0.31]], 0.22), ARMOR)
  // 머리 위에 비스듬히 얹은 큰북
  const d = group(root, 'big_drum', 0, 0.5, -0.02, 0.45)
  put(d, 'shell', cyl(0.2, 0.17, 0.17, 12), TEAM)
  for (const y of [-0.07, 0.07]) put(d, 'hoop', cyl(0.212 + y * 0.18, 0.212 + y * 0.18, 0.026, 12), FRAME, 0, y, 0)
  put(d, 'skin', cyl(0.186, 0.186, 0.012, 12), PANEL, 0, 0.088, 0)
  put(d, 'skin_ring', new T.TorusGeometry(0.11, 0.008, 4, 14), AMBER, 0, 0.096, 0, [H, 0, 0])
  put(d, 'skin_mark', cyl(0.035, 0.035, 0.012, 6), AMBER, 0, 0.092, 0)
  for (let i = 0; i < 12; i++) { const a = i / 12 * PI * 2; put(d, 'peg', cbox(0.02, 0.05, 0.02, 0.005), STEEL, Math.sin(a) * 0.205, 0, Math.cos(a) * 0.205, [0, a, 0]) }
  at('drum_foot', cyl(0.06, 0.09, 0.09, 8), STEEL, 0, 0.4, -0.04)
  both(s => {
    at('shoulder', plate([[-0.13, 0.2], [-0.15, 0.34], [-0.06, 0.4], [0.07, 0.4], [0.12, 0.32], [0.08, 0.2]], 0.08), TEAM, s * 0.2)
    at('shoulder_light', cbox(0.012, 0.018, 0.14, 0.003), GLOW, s * 0.244, 0.31, -0.01)
  })
})
/** 두 점을 잇는 막대 */
const bar = (a, b, r) => {
  const p = new T.Vector3(...a), d = new T.Vector3(...b).sub(p)
  return cyl(r, r, d.length(), 6).applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize())).translate(p.x + d.x / 2, p.y + d.y / 2, p.z + d.z / 2)
}
await part('goblin', (root, at) => {
  at('waist', cyl(0.09, 0.13, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.14, 0.05], [-0.17, 0.26], [-0.09, 0.36], [0.07, 0.36], [0.13, 0.24], [0.09, 0.05]], 0.25), FRAME)
  at('mask', plate([[0.06, 0.36], [0.12, 0.37], [0.2, 0.28], [0.17, 0.12], [0.11, 0.1], [0.06, 0.16]], 0.2), TEAM)
  at('grin', plate([[0.182, 0.185], [0.198, 0.175], [0.185, 0.145], [0.165, 0.15]], 0.15, 0.004), GLOW)
  for (let i = -2; i <= 2; i++) at('tooth', cbox(0.012, 0.045, 0.02, 0.004), FRAME, i * 0.03, 0.165, 0.186)
  at('brow', plate([[0.1, 0.38], [0.19, 0.34], [0.215, 0.29], [0.13, 0.32]], 0.21), ARMOR)
  at('hat', cyl(0.05, 0.11, 0.09, 6), ARMOR, 0, 0.4, 0)
  both(s => {
    at('eye', cbox(0.05, 0.024, 0.016, 0.004), VISOR, s * 0.052, 0.262, 0.2, [0, 0, s * 0.35])
    at('horn', cyl(0.018, 0.04, 0.14, 6), AMBER, s * 0.09, 0.44, 0.04, [0.1, 0, -s * 0.45])
    at('horn_tip', cyl(0, 0.018, 0.12, 6), AMBER, s * 0.113, 0.555, 0.052, [0.1, 0, s * 0.12])
    at('ear', front(mirror([[0.1, 0.24], [0.31, 0.37], [0.13, 0.31]], s), 0.03, 0.006), TEAM, 0, 0, 0.02)
    at('shoulder', plate([[-0.12, 0.18], [-0.14, 0.3], [-0.05, 0.35], [0.06, 0.33], [0.09, 0.2]], 0.07), ARMOR, s * 0.165)
    at('cloak', plate([[-0.13, 0.33], [-0.19, 0.3], [-0.27, 0.06], [-0.22, -0.02], [-0.17, 0.1]], 0.1), PANEL, s * 0.06)
    at('cloak_light', cbox(0.012, 0.13, 0.012, 0.003), GLOW, s * 0.06, 0.18, -0.246, [0.32, 0, 0])
  })
})
await part('junker', (root, at) => {
  at('waist', cyl(0.13, 0.17, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('core', plate([[-0.22, 0.05], [-0.23, 0.36], [-0.14, 0.44], [0.12, 0.44], [0.2, 0.32], [0.17, 0.05]], 0.34), FRAME)
  at('bib', plate([[0.12, 0.04], [0.19, 0.05], [0.25, 0.16], [0.24, 0.26], [0.13, 0.26]], 0.26), TEAM)
  at('visor', plate([[0.16, 0.38], [0.235, 0.33], [0.23, 0.29], [0.14, 0.29]], 0.2, 0.005), VISOR)
  at('deck', cyl(0.17, 0.19, 0.05, 10), ARMOR, 0, 0.46, 0)
  // 앞에 단 집게. 고철을 물고 있다
  at('claw_arm', bar([0, 0.13, 0.23], [0, 0.09, 0.35], 0.024), STEEL)
  at('claw_hub', cyl(0.04, 0.04, 0.09, 8), FRAME, 0, 0.09, 0.36, [0, 0, H])
  for (const s of [1, -1]) at('claw', plate(s > 0 ? [[0.36, 0.1], [0.44, 0.15], [0.5, 0.1], [0.44, 0.115]] : [[0.36, 0.08], [0.42, 0.02], [0.5, 0.06], [0.43, 0.055]], 0.09, 0.006), AMBER)
  at('bite', cbox(0.05, 0.04, 0.05, 0.008), STEEL, 0.01, 0.085, 0.455, [0.4, 0.5, 0])
  both(s => {
    // 양옆 고철통
    at('bin', plate([[-0.18, 0.16], [-0.21, 0.4], [0.15, 0.4], [0.11, 0.16]], 0.13), TEAM, s * 0.265)
    at('bin_rim', plate([[-0.225, 0.385], [-0.225, 0.42], [0.165, 0.42], [0.165, 0.385]], 0.15), ARMOR, s * 0.265)
    at('bin_stripe', cbox(0.012, 0.035, 0.24, 0.003), AMBER, s * 0.334, 0.27, -0.03)
    at('bin_light', cbox(0.012, 0.02, 0.18, 0.003), GLOW, s * 0.334, 0.33, -0.03)
    at('magnet', new T.TorusGeometry(0.045, 0.017, 5, 8, PI), STEEL, s * 0.265, 0.24, 0.16, [H, 0, 0])
  })
})
await part('hive', (root, at) => {
  at('waist', cyl(0.14, 0.18, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  // 겹겹이 쌓은 벌집
  const tiers = [[0.1, 0.21, 0.24, 0.09], [0.2, 0.27, 0.29, 0.1], [0.31, 0.28, 0.26, 0.1], [0.41, 0.24, 0.19, 0.09]]
  tiers.forEach(([y, a, b, h], i) => at('tier', cyl(b, a, h, 6), i % 2 ? TEAM : ARMOR, 0, y, 0, [0, PI / 6, 0]))
  for (const y of [0.15, 0.257, 0.362]) at('seam', cyl(0.25, 0.25, 0.02, 6), FRAME, 0, y, 0, [0, PI / 6, 0])
  at('deck', cyl(0.18, 0.2, 0.05, 10), FRAME, 0, 0.475, 0)
  for (const [x, y] of [[0, 0.27], [-0.075, 0.23], [0.075, 0.23], [-0.075, 0.315], [0.075, 0.315]]) {
    at('cell', cyl(0.043, 0.043, 0.05, 6), FRAME, x, y, 0.245, FWD)
    at('cell_light', cyl(0.028, 0.028, 0.056, 6), x ? AMBER : VISOR, x, y, 0.245, FWD)
  }
  both(s => { // 드론이 드나드는 양옆의 문
    at('port', cyl(0.12, 0.14, 0.09, 6), FRAME, s * 0.29, 0.27, 0, [0, 0, -s * H])
    at('port_ring', new T.TorusGeometry(0.105, 0.02, 5, 6), ARMOR, s * 0.338, 0.27, 0, [0, H, 0])
    at('port_light', cyl(0.07, 0.07, 0.012, 6), AMBER, s * 0.336, 0.27, 0, [0, 0, H])
    at('perch', cbox(0.12, 0.02, 0.14, 0.006), STEEL, s * 0.37, 0.15, 0)
    at('stay', bar([s * 0.27, 0.09, 0], [s * 0.4, 0.145, 0], 0.014), STEEL)
  })
})
await part('drill', (root, at) => {
  at('joint', cyl(0.07, 0.07, 0.12, 8), STEEL, 0.03, 0, 0, axle)
  at('forearm', plate([[-0.14, -0.06], [-0.12, 0.08], [0.04, 0.095], [0.2, 0.07], [0.2, -0.07], [-0.04, -0.095]], 0.14), FRAME, 0.12)
  at('forearm_armor', plate([[-0.17, 0.02], [-0.12, 0.12], [0.08, 0.13], [0.2, 0.09], [0.16, 0.04], [-0.06, 0.04]], 0.17), TEAM, 0.125)
  at('forearm_light', cbox(0.012, 0.018, 0.18, 0.004), GLOW, 0.194, -0.02, 0.03)
  at('booster', cyl(0.05, 0.065, 0.06, 8), STEEL, 0.12, 0, -0.16, [-H, 0, 0])
  const g = group(root, 'gun', 0.12, 0, 0), a = (name, geo, m, z, r = [H, 0, 0]) => put(g, name, geo, m, 0, 0, z, r)
  a('rod', cyl(0.045, 0.045, 0.3, 8), STEEL, 0.07) // 내지를 때 팔과 드릴을 잇는다
  a('chuck', cyl(0.115, 0.13, 0.06, 8), STEEL, 0.23)
  a('chuck_light', cyl(0.095, 0.095, 0.03, 8), GLOW, 0.27)
  ;[[0.13, 0.31], [0.108, 0.38], [0.084, 0.45], [0.06, 0.52]].forEach(([r, z], i) => { // 비틀린 칼날 사이로 빛이 샌다
    a('blade', cyl(r * 0.72, r, 0.056, 6), i % 2 ? STEEL : ARMOR, z, [H, i * 0.26, 0])
    a('blade_glow', cyl(r * 0.6, r * 0.66, 0.03, 6), GLOW, z + 0.036, [H, i * 0.26, 0])
  })
  a('tip', cyl(0, 0.042, 0.11, 6), STEEL, 0.6)
})
await part('rapid', (root, at) => {
  at('joint', cyl(0.06, 0.06, 0.1, 8), STEEL, 0.03, 0, 0, axle)
  at('receiver', plate([[-0.15, -0.05], [-0.13, 0.07], [0.1, 0.08], [0.18, 0.04], [0.18, -0.06], [-0.08, -0.08]], 0.12), FRAME, 0.1)
  at('receiver_armor', plate([[-0.17, 0.03], [-0.12, 0.11], [0.08, 0.115], [0.2, 0.06], [0.16, 0.02], [-0.08, 0.02]], 0.15), TEAM, 0.105)
  at('magazine', plate([[-0.08, -0.05], [-0.11, -0.17], [0, -0.19], [0.05, -0.06]], 0.075), ARMOR, 0.1)
  at('magazine_light', cbox(0.08, 0.05, 0.016, 0.004), GLOW, 0.1, -0.12, -0.03)
  at('sight', cbox(0.03, 0.03, 0.08), FRAME, 0.1, 0.125, 0.02)
  at('sight_lens', cbox(0.018, 0.018, 0.01, 0.003), VISOR, 0.1, 0.126, 0.063)
  const g = group(root, 'gun', 0.1, 0, 0)
  put(g, 'shroud', plate([[0.12, -0.045], [0.12, 0.05], [0.3, 0.04], [0.34, 0], [0.3, -0.045]], 0.11), ARMOR)
  put(g, 'shroud_light', cbox(0.118, 0.014, 0.13, 0.004), GLOW, 0, 0, 0.22)
  both(s => {
    put(g, 'barrel', cyl(0.019, 0.022, 0.24, 6), STEEL, s * 0.032, 0, 0.37, FWD)
    put(g, 'muzzle', cyl(0.029, 0.029, 0.05, 6), FRAME, s * 0.032, 0, 0.475, FWD)
  })
})
await part('twin', (root, at) => {
  at('mount', cyl(0.06, 0.08, 0.05, 8), STEEL, 0.02, 0.005, 0, OCT)
  at('beam', cbox(0.17, 0.045, 0.1), STEEL, -0.035, -0.025, 0)
  at('pod', plate([[-0.2, 0.05], [-0.16, 0.17], [0.08, 0.18], [0.16, 0.13], [0.15, 0.02], [-0.12, 0.01]], 0.13), FRAME, 0.02)
  at('pod_armor', plate([[-0.22, 0.1], [-0.15, 0.2], [0.06, 0.21], [0.18, 0.14], [0.1, 0.1]], 0.17), TEAM, 0.02)
  at('pod_light', cbox(0.176, 0.016, 0.14, 0.004), GLOW, 0.02, 0.135, -0.03)
  at('vent', cbox(0.08, 0.05, 0.03, 0.006), STEEL, 0.02, 0.1, -0.19)
  const g = group(root, 'gun', 0.02, 0.09, 0)
  put(g, 'core', cyl(0.026, 0.026, 0.38, 6), GLOW, 0, 0, 0.33, FWD)
  for (const y of [1, -1]) put(g, 'rail', plate([[0.08, y * 0.024], [0.08, y * 0.055], [0.34, y * 0.055], [0.52, y * 0.04], [0.52, y * 0.02]], 0.05, 0.006), ARMOR)
  for (const z of [0.2, 0.36]) put(g, 'clamp', cbox(0.085, 0.13, 0.03, 0.008), FRAME, 0, 0, z)
  put(g, 'muzzle', cyl(0.052, 0.06, 0.07, 8), FRAME, 0, 0, 0.535, FWD)
  put(g, 'muzzle_light', cyl(0.03, 0.03, 0.074, 6), GLOW, 0, 0, 0.537, FWD)
})
await part('flak', (root, at) => {
  at('mount', cyl(0.06, 0.09, 0.06, 8), STEEL, 0.05, 0.02, 0, OCT)
  at('beam', cbox(0.18, 0.045, 0.1), STEEL, -0.01, -0.025, 0)
  at('bracket', plate([[-0.08, 0], [-0.05, 0.15], [0.05, 0.15], [0.1, 0]], 0.05), FRAME, 0.05)
  const g = group(root, 'gun', 0.08, 0.13, 0), pod = group(g, 'pod', 0, 0.04, 0, -0.5)
  put(pod, 'box', cbox(0.23, 0.23, 0.32, 0.02), FRAME)
  for (const s of [1, -1]) {
    put(pod, 'side_armor', plate([[-0.18, -0.08], [-0.15, 0.1], [0.08, 0.13], [0.18, 0.09], [0.14, -0.1], [-0.1, -0.12]], 0.035), TEAM, s * 0.122)
    put(pod, 'side_light', cbox(0.01, 0.016, 0.16, 0.003), GLOW, s * 0.142, 0, 0)
    for (const y of [1, -1]) {
      put(pod, 'tube', cyl(0.05, 0.05, 0.05, 8), STEEL, s * 0.056, y * 0.056, 0.16, FWD)
      put(pod, 'missile', cyl(0, 0.036, 0.09, 6), ARMOR, s * 0.056, y * 0.056, 0.22, FWD)
      put(pod, 'missile_light', cyl(0.038, 0.038, 0.012, 6), GLOW, s * 0.056, y * 0.056, 0.184, FWD)
    }
  }
  put(pod, 'roof', plate([[-0.16, 0.11], [-0.12, 0.145], [0.1, 0.145], [0.2, 0.12], [0.16, 0.105]], 0.18), ARMOR)
  put(pod, 'exhaust', cbox(0.15, 0.15, 0.03, 0.008), STEEL, 0, 0, -0.165)
})
await part('sniper', (root, at) => {
  at('mount', cyl(0.12, 0.15, 0.06, 8), STEEL, 0, 0.02, 0, OCT)
  at('receiver', plate([[-0.3, 0.09], [-0.26, 0.22], [0.08, 0.25], [0.18, 0.2], [0.16, 0.07], [-0.1, 0.04]], 0.14), FRAME)
  at('stock', plate([[-0.22, 0.21], [-0.42, 0.2], [-0.46, 0.05], [-0.38, 0.05], [-0.34, 0.12], [-0.22, 0.1]], 0.07), ARMOR)
  both(s => {
    at('receiver_armor', plate([[-0.24, 0.1], [-0.2, 0.22], [0.08, 0.24], [0.21, 0.17], [0.1, 0.08]], 0.04), TEAM, s * 0.085)
    at('receiver_light', cbox(0.01, 0.018, 0.2, 0.003), GLOW, s * 0.108, 0.165, -0.04)
  })
  at('scope_mount', cbox(0.04, 0.06, 0.12), STEEL, 0, 0.255, -0.03)
  at('scope', cyl(0.045, 0.036, 0.26, 8), FRAME, 0, 0.31, -0.02, FWD)
  at('scope_lens', cyl(0.036, 0.036, 0.012, 8), VISOR, 0, 0.31, 0.113, FWD)
  const g = group(root, 'gun', 0, 0.17, 0)
  put(g, 'core', cyl(0.017, 0.017, 0.92, 6), GLOW, 0, 0, 0.66, FWD)
  for (const y of [1, -1]) put(g, 'rail', plate([[0.1, y * 0.022], [0.1, y * 0.07], [0.5, y * 0.06], [1.12, y * 0.045], [1.18, y * 0.02]], 0.045, 0.007), y > 0 ? ARMOR : FRAME)
  for (const z of [0.3, 0.55, 0.8]) put(g, 'clamp', cbox(0.075, 0.13 - z * 0.03, 0.035, 0.008), STEEL, 0, 0, z)
  put(g, 'muzzle', cbox(0.085, 0.12, 0.11, 0.014), FRAME, 0, 0, 1.13)
  put(g, 'muzzle_light', cbox(0.095, 0.02, 0.06, 0.004), GLOW, 0, 0, 1.13)
})

await part('shotgun', (root, at) => {
  at('joint', cyl(0.07, 0.07, 0.1, 8), STEEL, 0.03, 0, 0, axle)
  at('receiver', plate([[-0.17, -0.07], [-0.15, 0.08], [0.1, 0.1], [0.16, 0.07], [0.16, -0.08], [-0.08, -0.1]], 0.16), FRAME, 0.12)
  at('receiver_armor', plate([[-0.2, 0.03], [-0.15, 0.125], [0.08, 0.14], [0.19, 0.09], [0.14, 0.03]], 0.2), TEAM, 0.125)
  for (const z of [-0.09, -0.04, 0.01, 0.06]) at('shell', cyl(0.018, 0.018, 0.07, 6), AMBER, 0.212, -0.02, z)
  const g = group(root, 'gun', 0.12, 0, 0)
  both(s => {
    put(g, 'barrel', cyl(0.052, 0.052, 0.24, 8), STEEL, s * 0.056, 0, 0.27, FWD)
    put(g, 'mouth', cyl(0.07, 0.054, 0.07, 8), ARMOR, s * 0.056, 0, 0.4, FWD)
    put(g, 'bore', cyl(0.045, 0.045, 0.012, 8), GLOW, s * 0.056, 0, 0.434, FWD)
  })
  put(g, 'pump', cbox(0.2, 0.06, 0.15), FRAME, 0, -0.065, 0.27)
  put(g, 'pump_light', cbox(0.206, 0.014, 0.09, 0.004), GLOW, 0, -0.06, 0.27)
})
await part('lance', (root, at) => {
  at('joint', cyl(0.06, 0.06, 0.1, 8), STEEL, 0.03, 0, 0, axle)
  at('breech', plate([[-0.24, -0.04], [-0.2, 0.06], [0.1, 0.08], [0.18, 0.05], [0.18, -0.05], [-0.1, -0.08]], 0.12), FRAME, 0.11)
  at('breech_armor', plate([[-0.28, 0.02], [-0.2, 0.1], [0.06, 0.125], [0.22, 0.07], [0.14, 0.02]], 0.16), TEAM, 0.115)
  both(s => at('piston', cyl(0.018, 0.018, 0.3, 6), STEEL, 0.11 + s * 0.05, -0.075, 0.05, FWD))
  const g = group(root, 'gun', 0.11, 0, 0)
  put(g, 'shaft', cyl(0.028, 0.034, 0.5, 6), STEEL, 0, 0, 0.36, FWD)
  put(g, 'shaft_light', cyl(0.038, 0.038, 0.05, 6), GLOW, 0, 0, 0.4, FWD)
  for (const z of [0.22, 0.32, 0.5]) put(g, 'collar', cyl(0.056, 0.056, 0.035, 8), FRAME, 0, 0, z, FWD)
  put(g, 'head', cyl(0.05, 0.07, 0.08, 4), ARMOR, 0, 0, 0.58, FWD)
  put(g, 'point', cyl(0, 0.055, 0.24, 4), STEEL, 0, 0, 0.73, FWD)
  for (const a of [0, 1]) put(g, 'barb', cbox(a ? 0.17 : 0.016, a ? 0.016 : 0.17, 0.05, 0.005), GLOW, 0, 0, 0.6)
})
await part('leech', (root, at) => {
  at('mount', cyl(0.06, 0.08, 0.06, 8), STEEL, 0.03, 0.01, 0, OCT)
  at('beam', cbox(0.17, 0.045, 0.1), STEEL, -0.03, -0.025, 0)
  at('tank', cyl(0.075, 0.075, 0.2, 10), LIME, 0.04, 0.13, -0.13, FWD)
  for (const z of [-0.24, -0.13, -0.03]) at('band', cyl(0.092, 0.092, 0.03, 10), FRAME, 0.04, 0.13, z, FWD)
  at('hood', plate([[-0.22, 0.18], [-0.16, 0.25], [0.04, 0.25], [0.12, 0.17]], 0.14), TEAM, 0.04)
  const g = group(root, 'gun', 0.04, 0.13, 0)
  put(g, 'neck', cyl(0.05, 0.07, 0.14, 8), FRAME, 0, 0, 0.08, FWD)
  put(g, 'cup', cyl(0.095, 0.06, 0.05, 8), ARMOR, 0, 0, 0.17, FWD)
  put(g, 'orb', new T.IcosahedronGeometry(0.055, 1), LIME, 0, 0, 0.27)
  for (const a of [0, 1, 2]) { // 빛을 움켜쥔 세 갈래 집게
    const c = group(g, 'claw'); c.rotation.z = a * PI * 2 / 3
    put(c, 'finger', plate([[0.16, 0.07], [0.2, 0.125], [0.33, 0.115], [0.43, 0.035], [0.34, 0.075], [0.22, 0.08]], 0.036, 0.007), a ? ARMOR : TEAM)
  }
})
await part('burst', (root, at) => {
  at('ring', cyl(0.17, 0.2, 0.06, 10), STEEL, 0, 0.02, 0)
  at('cradle', plate([[-0.16, 0.04], [-0.12, 0.2], [0.04, 0.24], [0.12, 0.05]], 0.12), FRAME)
  both(s => {
    at('drum', cyl(0.1, 0.1, 0.09, 10), ARMOR, s * 0.2, 0.18, -0.06, axle)
    at('drum_light', cyl(0.05, 0.05, 0.1, 8), GLOW, s * 0.2, 0.18, -0.06, axle)
    at('shield', plate([[0.05, 0.04], [0.0, 0.3], [0.05, 0.32], [0.13, 0.06]], 0.11), TEAM, s * 0.12)
  })
  const g = group(root, 'gun', 0, 0.2, 0), t = group(g, 'tilt', 0, 0, 0, -0.35)
  put(t, 'block', cbox(0.17, 0.17, 0.24, 0.016), FRAME)
  both(s => { for (const y of [-0.045, 0.045]) {
    put(t, 'barrel', cyl(0.022, 0.028, 0.46, 6), STEEL, s * 0.046, y, 0.33, FWD)
    put(t, 'cooler', cyl(0.036, 0.036, 0.08, 6), ARMOR, s * 0.046, y, 0.24, FWD)
    put(t, 'flash', cyl(0.042, 0.026, 0.07, 6), AMBER, s * 0.046, y, 0.58, FWD)
  } })
  put(t, 'roof', plate([[-0.14, 0.08], [-0.1, 0.13], [0.08, 0.13], [0.14, 0.085]], 0.15), TEAM)
})

await part('flame', (root, at) => {
  at('joint', cyl(0.07, 0.07, 0.1, 8), STEEL, 0.03, 0, 0, axle)
  at('tank', cyl(0.075, 0.075, 0.26, 10), AMBER, 0.13, 0.02, -0.12, FWD)
  for (const z of [-0.25, -0.12, 0.0]) at('band', cyl(0.09, 0.09, 0.035, 10), FRAME, 0.13, 0.02, z, FWD)
  at('hood', plate([[-0.3, 0.07], [-0.24, 0.14], [0.04, 0.15], [0.14, 0.08]], 0.19), TEAM, 0.13)
  at('grip', cbox(0.12, 0.1, 0.16), FRAME, 0.12, -0.01, 0.1)
  const g = group(root, 'gun', 0.12, 0, 0)
  put(g, 'pipe', cyl(0.036, 0.042, 0.2, 8), STEEL, 0, 0, 0.26, FWD)
  put(g, 'nozzle', cyl(0.085, 0.04, 0.12, 8), ARMOR, 0, 0, 0.4, FWD)
  put(g, 'throat', cyl(0.06, 0.06, 0.012, 8), AMBER, 0, 0, 0.462, FWD)
  put(g, 'pilot', cyl(0.014, 0.014, 0.12, 6), STEEL, 0, -0.1, 0.38, FWD)
  put(g, 'pilot_light', cbox(0.024, 0.024, 0.03, 0.005), GLOW, 0, -0.1, 0.45)
  for (const z of [0.2, 0.26, 0.32]) put(g, 'ring', cyl(0.056, 0.056, 0.016, 8), FRAME, 0, 0, z, FWD)
})
await part('hammer', (root, at) => {
  at('joint', cyl(0.085, 0.085, 0.12, 8), STEEL, 0.03, 0, 0, axle)
  at('sleeve', plate([[-0.18, -0.08], [-0.16, 0.09], [0.08, 0.1], [0.14, 0.05], [0.14, -0.08], [-0.06, -0.1]], 0.16), FRAME, 0.13)
  at('shoulder_armor', plate([[-0.22, 0.03], [-0.17, 0.14], [0.06, 0.15], [0.16, 0.09], [0.1, 0.03]], 0.2), TEAM, 0.135)
  const g = group(root, 'gun', 0.13, 0, 0)
  both(s => put(g, 'piston', cyl(0.028, 0.028, 0.26, 6), STEEL, s * 0.045, 0, 0.18, FWD))
  put(g, 'block', plate([[0.2, -0.13], [0.2, 0.13], [0.42, 0.15], [0.46, 0.12], [0.46, -0.12], [0.42, -0.15]], 0.25, 0.02), ARMOR)
  put(g, 'cap', plate([[0.22, 0.1], [0.24, 0.16], [0.38, 0.175], [0.43, 0.13]], 0.21), TEAM)
  put(g, 'face', cbox(0.21, 0.21, 0.05, 0.014), STEEL, 0, 0, 0.48)
  put(g, 'seam', cbox(0.262, 0.03, 0.1, 0.006), GLOW, 0, 0, 0.31)
  for (const x of [-0.055, 0.055]) for (const y of [-0.055, 0.055]) put(g, 'stud', cyl(0.012, 0.032, 0.03, 4), FRAME, x, y, 0.515, FWD)
})
await part('jammer', (root, at) => {
  at('mount', cyl(0.055, 0.075, 0.07, 8), STEEL, 0.03, 0.015, 0, OCT)
  at('beam', cbox(0.16, 0.045, 0.09), STEEL, -0.03, -0.025, 0)
  at('box', plate([[-0.18, 0.06], [-0.16, 0.18], [0, 0.2], [0.06, 0.15], [0.05, 0.06]], 0.12), FRAME, 0.04)
  at('box_armor', plate([[-0.2, 0.12], [-0.15, 0.21], [0.0, 0.225], [0.08, 0.16]], 0.15), TEAM, 0.04)
  at('mast', cyl(0.008, 0.012, 0.26, 6), STEEL, 0.07, 0.31, -0.12)
  at('mast_light', cyl(0.02, 0.02, 0.03, 6), VIOLET, 0.07, 0.44, -0.12)
  const g = group(root, 'gun', 0.04, 0.14, 0)
  put(g, 'neck', cyl(0.035, 0.045, 0.12, 8), FRAME, 0, 0, 0.1, FWD)
  put(g, 'dish', cyl(0.15, 0.05, 0.07, 10), ARMOR, 0, 0, 0.18, FWD)
  put(g, 'dish_rim', new T.TorusGeometry(0.146, 0.014, 6, 16), STEEL, 0, 0, 0.215)
  put(g, 'dish_inner', cyl(0.11, 0.11, 0.012, 10), VIOLET, 0, 0, 0.212, FWD)
  put(g, 'horn', cyl(0.012, 0.03, 0.13, 6), STEEL, 0, 0, 0.27, FWD)
  put(g, 'horn_tip', new T.IcosahedronGeometry(0.03, 1), VIOLET, 0, 0, 0.345)
})
await part('frost', (root, at) => {
  at('ring', cyl(0.15, 0.19, 0.06, 10), STEEL, 0, 0.02, 0)
  at('cradle', plate([[-0.14, 0.04], [-0.1, 0.16], [0.06, 0.18], [0.12, 0.05]], 0.2), FRAME)
  const g = group(root, 'gun', 0, 0.24, 0), t = group(g, 'tilt', 0, 0, 0, -0.3)
  put(t, 'tank', new T.IcosahedronGeometry(0.15, 2), VISOR, 0, 0.02, -0.1)
  for (const a of [0, 1]) put(t, 'cage', new T.TorusGeometry(0.162, 0.018, 6, 18), FRAME, 0, 0.02, -0.1, [0, a * H, 0])
  put(t, 'cage', new T.TorusGeometry(0.162, 0.018, 6, 18), FRAME, 0, 0.02, -0.1, [H, 0, 0])
  put(t, 'barrel', cyl(0.075, 0.09, 0.4, 8), ARMOR, 0, 0, 0.24, FWD)
  for (const z of [0.16, 0.26, 0.36]) put(t, 'coil', cyl(0.1, 0.1, 0.028, 8), VISOR, 0, 0, z, FWD)
  put(t, 'mouth', cyl(0.115, 0.085, 0.08, 8), STEEL, 0, 0, 0.46, FWD)
  put(t, 'bore', cyl(0.08, 0.08, 0.012, 8), VISOR, 0, 0, 0.502, FWD)
  both(s => put(t, 'side_armor', plate([[-0.06, -0.08], [-0.02, 0.1], [0.3, 0.09], [0.38, 0], [0.28, -0.08]], 0.035), TEAM, s * 0.112))
})

await part('beam', (root, at) => {
  at('mount', cyl(0.06, 0.08, 0.06, 8), STEEL, 0.03, 0.01, 0, OCT)
  at('beam', cbox(0.17, 0.045, 0.1), STEEL, -0.03, -0.025, 0)
  at('body', plate([[-0.24, 0.07], [-0.2, 0.2], [0.02, 0.22], [0.1, 0.17], [0.1, 0.07]], 0.13), FRAME, 0.04)
  at('body_armor', plate([[-0.27, 0.13], [-0.19, 0.235], [0.0, 0.25], [0.13, 0.18]], 0.16), TEAM, 0.04)
  for (const z of [-0.17, -0.11, -0.05]) at('cell', cbox(0.168, 0.05, 0.03, 0.005), GLOW, 0.04, 0.12, z)
  const g = group(root, 'gun', 0.04, 0.14, 0)
  put(g, 'lens_tube', cyl(0.06, 0.07, 0.16, 8), ARMOR, 0, 0, 0.16, FWD)
  put(g, 'lens', new T.IcosahedronGeometry(0.055, 1), GLOW, 0, 0, 0.27)
  for (const a of [0, 1, 2, 3]) { // 렌즈 앞으로 뻗어 빛을 모으는 네 갈래
    const c = group(g, 'prong'); c.rotation.z = PI / 4 + a * H
    put(c, 'arm', plate([[0.14, 0.06], [0.2, 0.1], [0.46, 0.055], [0.52, 0.03], [0.44, 0.04], [0.22, 0.065]], 0.026, 0.006), a % 2 ? STEEL : ARMOR)
  }
  put(g, 'focus', cyl(0.02, 0.02, 0.05, 6), GLOW, 0, 0, 0.46, FWD)
})
await part('rockets', (root, at) => {
  at('mount', cyl(0.06, 0.09, 0.06, 8), STEEL, 0.04, 0.015, 0, OCT)
  at('beam', cbox(0.18, 0.045, 0.1), STEEL, -0.02, -0.025, 0)
  at('yoke', plate([[-0.07, 0], [-0.05, 0.16], [0.05, 0.16], [0.08, 0]], 0.05), FRAME, 0.05)
  const g = group(root, 'gun', 0.07, 0.17, 0), pod = group(g, 'pod', 0, 0, 0, -0.32)
  put(pod, 'drum', cyl(0.13, 0.13, 0.34, 9), FRAME, 0, 0, 0, FWD)
  for (const z of [-0.12, 0.1]) put(pod, 'hoop', cyl(0.146, 0.146, 0.045, 9), ARMOR, 0, 0, z, FWD)
  put(pod, 'shell', plate([[-0.2, 0.08], [-0.15, 0.17], [0.1, 0.175], [0.2, 0.11]], 0.15), TEAM)
  for (const a of [0, 1, 2]) {
    const x = Math.sin(a * PI * 2 / 3) * 0.066, y = Math.cos(a * PI * 2 / 3) * 0.066
    put(pod, 'tube', cyl(0.054, 0.054, 0.06, 8), STEEL, x, y, 0.18, FWD)
    put(pod, 'rocket', cyl(0.012, 0.042, 0.13, 8), AMBER, x, y, 0.25, FWD)
    put(pod, 'nozzle', cyl(0.045, 0.03, 0.05, 6), STEEL, x, y, -0.19, FWD)
  }
})
await part('siege', (root, at) => {
  at('ring', cyl(0.2, 0.23, 0.06, 12), STEEL, 0, 0.02, 0)
  at('bed', plate([[-0.24, 0.04], [-0.26, 0.12], [-0.08, 0.2], [0.14, 0.16], [0.18, 0.04]], 0.16), FRAME)
  both(s => {
    at('trunnion', plate([[-0.12, 0.05], [-0.09, 0.28], [0.05, 0.3], [0.12, 0.06]], 0.06), TEAM, s * 0.17)
    at('trunnion_light', cbox(0.012, 0.03, 0.09, 0.004), GLOW, s * 0.206, 0.17, -0.01)
  })
  const g = group(root, 'gun', 0, 0.23, 0), t = group(g, 'tilt', 0, 0, 0, -0.38)
  put(t, 'breech', plate([[-0.32, -0.1], [-0.34, 0.08], [-0.24, 0.14], [0.1, 0.13], [0.1, -0.12], [-0.2, -0.13]], 0.24, 0.02), ARMOR)
  put(t, 'breech_top', plate([[-0.28, 0.11], [-0.22, 0.17], [0.02, 0.17], [0.09, 0.12]], 0.18), TEAM)
  put(t, 'barrel', cyl(0.08, 0.1, 0.74, 10), STEEL, 0, 0, 0.45, FWD)
  for (const z of [0.18, 0.36, 0.54]) put(t, 'band', cyl(0.115, 0.115, 0.045, 10), FRAME, 0, 0, z, FWD)
  put(t, 'band_light', cyl(0.108, 0.108, 0.02, 10), GLOW, 0, 0, 0.45, FWD)
  both(s => put(t, 'recoil', cyl(0.025, 0.025, 0.4, 6), STEEL, s * 0.1, 0.09, 0.26, FWD))
  put(t, 'brake', plate([[0.76, -0.13], [0.74, 0], [0.76, 0.13], [0.92, 0.13], [0.96, 0], [0.92, -0.13]], 0.26, 0.018), ARMOR)
  for (const z of [0.8, 0.87]) put(t, 'brake_slot', cbox(0.268, 0.13, 0.026, 0.005), FRAME, 0, 0, z)
  put(t, 'bore', cyl(0.075, 0.075, 0.012, 10), AMBER, 0, 0, 0.965, FWD)
})
await part('aegis', (root, at) => {
  at('base', cyl(0.17, 0.21, 0.08, 8), STEEL, 0, 0.03, 0, OCT)
  at('column', cyl(0.06, 0.12, 0.24, 8), FRAME, 0, 0.18, 0, OCT)
  for (const a of [0, 1, 2, 3]) {
    const c = group(root, 'brace'); c.rotation.y = PI / 4 + a * H
    put(c, 'strut', plate([[0.08, 0.05], [0.2, 0.06], [0.2, 0.16], [0.12, 0.32], [0.09, 0.3]], 0.05), a % 2 ? ARMOR : TEAM)
    put(c, 'strut_light', cbox(0.056, 0.08, 0.014, 0.004), GLOW, 0, 0.11, 0.196)
  }
  const g = group(root, 'gun', 0, 0.42, 0)
  put(g, 'core', new T.OctahedronGeometry(0.1, 0), VISOR, 0, 0.03, 0)
  put(g, 'halo', new T.TorusGeometry(0.21, 0.022, 6, 20), STEEL, 0, 0.03, 0, [H, 0, 0])
  put(g, 'halo_light', new T.TorusGeometry(0.17, 0.012, 6, 20), VISOR, 0, 0.03, 0, [H, 0, 0])
  for (const a of [0, 1, 2, 3]) { const c = group(g, 'emitter'); c.rotation.y = a * H; put(c, 'node', cbox(0.075, 0.065, 0.05), TEAM, 0, 0.03, 0.215) }
})

// ── 보조장치
await part('saver', (root, at) => {
  at('case', plate([[0.01, 0.13], [-0.08, 0.13], [-0.13, 0.08], [-0.13, -0.09], [-0.08, -0.13], [0.01, -0.13]], 0.22), FRAME)
  at('cap', plate([[0, 0.15], [-0.09, 0.15], [-0.14, 0.1], [-0.1, 0.09], [0, 0.11]], 0.17), ARMOR)
  both(s => {
    at('cell', cyl(0.036, 0.036, 0.16, 8), LIME, s * 0.055, -0.01, -0.125)
    for (const y of [-0.08, 0.07]) at('cell_clamp', cbox(0.09, 0.026, 0.085, 0.006), STEEL, s * 0.055, y, -0.125)
  })
})
await part('plate', (root, at) => {
  at('bracket', cbox(0.06, 0.1, 0.16), STEEL, 0.005, 0, -0.02)
  at('armor', plate([[-0.25, -0.1], [-0.2, 0.15], [0, 0.2], [0.17, 0.15], [0.21, -0.08], [0, -0.18]], 0.05), ARMOR, 0.035)
  at('inset', plate([[-0.18, -0.06], [-0.15, 0.1], [0, 0.14], [0.11, 0.1], [0.14, -0.05], [0, -0.11]], 0.03, 0.008), TEAM, 0.06)
  at('light', plate([[-0.1, 0], [-0.08, 0.025], [0.06, 0.025], [0.08, 0]], 0.012, 0.004), GLOW, 0.076)
})
await part('amp', (root, at) => {
  at('mount', cbox(0.1, 0.12, 0.08), FRAME, 0, 0.03, -0.03)
  at('column', cyl(0.045, 0.045, 0.36, 8), STEEL, 0, 0.06, -0.11)
  for (const y of [-0.05, 0.05, 0.15]) {
    at('coil', cyl(0.1, 0.1, 0.03, 8), FRAME, 0, y, -0.11, OCT)
    at('coil_light', cyl(0.082, 0.082, 0.05, 8), AMBER, 0, y + 0.03, -0.11, OCT)
  }
  at('tip', cyl(0.02, 0.05, 0.07, 6), ARMOR, 0, 0.265, -0.11)
  at('foot', cyl(0.06, 0.03, 0.06, 6), ARMOR, 0, -0.13, -0.11)
})
await part('scope', (root, at) => {
  at('foot', cbox(0.07, 0.05, 0.08), FRAME, -0.14, 0.01, -0.16)
  at('arm', plate([[-0.19, 0], [-0.24, 0.2], [-0.19, 0.38], [-0.15, 0.36], [-0.19, 0.2], [-0.14, 0]], 0.03, 0.007), STEEL, -0.14)
  at('joint', cyl(0.03, 0.03, 0.06, 8), STEEL, -0.14, 0.36, -0.16, axle)
  at('head', plate([[-0.26, 0.37], [-0.22, 0.46], [-0.02, 0.47], [0.02, 0.42], [-0.02, 0.35], [-0.2, 0.34]], 0.12), FRAME, -0.14)
  at('hood', plate([[-0.2, 0.45], [-0.17, 0.49], [0.02, 0.495], [0.05, 0.46]], 0.14), ARMOR, -0.14)
  at('lens', cyl(0.042, 0.042, 0.03, 8), VISOR, -0.14, 0.408, 0.012, FWD)
  at('light', cbox(0.126, 0.014, 0.08, 0.004), GLOW, -0.14, 0.4, -0.13)
})
await part('repair', (root, at) => {
  at('frame', plate([[0.01, 0.12], [-0.05, 0.12], [-0.05, -0.12], [0.01, -0.12]], 0.2), FRAME)
  at('tank', cyl(0.07, 0.07, 0.2, 8), mat('tank', 0xb9c4cc, 1, 0.5), 0, 0, -0.115, OCT)
  for (const y of [1, -1]) {
    at('collar', cyl(0.08, 0.08, 0.03, 8), STEEL, 0, y * 0.085, -0.115, OCT)
    at('dome', y > 0 ? cyl(0.035, 0.07, 0.04, 8) : cyl(0.07, 0.035, 0.04, 8), TEAM, 0, y * 0.12, -0.115, OCT)
  }
  for (const y of [1, -1]) at('band', cyl(0.073, 0.073, 0.014, 8), LIME, 0, y * 0.058, -0.115, OCT)
  // 초록 십자는 수리 표시
  at('cross', cbox(0.085, 0.026, 0.016, 0.004), LIME, 0, 0, -0.185)
  at('cross', cbox(0.026, 0.085, 0.016, 0.004), LIME, 0, 0, -0.185)
})
await part('fin', (root, at) => {
  at('bracket', cbox(0.08, 0.07, 0.12), STEEL, 0.005, -0.07, -0.08)
  const g = group(root, 'blade', 0.05, -0.06, -0.08); g.rotation.z = -0.75
  put(g, 'blade_armor', plate([[0.14, -0.05], [0.12, 0.1], [-0.1, 0.36], [-0.22, 0.4], [-0.2, 0.1], [-0.14, -0.07]], 0.035), TEAM)
  put(g, 'blade_light', plate([[0.05, 0.12], [-0.13, 0.33], [-0.15, 0.3], [0.03, 0.09]], 0.05, 0.004), GLOW)
  put(g, 'root', cbox(0.055, 0.05, 0.2), FRAME, 0, -0.04, 0)
})
await part('dash', (root, at) => {
  at('mount', cbox(0.24, 0.1, 0.06), FRAME, 0, 0, -0.02)
  both(s => {
    at('engine', cyl(0.05, 0.062, 0.17, 8), STEEL, s * 0.085, -0.01, -0.12, FWD)
    at('cowl', plate([[-0.02, 0.05], [-0.06, 0.08], [-0.2, 0.065], [-0.23, 0.03], [-0.04, 0.02]], 0.1), TEAM, s * 0.085)
    at('nozzle', cyl(0.05, 0.072, 0.07, 8), FRAME, s * 0.085, -0.01, -0.225, [-H, 0, 0])
    at('flame', cyl(0.044, 0.056, 0.074, 8), AMBER, s * 0.085, -0.01, -0.227, [-H, 0, 0])
  })
})
await part('overheat', (root, at) => {
  at('case', plate([[0.01, 0.12], [-0.07, 0.12], [-0.1, 0.08], [-0.1, -0.1], [0.01, -0.12]], 0.24), FRAME)
  for (const x of [-0.075, 0, 0.075]) {
    at('core', cbox(0.03, 0.16, 0.04, 0.006), AMBER, x, -0.01, -0.105)
    at('rib', plate([[-0.09, 0.09], [-0.15, 0.07], [-0.15, -0.09], [-0.09, -0.11]], 0.014, 0.003), STEEL, x + 0.0375)
  }
  at('rib', plate([[-0.09, 0.09], [-0.15, 0.07], [-0.15, -0.09], [-0.09, -0.11]], 0.014, 0.003), STEEL, -0.1125)
  at('cap', plate([[0.01, 0.12], [-0.08, 0.145], [-0.15, 0.115], [-0.13, 0.085], [0, 0.095]], 0.22), TEAM)
  both(s => {
    at('stack', cyl(0.026, 0.03, 0.2, 8), STEEL, s * 0.085, 0.21, -0.05, [-0.25, 0, 0])
    at('stack_heat', cyl(0.02, 0.02, 0.21, 6), AMBER, s * 0.085, 0.212, -0.0505, [-0.25, 0, 0])
  })
})
await part('barrel', (root, at) => {
  at('foot', cbox(0.07, 0.05, 0.1), FRAME, 0.13, 0.01, -0.16)
  at('arm', plate([[-0.21, 0], [-0.22, 0.2], [-0.16, 0.24], [-0.1, 0.22], [-0.15, 0.17], [-0.12, 0]], 0.03, 0.007), STEEL, 0.13)
  at('breech', plate([[-0.24, 0.21], [-0.2, 0.29], [0.04, 0.29], [0.09, 0.25], [0.05, 0.2]], 0.075), FRAME, 0.13)
  at('hood', plate([[-0.22, 0.27], [-0.17, 0.315], [0.06, 0.31], [0.12, 0.27]], 0.095), TEAM, 0.13)
  at('tube', cyl(0.02, 0.026, 0.72, 8), STEEL, 0.13, 0.25, 0.42, FWD)
  for (const z of [0.2, 0.42, 0.62]) at('ring', cyl(0.034, 0.034, 0.03, 8), FRAME, 0.13, 0.25, z, FWD)
  at('ring_light', cyl(0.029, 0.029, 0.05, 8), GLOW, 0.13, 0.25, 0.52, FWD)
  at('muzzle', cbox(0.07, 0.07, 0.1, 0.012), ARMOR, 0.13, 0.25, 0.8)
  at('muzzle_light', cyl(0.018, 0.018, 0.104, 6), GLOW, 0.13, 0.25, 0.8, FWD)
})
await part('kit', (root, at) => {
  at('pack', plate([[0.01, 0.12], [-0.13, 0.12], [-0.16, 0.08], [-0.16, -0.09], [-0.13, -0.12], [0.01, -0.12]], 0.27), FRAME)
  at('lid', plate([[0, 0.145], [-0.12, 0.15], [-0.18, 0.1], [-0.17, 0.05], [0, 0.07]], 0.29), TEAM)
  at('strap', cbox(0.28, 0.03, 0.02, 0.005), STEEL, 0, -0.06, -0.165)
  // 네 칸의 불빛은 네 가지 능력치를 뜻한다
  ;[LIME, GLOW, AMBER, VISOR].forEach((m, i) => at('lamp', cbox(0.036, 0.036, 0.016, 0.004), m, (i - 1.5) * 0.06, 0.005, -0.167))
  both(s => { at('pod', cyl(0.035, 0.035, 0.17, 8), PANEL, s * 0.165, -0.02, -0.075); at('pod_cap', cyl(0.024, 0.038, 0.03, 8), STEEL, s * 0.165, 0.08, -0.075) })
  at('handle', cbox(0.12, 0.022, 0.03, 0.006), STEEL, 0, 0.175, -0.08)
  both(s => at('handle_leg', cbox(0.022, 0.04, 0.03, 0.005), STEEL, s * 0.055, 0.155, -0.08))
})
// ── 사람형 새 부품
/** 사람형 머리. 얼굴 대신 어두운 가리개와 빛나는 눈을 둔다. y는 목 높이 */
const helmet = (at, y, z = 0.01) => {
  at('neck', cyl(0.035, 0.045, 0.08, 8), STEEL, 0, y, z - 0.01)
  at('skull', plate([[z - 0.085, y + 0.05], [z - 0.095, y + 0.13], [z - 0.05, y + 0.185], [z + 0.045, y + 0.18], [z + 0.09, y + 0.125], [z + 0.06, y + 0.1], [z + 0.05, y + 0.045]], 0.125, 0.018), TEAM)
  at('face', plate([[z + 0.02, y + 0.115], [z + 0.078, y + 0.11], [z + 0.072, y + 0.06], [z + 0.045, y + 0.02], [z, y + 0.03]], 0.09, 0.012), FRAME)
  at('chin', plate([[z + 0.02, y + 0.058], [z + 0.085, y + 0.062], [z + 0.07, y + 0.012], [z + 0.02, y + 0.018]], 0.056, 0.008), ARMOR)
  both(s => at('ear', cyl(0.026, 0.03, 0.026, 6), ARMOR, s * 0.07, y + 0.1, z - 0.012, axle))
}
await part('marksman', (root, at) => {
  // 허리와 골반
  at('hips', plate([[-0.08, -0.02], [-0.09, 0.07], [0.08, 0.07], [0.09, -0.02], [0.03, -0.06], [-0.03, -0.06]], 0.18), FRAME)
  at('waist', cyl(0.07, 0.08, 0.13, 8), STEEL, 0, 0.13, 0, OCT)
  for (const y of [0.1, 0.135, 0.17]) at('waist_ring', cyl(0.082, 0.082, 0.014, 8), FRAME, 0, y, 0, OCT)
  at('belt', plate([[0.06, 0.02], [0.115, 0.03], [0.105, 0.075], [0.06, 0.075]], 0.07), TEAM)
  // 가슴: 위가 넓고 허리로 좁아진다
  at('chest', front([[-0.085, 0.18], [0.085, 0.18], [0.165, 0.31], [0.15, 0.42], [0.06, 0.455], [-0.06, 0.455], [-0.15, 0.42], [-0.165, 0.31]], 0.19), FRAME)
  at('sternum', plate([[0.08, 0.2], [0.125, 0.23], [0.15, 0.34], [0.115, 0.42], [0.08, 0.42]], 0.07), ARMOR)
  at('core_light', cyl(0.02, 0.02, 0.016, 6), GLOW, 0, 0.335, 0.148, FWD)
  at('pack', plate([[-0.09, 0.42], [-0.16, 0.39], [-0.16, 0.24], [-0.09, 0.2]], 0.18), ARMOR)
  helmet(at, 0.45)
  // 외눈: 가리개 가운데의 눈 하나와 오른쪽 관측 렌즈
  at('eye', cyl(0.017, 0.017, 0.014, 8), GLOW, 0.012, 0.545, 0.09, FWD)
  at('scope', cyl(0.02, 0.024, 0.09, 8), STEEL, 0.082, 0.585, 0.04, FWD)
  at('scope_lens', cyl(0.016, 0.016, 0.012, 8), VISOR, 0.082, 0.585, 0.088, FWD)
  both(s => {
    at('pec', front(mirror([[0.03, 0.27], [0.1, 0.25], [0.165, 0.32], [0.15, 0.405], [0.04, 0.415]], s), 0.05), TEAM, 0, 0, 0.1, [0, s * 0.2, 0])
    at('shoulder_joint', cyl(0.045, 0.045, 0.1, 8), STEEL, s * 0.19, 0.375, 0, axle)
    at('pauldron', plate([[-0.1, 0.28], [-0.12, 0.42], [-0.05, 0.475], [0.06, 0.475], [0.12, 0.41], [0.1, 0.28]], 0.075), TEAM, s * 0.235, 0, 0, [0, 0, s * 0.16])
    at('pauldron_light', cbox(0.01, 0.014, 0.1, 0.003), GLOW, s * 0.28, 0.32, 0, [0, 0, s * 0.16])
    at('skirt_front', plate([[0.075, 0.055], [0.105, 0.045], [0.135, -0.09], [0.11, -0.1]], 0.075, 0.008), TEAM, s * 0.062)
    at('skirt_side', plate([[-0.075, 0.05], [0.06, 0.05], [0.075, -0.1], [-0.09, -0.12]], 0.024, 0.007), ARMOR, s * 0.125, 0, 0, [0, 0, s * 0.2])
    // 등 뒤로 길게 늘어진 망토형 장갑
    at('mantle', front(mirror([[0.02, 0.4], [0.15, 0.42], [0.2, 0.12], [0.15, -0.16], [0.07, -0.08]], s), 0.026, 0.008), ARMOR, s * 0.012, 0, -0.185, [0.12, -s * 0.22, 0])
    at('mantle_light', cbox(0.012, 0.2, 0.01, 0.003), GLOW, s * 0.13, 0.13, -0.182, [0.12, -s * 0.22, 0])
  })
})
await part('harpoon', (root, at) => {
  // 원점은 몸통 옆면. 어깨에서 팔꿈치로 내려왔다가 아래팔이 앞으로 뻗는 사람 팔
  at('deltoid', cyl(0.045, 0.045, 0.09, 8), STEEL, 0.045, 0.12, -0.005, axle)
  at('upper_arm', plate([[-0.045, 0.14], [0.045, 0.14], [0.01, -0.03], [-0.075, -0.03]], 0.075), FRAME, 0.055)
  at('upper_armor', plate([[-0.06, 0.1], [0.05, 0.1], [0.03, 0], [-0.08, 0]], 0.03), TEAM, 0.1)
  at('elbow', cyl(0.044, 0.044, 0.1, 8), STEEL, 0.055, -0.045, -0.035, axle)
  at('elbow_guard', plate([[-0.06, -0.01], [-0.115, -0.05], [-0.06, -0.1], [-0.04, -0.05]], 0.07), ARMOR, 0.055)
  const g = group(root, 'gun', 0.055, -0.045, -0.035), p = (name, geo, m, x, y, z, r) => put(g, name, geo, m, x, y, z, r)
  p('forearm', plate([[0, -0.04], [0, 0.04], [0.1, 0.055], [0.23, 0.04], [0.23, -0.035], [0.1, -0.05]], 0.075), FRAME)
  p('forearm_armor', plate([[0.02, 0.03], [0.06, 0.078], [0.2, 0.07], [0.25, 0.035]], 0.095), TEAM)
  p('cuff', cyl(0.045, 0.05, 0.035, 8), ARMOR, 0, 0, 0.245, FWD)
  // 쥔 주먹
  p('palm', cbox(0.062, 0.066, 0.06, 0.012), FRAME, 0, -0.004, 0.29)
  for (const y of [0.018, -0.004, -0.026]) p('finger', cbox(0.066, 0.017, 0.032, 0.006), STEEL, 0, y, 0.322)
  p('thumb', cbox(0.018, 0.022, 0.05, 0.006), STEEL, -0.04, 0.012, 0.3)
  // 손목 위의 작살 발사대와 줄 감개
  p('rail', cbox(0.034, 0.03, 0.24, 0.007), FRAME, 0, 0.088, 0.2)
  p('spool', cyl(0.038, 0.038, 0.05, 10), STEEL, 0, 0.098, 0.075, axle)
  p('spool_light', cyl(0.022, 0.022, 0.056, 8), GLOW, 0, 0.098, 0.075, axle)
  p('shaft', cyl(0.014, 0.014, 0.22, 6), STEEL, 0, 0.112, 0.28, FWD)
  p('head', cyl(0, 0.038, 0.13, 4), ARMOR, 0, 0.112, 0.45, FWD)
  p('head_light', cyl(0.022, 0.022, 0.016, 6), GLOW, 0, 0.112, 0.38, FWD)
  both(s => p('barb', top(mirror([[0.02, 0.42], [0.068, 0.345], [0.02, 0.375]], s), 0.016, 0.003), STEEL, 0, 0.104, 0))
})

const unknown = wanted.filter(w => w !== 'all' && !made.includes(w))
if (unknown.length) { console.error('모르는 부품:', unknown.join(', ')); process.exit(1) }
