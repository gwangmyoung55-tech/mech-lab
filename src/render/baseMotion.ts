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
/** 궤도 넷의 자리(좌우, 앞뒤), 하나를 두른 발판 수, 발판이 도는 길 */
const PODS = [[1.82, 0.78], [-1.82, 0.78], [1.82, -1.12], [-1.82, -1.12]] as const, CLEATS = 18, BELT = { r: 0.31, half: 0.5, y: 0.36 }
/** 도약의 자세. phase가 시작되고 took초, 가는 길의 from(0–1)만큼 왔다 */
export function hopPose(phase: 'rise' | 'fly' | 'land', took: number, rise: number, land: number, from: number): { y: number; out: number } {
  const t = clamp(took / (phase === 'rise' ? rise : land), 0, 1)
  if (phase === 'rise') return t < 0.72 ? { y: -0.3 * glide(t, 0, 0.6), out: 0 } : { y: -0.3 + 2.8 * ((t - 0.72) / 0.28) ** 1.5, out: clamp((t - 0.72) / 0.2, 0, 1) }
  if (phase === 'fly') return { y: 2.5 + 2.2 * Math.sin(Math.PI * clamp(from, 0, 1)), out: 1 - 0.55 * Math.sin(Math.PI * clamp(from, 0, 1)) }
  return { y: 2.5 * (1 - t * t), out: 1 - glide(t, 0.8, 1) }
}
/** 날개 끝으로 나가는 깃: 펴지는 때, 앞뒤 자리, 뒤로 젖힌 각, 길이 */
const BLADES = [[0.66, 0.42, 0.28, 1.75], [0.76, -0.14, 0.5, 1.62], [0.86, -0.66, 0.74, 1.5]] as const
/** 벽이 안으로 기운 각. 깃도 그만큼 눕혀야 날개와 한 장으로 이어진다 */
const LEAN = 0.57
export type Pose = {
  /** 앞으로 나는 세기 0–1 */ push?: number
  /** 내리는 중이면 무겁게 떨어진다 */ landing?: boolean
  /** 막 땅을 친 충격 0–1 */ jolt?: number
  /** 지난 그림에서 흐른 시간(초) */ dt?: number
  /** 도약: 몸이 뜬 높이(웅크리면 음수)와 다리가 뻗은 정도 0–1 */ hop?: { y: number; out: number }
  /** 무한궤도가 지금까지 굴러간 거리(칸)와 지금 구르는 세기 0–1 */ trip?: number; roll?: number
  /** 문과 포탑의 시계. 움직임 줄이기에서는 time이 0에 멈춰도 이것은 흐른다 */ clock?: number
}

/** 늘 움직이는 조각, 문을 열거나 적을 겨눌 때만 움직이는 조각, 몸체 속에 묻혀 보이지 않는 조각 */
const ALIVE = /^(core|radar|med[AB])$/, BUSY = /^(turret|door)[AB]$/, BURIED = /^(keel|jet[AB][AB]|blade[AB][123])$/

/** 체력이 3분의 2, 3분의 1 밑으로 내려갈 때 떨어지는 장갑판 */
const SKINS = [['skinB', 'skinD'], ['skinA', 'skinC']]
/** 남은 체력(0–1)에 맞는 부서진 정도: 0 멀쩡함, 1 장갑 일부가 떨어짐, 2 크게 부서져 동력로가 붉게 깜박임 */
export const wreckLevel = (hp: number): number => (hp > 2 / 3 ? 0 : hp > 1 / 3 ? 1 : 2)
const ALARM = [0xff3a1c, 0x4a0d08].map(c => new THREE.MeshStandardMaterial({ color: c, emissive: c, roughness: 1 }))
/** 포마다 불을 뿜는 자리. 없으면 쌍포의 두 총구 */
const MUZZLES: Record<string, V3[]> = {
  howitzer: [[0, 0.9, 0.66]], flakpod: [[0.27, 0.62, 0.36], [-0.27, 0.62, 0.36]], longgun: [[0, 0.24, 1.85]], torch: [[0.14, 0.22, 0.85], [-0.14, 0.22, 0.85]], tesla: [[0, 1.12, 0]],
}
/** 문이 열리고, 열려 있고, 닫히는 시간(초) */
const DOOR = [0.25, 1.1, 0.5], LANES = 5
/** 포탑이 도는 속도(라디안/초) */
const TURN = 5
const near = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a))

/** 기지 모델을 변신시킨다. 조각이 없는 기본 모양이면 위아래로만 움직인다. */
export class BaseMotion {
  private rest = new Map<string, { o: THREE.Object3D; at: THREE.Vector3 }>()
  private under: THREE.Group[] = []
  private rear: THREE.Group[] = []
  /** 서 있는 요새를 재질마다 한 덩어리로 합친 것과, 그동안 감춰 두는 조각들. 조각마다 따로 그리면 큰 맵이 느려진다. */
  private whole: { calm: THREE.Mesh[]; busy: THREE.Mesh[] } = { calm: [], busy: [] }
  private parts: { mesh: THREE.Mesh; busy: boolean }[] = []
  private shown = ''
  private level = 0
  /** 동력로의 빛나는 부분과 원래 재질 */
  private glow: [THREE.Mesh, THREE.Material][] = []
  private guns = ['turretA', 'turretB'].map(name => ({ name, yaw: 0, want: null as THREE.Vector3 | null, firedAt: -Infinity }))
  private opened = -Infinity
  private lamps: THREE.Mesh[] = []
  private lane = new THREE.Group()
  /** 무한궤도의 도는 발판들 */
  private cleats: THREE.InstancedMesh | null = null
  private trip = NaN
  /** 다리를 뻗고 있어 조각마다 따로 그려야 하는지 */
  private stretched = false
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
    if (stern && root.userData.engine === 'tracks') {
      this.cleats = new THREE.InstancedMesh(new THREE.BoxGeometry(0.52, 0.07, 0.17), new THREE.MeshStandardMaterial({ color: 0x343a42, roughness: 0.8 }), PODS.length * CLEATS)
      this.cleats.name = 'fire'; this.cleats.castShadow = true; this.body.add(this.cleats); this.tread(0)
    }
    if (stern) { this.whole.calm = this.fuse(false); this.pose(0, 0) }
    this.rest.get('core')?.o.traverse(o => { if (o instanceof THREE.Mesh && (o.material as THREE.MeshStandardMaterial).emissive?.getHex()) this.glow.push([o, o.material as THREE.Material]) })
    // 활주로를 따라 차례로 켜지는 유도등. 활주로 끝에서 땅으로 이어진다
    this.lane.name = 'fire'; this.lane.visible = false; this.body.add(this.lane) // 불꽃처럼 요새 덩어리에 섞지 않는다
    if (stern) for (let i = 0; i < LANES; i++) for (const s of [1, -1]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, 0.34), new THREE.MeshBasicMaterial({ color: 0xffb03a, transparent: true, depthWrite: false }))
      m.position.set(s * 0.8, 0.06, 2.3 + i * 0.62); m.visible = false; m.userData.i = i; this.lane.add(m); this.lamps.push(m)
    }
  }
  /** 발판을 궤도 둘레를 따라 놓는다. */
  private tread(trip: number): void {
    if (!this.cleats || trip === this.trip) return
    this.trip = trip
    const m = new THREE.Matrix4(), turn = new THREE.Matrix4(), round = Math.PI * BELT.r, long = 2 * BELT.half, all = 2 * (long + round)
    PODS.forEach(([x, z], p) => { for (let i = 0; i < CLEATS; i++) {
      // 아랫면은 뒤로, 윗면은 앞으로 간다
      let d = (((i / CLEATS) * all + trip) % all + all) % all, y = 0, w = 0, a = 0
      if (d < long) { y = BELT.r; w = d - BELT.half } else if ((d -= long) < round) { a = d / BELT.r; y = Math.cos(a) * BELT.r; w = BELT.half + Math.sin(a) * BELT.r } else if ((d -= round) < long) { a = Math.PI; y = -BELT.r; w = BELT.half - d } else { a = Math.PI + (d - long) / BELT.r; y = Math.cos(a) * BELT.r; w = -BELT.half + Math.sin(a) * BELT.r }
      this.cleats!.setMatrixAt(p * CLEATS + i, m.makeTranslation(x, BELT.y + y, z + w).multiply(turn.makeRotationX(a)))
    } })
    this.cleats.instanceMatrix.needsUpdate = true
  }
  /** 수리 드론 i를 at으로 보낸다. at이 없으면 받침으로 돌아온다. 떠 있으면 드론의 자리를 돌려준다. */
  drone(i: number, at: THREE.Vector3 | null, dt: number, time: number): THREE.Vector3 | null {
    const r = this.rest.get(i ? 'medB' : 'medA')
    if (!r) return null
    this.body.updateWorldMatrix(true, false)
    const goal = at ? this.body.worldToLocal(at.clone()) : r.at.clone(), left = goal.distanceTo(r.o.position), out = r.o.position.distanceTo(r.at)
    if (!at && left > 1) goal.y += 1.2 // 받침 위까지 와서 내려앉는다
    if (at || left > 0.01) {
      const go = goal.sub(r.o.position), d = go.length()
      r.o.position.addScaledVector(go, d < 1e-6 ? 0 : Math.min(1, (dt * Math.min(7, 1.2 + d * 3)) / d))
      if (d > 0.3) r.o.rotation.y = Math.atan2(go.x, go.z)
      r.o.rotation.x = Math.min(0.35, d * 0.1); r.o.rotation.z = Math.sin(time * 2 + i) * 0.06
    } else { r.o.position.copy(r.at); r.o.rotation.set(0, 0, 0) }
    return out > 0.4 ? r.o.getWorldPosition(new THREE.Vector3()) : null
  }
  /** 부서진 정도를 바꾼다. 새로 떨어진 장갑판을 지금 자리 그대로 복제해 돌려준다. */
  wreck(level: number): THREE.Object3D[] {
    if (level === this.level || !this.whole.calm.length) return []
    this.root.updateMatrixWorld(true)
    const off: THREE.Object3D[] = []
    SKINS.forEach((names, i) => { for (const name of names) {
      const o = this.rest.get(name)?.o
      if (!o || o.visible === level <= i) continue
      o.visible = level <= i
      if (!o.visible) { const c = o.clone(); c.traverse(m => { m.visible = true }); o.matrixWorld.decompose(c.position, c.quaternion, c.scale); off.push(c) }
    } })
    this.level = level
    if (level < 2) for (const [m, was] of this.glow) m.material = was
    for (const m of [...this.whole.calm, ...this.whole.busy]) { m.geometry.dispose(); m.removeFromParent() }
    this.whole = { calm: this.fuse(false), busy: [] }; this.shown = '' // 다음 pose에서 보이는 조각을 다시 고르게 한다
    return off
  }
  /** 두 포탑이 볼 자리. 없으면 앞을 보고 쉰다. */
  aim(at: THREE.Vector3 | null): void { for (const g of this.guns) g.want = at }
  /** 번갈아 한 문씩 쏘고, 쏜 총구의 자리를 돌려준다. */
  fire(at: THREE.Vector3, time: number): THREE.Vector3[] {
    const g = this.guns[0].firedAt <= this.guns[1].firedAt ? this.guns[0] : this.guns[1], o = this.rest.get(g.name)?.o
    if (!o) return []
    g.firedAt = time; g.want = at; g.yaw = this.toward(o, at); o.rotation.set(0, g.yaw, 0)
    o.updateWorldMatrix(true, false)
    return (MUZZLES[this.root.userData.gun as string] ?? [[0.12, 0.11, 0.95], [-0.12, 0.11, 0.95]]).map(p => o.localToWorld(new THREE.Vector3(...p)))
  }
  private toward(o: THREE.Object3D, at: THREE.Vector3): number {
    o.parent!.updateWorldMatrix(true, false)
    const p = o.parent!.worldToLocal(at.clone())
    return Math.atan2(p.x - o.position.x, p.z - o.position.z)
  }
  /** 유닛이 나온다: 문이 열리고 유도등이 켜진다. 문 앞, 활주로 끝의 자리를 돌려준다. */
  launch(time: number): THREE.Vector3[] {
    // 문이 아직 열려 있으면 열린 채로 시간만 늘린다
    this.opened = time - this.opened < DOOR[0] + DOOR[1] ? Math.max(this.opened, time - DOOR[0]) : time
    this.body.updateWorldMatrix(true, false)
    return [[0, 0, 1.15], [0, 0, 2.9]].map(p => this.body.localToWorld(new THREE.Vector3(...(p as V3))))
  }
  /** 문, 유도등, 포탑. 변신과 따로 움직인다. */
  private live(k: number, time: number, dt: number): boolean {
    const t = time - this.opened, open = k > 0 ? 0 : glide(t, 0, DOOR[0]) * (1 - glide(t, DOOR[0] + DOOR[1], DOOR[0] + DOOR[1] + DOOR[2]))
    this.put('doorA', [0.64 * open, 0, 0]); this.put('doorB', [-0.64 * open, 0, 0])
    this.lane.visible = open > 0.02
    for (const m of this.lamps) {
      const on = open * Math.max(0, 1 - Math.abs(((t * 6 - (m.userData.i as number)) % LANES + LANES) % LANES - 1) * 0.6)
      m.visible = on > 0.02; (m.material as THREE.MeshBasicMaterial).opacity = on
    }
    let busy = open > 0
    for (const g of this.guns) {
      const o = this.rest.get(g.name)?.o
      if (!o) continue
      const want = g.want && k === 0 ? this.toward(o, g.want) : 0, step = near(want - g.yaw), kick = clamp(1 - Math.abs(time - g.firedAt) / 0.22, 0, 1) ** 2 * 0.13
      g.yaw += clamp(step, -TURN * dt, TURN * dt)
      o.rotation.set(-kick * 0.5, g.yaw, 0, 'YXZ'); o.position.x -= Math.sin(g.yaw) * kick; o.position.z -= Math.cos(g.yaw) * kick
      busy ||= kick > 0 || Math.abs(g.yaw) > 0.001
    }
    return busy
  }
  /** 서 있는 모습을 재질마다 합친다. busy면 문과 포탑은 빼 둔다. */
  private fuse(busy: boolean): THREE.Mesh[] {
    type Slot = { geos: THREE.BufferGeometry[]; shade: THREE.Mesh }
    const yaws = this.guns.map(g => g.yaw), out: THREE.Mesh[] = []
    for (const g of this.guns) g.yaw = 0
    this.arrange(0, 0)
    this.guns.forEach((g, i) => { g.yaw = yaws[i] })
    this.root.updateMatrixWorld(true)
    const back = this.body.matrixWorld.clone().invert(), by = new Map<THREE.Material, Slot>()
    if (!busy) this.parts = []
    const visit = (o: THREE.Object3D, buried: boolean, mover = false) => {
      mover ||= BUSY.test(o.name)
      if (busy && mover) return
      if (ALIVE.test(o.name) || o.name === 'fire' || !o.visible && this.rest.has(o.name)) return
      buried ||= BURIED.test(o.name) && !(this.root.userData.engine === 'leaper' && o.name.startsWith('jet'))
      if (o instanceof THREE.Mesh) {
        if (!busy) this.parts.push({ mesh: o, busy: mover })
        // 이름 붙은 조각에 들지 않은 것은 몸체가 벌어질 때만 보이는 속뼈대다
        let named = false
        for (let p = o.parent; p && p !== this.body; p = p.parent) named ||= this.rest.has(p.name)
        if (!buried && named) {
          const mat = o.material as THREE.Material, slot: Slot = by.get(mat) ?? { geos: [], shade: o }
          slot.geos.push(o.geometry.clone().applyMatrix4(back.clone().multiply(o.matrixWorld))); by.set(mat, slot)
        }
      }
      for (const c of o.children) visit(c, buried, mover)
    }
    visit(this.body, false)
    for (const [material, { geos, shade }] of by) {
      const m = new THREE.Mesh(mergeGeometries(geos), material)
      m.castShadow = shade.castShadow; m.receiveShadow = shade.receiveShadow
      for (const g of geos) g.dispose()
      m.visible = false; out.push(m); this.body.add(m)
    }
    return out
  }
  private put(name: string, move: V3, turn: V3 = [0, 0, 0], grow: V3 = [1, 1, 1], order: THREE.EulerOrder = 'XYZ'): void {
    const r = this.rest.get(name)
    if (!r) return
    r.o.position.set(r.at.x + move[0], r.at.y + move[1], r.at.z + move[2]); r.o.rotation.set(...turn, order); r.o.scale.set(...grow)
  }
  /** k: 0 요새, 1 비행 */
  pose(k: number, time: number, more: Pose = {}): void {
    const busy = this.arrange(k, time, more), shown = k > 0 || this.stretched || !this.whole.calm.length ? 'parts' : busy ? 'busy' : 'calm'
    if (shown === this.shown) return
    if (shown === 'busy' && !this.whole.busy.length) { this.whole.busy = this.fuse(true); this.arrange(k, time, { ...more, dt: 0 }) }
    this.shown = shown
    for (const s of ['calm', 'busy'] as const) for (const m of this.whole[s]) m.visible = shown === s
    for (const p of this.parts) p.mesh.visible = shown === 'parts' || (shown === 'busy' && p.busy)
  }
  private arrange(k: number, time: number, { push = 0, landing = false, jolt = 0, dt = 0, clock = time, hop, trip = 0, roll = 0 }: Pose = {}): boolean {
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
    this.stretched = !!hop && (hop.out > 0.001 || Math.abs(hop.y) > 0.001)
    if (this.root.userData.engine === 'leaper') {
      const out = hop?.out ?? 0, crouch = Math.min(0, hop?.y ?? 0) // 웅크리는 동안 발은 땅에 붙어 있다
      for (const [s, m] of [[1, 'A'], [-1, 'B']] as const) for (const [f, e] of [[1, 'A'], [-1, 'B']] as const) this.put('jet' + m + e, [s * 0.1 * out, -0.6 * out - crouch, f * 0.12 * out], [-f * 0.35 * out, 0, s * 0.12 * out], [1, 1 + 0.35 * out, 1])
    }
    this.tread(trip)
    this.put('tower', [0, -0.24 * lean, 0.1 * lean], [-1.2 * lean, 0, 0])
    this.put('radar', [0, -0.1 * lean, 0], [0, Math.sin(time * 0.8) * 1.1 * clamp(1 - k / 0.4, 0, 1), 0])
    this.put('core', [0, Math.sin(time * 1.7) * 0.03, 0], [0, time * (0.4 + 1.6 * k), 0])
    const busy = this.live(k, clock, dt)
    if (this.level === 2) for (const [m] of this.glow) m.material = ALARM[time % 0.9 < 0.5 ? 0 : 1]
    this.body.position.y = FLY_HEIGHT * lift + Math.sin(time * 1.3) * 0.07 * lift
    // 뜨거나 내릴 때 코를 살짝 들고, 나아갈 때는 숙인다. 떨림은 분사구가 켜졌는데 아직 땅일 때 가장 세다
    const strain = clamp(engine, 0, 1) * (1 - up) * (k > 0.1 ? 1 : 0)
    this.body.rotation.x = -Math.sin(Math.PI * lift) * 0.07 + 0.045 * push * lift + Math.sin(time * 71) * 0.004 * strain
    this.body.scale.y = 1 - 0.07 * jolt
    if (hop) this.body.position.y += hop.y
    if (roll) { this.body.rotation.x += Math.sin(clock * 9) * 0.006 * roll; this.body.position.y += Math.abs(Math.sin(clock * 13)) * 0.025 * roll }
    const beat = 1 + Math.sin(time * 37) * 0.1 + Math.sin(time * 61) * 0.08, power = landing ? 1.5 - 0.5 * up : 1
    for (const f of this.under) { f.visible = engine > 0.02; f.scale.set(1, (0.3 + 1.0 * lift) * engine * beat * power, 1) }
    for (const f of this.rear) { f.visible = lean > 0.02; f.scale.set(1, (0.5 + 1.4 * push) * lean * beat, 1) }
    return busy
  }
}
