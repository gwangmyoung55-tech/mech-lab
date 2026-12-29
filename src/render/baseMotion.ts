import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const clamp = THREE.MathUtils.clamp
/** 변신의 k(0 요새 → 1 비행) 가운데 a부터 b까지를 부드럽게 0→1로 */
const glide = (k: number, a: number, b: number): number => THREE.MathUtils.smoothstep(k, a, b)
/** 빠르게 밀려 나가 살짝 지나쳤다가 제자리에 물린다 */
const snap = (k: number, a: number, b: number): number => { const t = clamp((k - a) / (b - a), 0, 1) - 1; return 1 + 2.1 * t ** 3 + 1.1 * t * t }
export const FLY_HEIGHT = 2.1
/** 땅에서 떨어지고 닿는 순간의 k */
export const TOUCH = 0.3

/** 변신하다 조각이 맞물리거나 땅을 치는 순간. at은 몸체 안의 자리(앞 +z) */
export type Cue = { kind: 'lock' | 'blast' | 'slam'; at: [number, number, number][] }
const sides = (x: number, y: number, z: number): [number, number, number][] => [[x, y, z], [-x, y, z]]
const LOCKS: [number, Cue][] = [
  [0.14, { kind: 'lock', at: sides(0.75, 0.3, 1.7) }],
  [0.24, { kind: 'blast', at: [...sides(1.28, 0, 0.55), ...sides(1.28, 0, -1.25)] }],
  [0.5, { kind: 'lock', at: [...sides(1.1, 1.1, 0.45), ...sides(1.1, 1.1, -1.2)] }],
  [0.64, { kind: 'lock', at: sides(1.6, 1.1, -0.4) }],
  [0.76, { kind: 'lock', at: sides(2.6, 1.4, 0) }],
  [0.86, { kind: 'lock', at: sides(2.6, 1.4, -0.6) }],
  [0.96, { kind: 'lock', at: sides(2.6, 1.4, -1.2) }],
]
/** k가 from에서 to로 가는 동안 지나친 순간들 */
export function cuesBetween(from: number, to: number): Cue[] {
  const lo = Math.min(from, to), hi = Math.max(from, to), out = LOCKS.filter(([k]) => k > lo && k <= hi && !(to < from && k < TOUCH)).map(([, c]) => c)
  if (from > TOUCH && to <= TOUCH) out.push({ kind: 'slam', at: [[0, 0, 0]] })
  return out
}

/** 분사 불꽃. 밑면이 원점이고 아래(-y)로 뻗는다. */
function flame(r: number, color: number): THREE.Group {
  const g = new THREE.Group()
  for (const [w, h, c] of [[1, 1, color], [0.55, 0.62, 0xffffff]] as const) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r * w, h, 8, 1, true).rotateX(Math.PI).translate(0, -h / 2, 0), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }))
    g.add(m)
  }
  g.name = 'fire'; g.visible = false
  return g
}

type V3 = [number, number, number]
/** 날개 끝으로 나가는 깃: 펴지는 때, 앞뒤 자리, 뒤로 젖힌 각, 길이 */
const BLADES = [[0.66, 0.42, 0.28, 1.75], [0.76, -0.14, 0.5, 1.62], [0.86, -0.66, 0.74, 1.5]] as const
/** 벽이 안으로 기운 각. 깃도 그만큼 눕혀야 날개와 한 장으로 이어진다 */
const LEAN = 0.57
export type Pose = {
  /** 앞으로 나는 세기 0–1 */ push?: number
  /** 내리는 중이면 무겁게 떨어진다 */ landing?: boolean
  /** 막 땅을 친 충격 0–1 */ jolt?: number
}

/** 서 있을 때도 움직이는 조각과, 몸체 속에 묻혀 보이지 않는 조각 */
const ALIVE = /^(core|radar)$/, BURIED = /^(keel|jet[AB][AB]|blade[AB][123])$/

/** 기지 모델을 변신시킨다. 조각이 없는 기본 모양이면 위아래로만 움직인다. */
export class BaseMotion {
  private rest = new Map<string, { o: THREE.Object3D; at: THREE.Vector3 }>()
  private under: THREE.Group[] = []
  private rear: THREE.Group[] = []
  /** 서 있는 요새를 재질마다 한 덩어리로 합친 것과, 그동안 감춰 두는 조각들. 조각마다 따로 그리면 큰 맵이 느려진다. */
  private whole: THREE.Mesh[] = []
  private parts: THREE.Mesh[] = []
  private parked = false
  /** 떠오르고 기우는 몸 전체. root의 자리와 방향은 전투 화면의 것이라 건드리지 않는다 */
  readonly body: THREE.Object3D
  constructor(readonly root: THREE.Object3D, color: number) {
    this.body = root.children.length === 1 ? root.children[0] : root
    this.body.rotation.order = 'YXZ'
    root.traverse(o => { if (o.name && o.name !== 'model') this.rest.set(o.name, { o, at: o.position.clone() }) })
    for (const n of ['jetAA', 'jetAB', 'jetBA', 'jetBB']) {
      const f = flame(0.27, color); f.position.y = -0.18; const j = this.rest.get(n)
      if (j) { j.o.add(f); this.under.push(f) }
    }
    const stern = this.rest.get('stern')?.o
    if (stern) for (const [x, y, z, r] of [[0.3, 0.72, -1.95, 0.2], [-0.3, 0.72, -1.95, 0.2], [0.72, 1.4, -1.68, 0.2], [-0.72, 1.4, -1.68, 0.2]]) {
      const f = flame(r, color); f.position.set(x, y, z); f.rotation.x = Math.PI / 2; stern.add(f); this.rear.push(f)
    }
    if (stern) this.fuse()
  }
  private fuse(): void {
    type Slot = { geos: THREE.BufferGeometry[]; shade: THREE.Mesh }
    this.pose(0, 0)
    this.root.updateMatrixWorld(true)
    const back = this.body.matrixWorld.clone().invert(), by = new Map<THREE.Material, Slot>()
    const visit = (o: THREE.Object3D, buried: boolean) => {
      if (ALIVE.test(o.name) || o.name === 'fire') return
      buried ||= BURIED.test(o.name)
      if (o instanceof THREE.Mesh) {
        this.parts.push(o)
        // 이름 붙은 조각에 들지 않은 것은 몸체가 벌어질 때만 보이는 속뼈대다
        let named = false
        for (let p = o.parent; p && p !== this.body; p = p.parent) named ||= this.rest.has(p.name)
        if (!buried && named) {
          const mat = o.material as THREE.Material, slot: Slot = by.get(mat) ?? { geos: [], shade: o }
          slot.geos.push(o.geometry.clone().applyMatrix4(back.clone().multiply(o.matrixWorld))); by.set(mat, slot)
        }
      }
      for (const c of o.children) visit(c, buried)
    }
    visit(this.body, false)
    for (const [material, { geos, shade }] of by) {
      const m = new THREE.Mesh(mergeGeometries(geos), material)
      m.castShadow = shade.castShadow; m.receiveShadow = shade.receiveShadow
      for (const g of geos) g.dispose()
      this.whole.push(m); this.body.add(m)
    }
  }
  private put(name: string, move: V3, turn: V3 = [0, 0, 0], grow: V3 = [1, 1, 1], order: THREE.EulerOrder = 'XYZ'): void {
    const r = this.rest.get(name)
    if (!r) return
    r.o.position.set(r.at.x + move[0], r.at.y + move[1], r.at.z + move[2]); r.o.rotation.set(...turn, order); r.o.scale.set(...grow)
  }
  /** k: 0 요새, 1 비행 */
  pose(k: number, time: number, { push = 0, landing = false, jolt = 0 }: Pose = {}): void {
    const parked = k === 0 && this.whole.length > 0
    if (parked !== this.parked) { this.parked = parked; for (const m of this.whole) m.visible = parked; for (const m of this.parts) m.visible = !parked }
    const nose = snap(k, 0, 0.14), engine = snap(k, 0.12, 0.24), split = snap(k, 0.34, 0.5), wing = snap(k, 0.46, 0.64), lean = glide(k, 0.4, 0.75)
    const up = clamp((k - TOUCH) / 0.42, 0, 1), lift = landing ? 1 - (1 - up) ** 2 : up * up * (3 - 2 * up)
    // 몸체가 앞뒤로 벌어져 길어지고, 활주로가 들리며 양쪽 받침이 모여 뾰족한 뱃머리가 된다
    this.put('bow', [0, 0, 0.62 * split]); this.put('stern', [0, 0, -0.98 * split])
    this.put('heart', [0, -0.36 * lean, 0]); this.put('keel', [0, -0.62 * lean, 0], [0, 0, 0], [1, 1, 1 + 0.35 * lean])
    this.put('ramp', [0, 0.02 * nose, 0.3 * nose], [-0.3 * nose, 0, 0])
    const tuck = glide(k, 0.44, 0.52) // 벽이 넘어가기 시작할 때 깃을 벽 속에 나란히 눕힌다
    for (const [s, m] of [[1, 'A'], [-1, 'B']] as const) {
      this.put('jaw' + m, [-s * 0.16 * nose, 0.1 * nose, 0.78 * nose], [0.04 * nose, -s * 0.56 * nose, 0], [1, 1, 1 + 0.45 * nose])
      this.put('wing' + m, [s * 0.34 * wing, 0.1 * wing, 0], [0, s * 0.1 * wing, -s * 1.94 * wing], [1, 1 + 0.2 * wing, 1 + 0.12 * wing])
      BLADES.forEach(([from, z, sweep, long], i) => {
        const t = snap(k, from, from + 0.1), out = 0.72 * t
        this.put(`blade${m}${i + 1}`, [s * (0.15 * tuck - 0.54 * out), 0.84 * out, z * t], [-sweep * t, 0, s * LEAN * tuck], [1, 1 + (long - 1) * t, 1 + 0.6 * t], 'ZYX')
      })
      this.put('turret' + m, [0, -0.08 * lean, 0])
      for (const e of ['A', 'B']) this.put('jet' + m + e, [0, -0.2 * engine, 0], [0.25 * push * k, 0, 0])
    }
    this.put('tower', [0, -0.24 * lean, 0.1 * lean], [-1.2 * lean, 0, 0])
    this.put('radar', [0, -0.1 * lean, 0], [0, Math.sin(time * 0.8) * 1.1 * clamp(1 - k / 0.4, 0, 1), 0])
    this.put('core', [0, Math.sin(time * 1.7) * 0.03, 0], [0, time * (0.4 + 1.6 * k), 0])
    this.body.position.y = FLY_HEIGHT * lift + Math.sin(time * 1.3) * 0.07 * lift
    // 뜨거나 내릴 때 코를 살짝 들고, 나아갈 때는 숙인다. 떨림은 분사구가 켜졌는데 아직 땅일 때 가장 세다
    const strain = clamp(engine, 0, 1) * (1 - up) * (k > 0.1 ? 1 : 0)
    this.body.rotation.x = -Math.sin(Math.PI * lift) * 0.07 + 0.045 * push * lift + Math.sin(time * 71) * 0.004 * strain
    this.body.scale.y = 1 - 0.07 * jolt
    const beat = 1 + Math.sin(time * 37) * 0.1 + Math.sin(time * 61) * 0.08, power = landing ? 1.5 - 0.5 * up : 1
    for (const f of this.under) { f.visible = engine > 0.02; f.scale.set(1, (0.3 + 1.0 * lift) * engine * beat * power, 1) }
    for (const f of this.rear) { f.visible = lean > 0.02; f.scale.set(1, (0.5 + 1.4 * push) * lean * beat, 1) }
  }
}
