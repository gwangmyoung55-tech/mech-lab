import * as THREE from 'three'
import { TRAITS } from '../data/parts.ts'

/** 유닛 위에 보이는 상태: 멈춤, 느려짐, 공격이 늦어짐, 불붙음 */
export type Ail = 'stun' | 'chill' | 'jam' | 'scorch'

export const MAX_PARTICLES = 1200
type Particle = {
  ball: boolean; at: THREE.Vector3; v: THREE.Vector3; gravity: number; drag: number
  /** 굵기와 길이. 길이가 있으면 날아가는 쪽으로 늘어난다. */
  size: number; length: number
  /** 0이면 줄어들며 사라지고, 크면 그만큼 부풀며 사라진다(연기). */
  grow: number
  color: THREE.Color; q: THREE.Quaternion; spin: number; age: number; life: number; floor: boolean
}
type Shell = { from: THREE.Vector3; to: () => THREE.Vector3; weapon: string; age: number; life: number; splash: number; side: number; id: number; last: THREE.Vector3; smoke: number; onLand?: (at: THREE.Vector3) => void }
type Burn = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; radius: number; age: number; life: number; owe: number; seen: () => boolean }
type Ring = { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; radius: number; age: number; life: number; /** 떨어질 자리 표시: 제자리에 있는 바닥, 테두리, 조여 오는 고리 */ warn?: 'floor' | 'edge' | 'close' }

const HOT = 0xfff1c9, FIRE = 0xff9a3c, SMOKE = 0x6d756c, DUST = 0x98a2aa, STEEL = 0x3a4541, BRASS = 0xe0a32e, MINT = 0x57e07a, ICE = 0x9fe6ff, VIOLET = 0xa884ff
const SCORCH = new THREE.CircleGeometry(1, 28).rotateX(-Math.PI / 2)
const RING = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), /** 북소리처럼 넓게 퍼지는 가는 고리 */ THIN = new THREE.RingGeometry(0.97, 1, 56).rotateX(-Math.PI / 2)
/** 앞쪽으로만 퍼지는 충격파의 물마루. +z를 바라본다 */
const QUAKE = new THREE.RingGeometry(0.88, 1, 24, 1, -Math.PI / 2 - (TRAITS.quakeArc * Math.PI) / 360, (TRAITS.quakeArc * Math.PI) / 180).rotateX(-Math.PI / 2)
const FORWARD = new THREE.Vector3(0, 0, 1), UP = new THREE.Vector3(0, 1, 0)
const rand = (a: number, b: number): number => a + Math.random() * (b - a)
/** 무기별 총구 불꽃의 크기 */
const MUZZLE: Record<string, number> = { drill: 0, rapid: 0.2, twin: 0.3, flak: 0.3, sniper: 0.5, mortar: 0.42, base: 0.3, shotgun: 0.5, lance: 0.22, leech: 0.22, burst: 0.34, flame: 0, hammer: 0, jammer: 0.24, frost: 0.4, beam: 0.16, rockets: 0.4, siege: 0.95, aegis: 0, scythe: 0, popgun: 0.2, saw: 0, fist: 0.4, tracker: 0.4, wave: 0 }
/** 불이 아닌 빛을 쏘는 무기의 총구 색 */
const GLOW: Record<string, number> = { leech: MINT, jammer: VIOLET, frost: ICE, beam: 0xff7a9c, tracker: 0xffc65c }

/** 입자, 탄, 고리. 입자는 묶음 둘로만 그려서 싸움이 커져도 그리는 횟수가 늘지 않는다. */
export class Effects {
  /** 화면 흔들림 세기 0–1. 쓰는 쪽에서 카메라에 더한다. */
  shake = 0
  private particles: Particle[] = []
  private shells: Shell[] = []
  private rings: Ring[] = []
  private burns: Burn[] = []
  private fists: { at: THREE.Vector3; aim: THREE.Quaternion; now: () => THREE.Vector3 | null }[] = []
  private meshes: THREE.InstancedMesh[]
  private m = new THREE.Matrix4()
  private s = new THREE.Vector3()
  private spin = new THREE.Quaternion()

  constructor(private scene: THREE.Scene) {
    this.meshes = [new THREE.BoxGeometry(1, 1, 1), new THREE.IcosahedronGeometry(0.5, 1)].map(g => {
      const o = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), MAX_PARTICLES)
      o.count = 0; o.frustumCulled = false; o.renderOrder = 2
      o.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      scene.add(o)
      return o
    })
  }
  get alive(): number { return this.particles.length + this.shells.length + this.rings.length + this.burns.length + this.fists.length }

  private add(at: THREE.Vector3, v: THREE.Vector3, color: number, life: number, size: number, more: Partial<Particle> = {}): void {
    if (this.particles.length >= MAX_PARTICLES - 120) return // 탄과 고리의 몫을 남긴다
    const q = new THREE.Quaternion()
    if (more.length) { if (v.lengthSq() > 1e-9) q.setFromUnitVectors(FORWARD, v.clone().normalize()) } else q.setFromAxisAngle(new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), rand(0, 6))
    this.particles.push({ ball: false, at: at.clone(), v, gravity: 0, drag: 0, size, length: 0, grow: 0, color: new THREE.Color(color), q, spin: 0, age: 0, life, floor: false, ...more })
  }
  private sparks(at: THREE.Vector3, aim: number, n: number, color: number, speed: number, spread = 1, size = 0.035): void {
    for (let i = 0; i < n; i++) {
      const a = aim + rand(-spread, spread), v = rand(0.4, 1) * speed
      this.add(at, new THREE.Vector3(Math.sin(a) * v, rand(0.2, 0.9) * speed * 0.7, Math.cos(a) * v), color, rand(0.14, 0.3), size, { length: 0.2, gravity: 14 })
    }
  }
  private smoke(at: THREE.Vector3, n: number, size: number, color = SMOKE, life = 0.8): void {
    for (let i = 0; i < n; i++)
      this.add(at.clone().add(new THREE.Vector3(rand(-1, 1), rand(-0.3, 0.6), rand(-1, 1)).multiplyScalar(size * 0.4)), new THREE.Vector3(rand(-0.4, 0.4), rand(0.5, 1.2), rand(-0.4, 0.4)), color, life * rand(0.7, 1.2), size * rand(0.6, 1), { ball: true, grow: 1.1, drag: 1.5 })
  }
  private flash(at: THREE.Vector3, size: number, color = HOT, life = 0.09): void { this.add(at, new THREE.Vector3(), color, life, size, { ball: true }) }

  muzzle(points: THREE.Vector3[], aim: number, weapon: string): void {
    const size = MUZZLE[weapon] ?? 0.25, dir = new THREE.Vector3(Math.sin(aim), 0.05, Math.cos(aim))
    for (const p of points) {
      if (!size) continue
      this.flash(p, size, GLOW[weapon] ?? HOT)
      this.add(p.clone().addScaledVector(dir, size * 0.7), dir.clone().multiplyScalar(2), GLOW[weapon] ?? FIRE, 0.09, size * 0.4, { length: size * 1.9 })
      if (weapon === 'mortar' || weapon === 'sniper' || weapon === 'flak' || weapon === 'shotgun' || weapon === 'burst' || weapon === 'rockets' || weapon === 'siege') this.smoke(p, weapon === 'siege' ? 9 : weapon === 'mortar' ? 5 : 3, size * 0.8, 0xb9bfb0, 0.6)
      if (weapon === 'rapid') this.add(p.clone().addScaledVector(dir, -0.35), new THREE.Vector3(Math.cos(aim) * rand(0.8, 1.4), rand(1.8, 2.6), -Math.sin(aim) * rand(0.8, 1.4)), BRASS, 0.5, 0.05, { gravity: 9, spin: 12, floor: true })
    }
    if (weapon === 'mortar') this.dust(points[0].clone().setY(0.1), 6)
    if (weapon === 'siege') this.puff(points[0].clone().addScaledVector(dir, -0.9).setY(0.1), 14)
  }
  /** heat는 광선포가 뜨거워진 정도 0–1 */
  tracer(a: THREE.Vector3, b: THREE.Vector3, weapon: string, heat = 0): void {
    if (weapon === 'drill' || weapon === 'fist') return
    if (weapon === 'hammer') return this.quake(a, b)
    if (weapon === 'scythe') return this.slash(a, b)
    if (weapon === 'saw') return this.blades(a)
    if (weapon === 'wave') return this.ripple(a, b)
    if (weapon === 'flame') return this.spray(a, b)
    const d = b.clone().sub(a), len = d.length(), heavy = weapon === 'sniper'
    if (len < 1e-6) return
    if (weapon === 'beam') { // 다음 발까지 끊기지 않고 이어진다
      this.add(a.clone().lerp(b, 0.5), d.multiplyScalar(1e-4), heat > 0.75 ? 0xfff0d8 : heat > 0.35 ? 0xffa6a0 : 0xff6b93, 0.3, 0.05 + heat * 0.09, { length: len })
    } else if (weapon === 'shotgun') this.pellets(a, d, len)
    else if (weapon === 'leech') this.drain(a, b, d)
    else if (weapon === 'jammer') this.zigzag(a, b)
    else if (weapon === 'harpoon') { // 팽팽한 줄이 잠깐 남고 작살 촉이 박힌다
      this.add(a.clone().lerp(b, 0.5), d.clone().multiplyScalar(1e-4), 0xcfe3ee, 0.35, 0.03, { length: len })
      this.add(b, d.multiplyScalar(1e-4), STEEL, 0.35, 0.09, { length: 0.3 })
    }
    else if (heavy) this.add(a.clone().lerp(b, 0.5), d.multiplyScalar(1e-4), 0xffffff, 0.4, 0.11, { length: len })
    else { // 짧은 빛줄기가 실제로 날아간다
      const life = 0.1, streak = Math.min(1.3, len * 0.5)
      this.add(a.clone().addScaledVector(d, streak / 2 / len), d.multiplyScalar((1 - streak / len) / life), 0xffe08a, life, weapon === 'lance' ? 0.13 : weapon === 'twin' ? 0.085 : 0.05, { length: streak })
    }
  }
  /** 망치가 땅을 때린 자리에서 충격파가 부채꼴로 달려 나가고 땅이 갈라진다. b는 충격파가 닿는 끝 */
  private quake(a: THREE.Vector3, b: THREE.Vector3): void {
    const aim = Math.atan2(b.x - a.x, b.z - a.z), far = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z)), half = (TRAITS.quakeArc * Math.PI) / 360, at = a.clone().setY(0.1), life = 0.36
    this.flash(at.clone().setY(0.15), 0.42, 0xffe9b0, 0.08); this.sparks(at, aim, 10, HOT, 6, 1.3, 0.04)
    if (this.rings.length < 80) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, depthWrite: false }), mesh = new THREE.Mesh(QUAKE, mat)
      mesh.position.copy(at); mesh.rotation.y = aim; mesh.renderOrder = 3; mesh.scale.setScalar(0.2)
      this.scene.add(mesh); this.rings.push({ mesh, mat, radius: far, age: 0, life })
    }
    for (let i = 0; i < 5; i++) { // 꺾이며 뻗는 금
      let turn = aim + (i / 4 - 0.5) * half * 1.6
      const p = at.clone().setY(0.07), n = 4
      for (let j = 0; j < n; j++) {
        const len = (far * (i % 2 ? 0.8 : 1)) / n, w = turn + (j % 2 ? -0.28 : 0.28), dir = new THREE.Vector3(Math.sin(w), 0, Math.cos(w))
        this.add(p.clone().addScaledVector(dir, len / 2), dir.clone().multiplyScalar(1e-4), j < 2 ? 0xffc040 : 0xff8a10, 0.75 - j * 0.08, 0.05 - j * 0.009, { length: len * 1.06 })
        p.addScaledVector(dir, len)
      }
    }
    for (let i = 0; i < 16; i++) { // 앞으로 튀는 돌과 먼지
      const w = aim + rand(-half, half), v = (far / life) * rand(0.5, 0.95), dir = new THREE.Vector3(Math.sin(w), 0, Math.cos(w))
      if (i % 2) this.add(at.clone(), dir.multiplyScalar(v).setY(rand(1.5, 3)), 0x6d655a, 0.55, rand(0.06, 0.12), { gravity: 9, spin: 10, floor: true })
      else this.add(at.clone(), dir.multiplyScalar(v).setY(0.4), DUST, 0.5, rand(0.2, 0.3), { ball: true, grow: 0.8, drag: 2 })
    }
  }
  /** 표적 앞을 가로지르는 낫의 궤적 */
  private slash(a: THREE.Vector3, b: THREE.Vector3): void {
    const aim = Math.atan2(b.x - a.x, b.z - a.z), far = Math.max(0.6, Math.hypot(b.x - a.x, b.z - a.z) * 0.85)
    for (let i = 0; i < 7; i++) {
      const t = aim + (i / 6 - 0.5) * 1.7
      this.add(new THREE.Vector3(a.x + Math.sin(t) * far, a.y + 0.35 - i * 0.12, a.z + Math.cos(t) * far), new THREE.Vector3(Math.cos(t), -0.3, -Math.sin(t)).multiplyScalar(0.01), i % 2 ? 0xffffff : 0xc9b8ff, 0.12 + i * 0.02, 0.09, { length: 0.42 })
    }
  }
  /** 몸 둘레를 도는 톱날의 불꽃 */
  private blades(a: THREE.Vector3): void {
    const turn = rand(0, 6), r = 2.2
    for (let i = 0; i < 10; i++) { const t = turn + i * 0.628; this.add(new THREE.Vector3(a.x + Math.sin(t) * r, 0.7, a.z + Math.cos(t) * r), new THREE.Vector3(Math.cos(t), 0, -Math.sin(t)).multiplyScalar(6), i % 3 ? 0xdfe8ee : FIRE, 0.14, 0.06, { length: 0.8 }) }
  }
  /** 앞으로 밀려 나가는 파동 */
  private ripple(a: THREE.Vector3, b: THREE.Vector3): void {
    const d = b.clone().sub(a), side = d.clone().cross(UP).normalize()
    for (let i = -2; i <= 2; i++) this.add(a.clone().addScaledVector(side, i * 0.09), d.clone().addScaledVector(side, i * 0.16).divideScalar(0.22), i % 2 ? 0x7fe0ff : 0xe2fbff, 0.22, 0.08, { length: 0.3 })
  }
  /** 날아갔다 돌아오는 주먹. now가 null을 주면 사라진다. */
  fist(from: THREE.Vector3, now: () => THREE.Vector3 | null): void { this.fists.push({ at: from.clone(), aim: new THREE.Quaternion(), now }) }
  /** 딱총포가 탄을 쏘아 떨어뜨린다. gone이 거짓이면 불꽃만 튀고 탄은 계속 난다. 그 탄을 그리고 있지 않으면 at에서 터진다. */
  parry(from: THREE.Vector3, id: number, gone: boolean, at: THREE.Vector3): void {
    const s = this.shells.find(s => s.id === id), p = s?.last.clone() ?? at
    if (s && gone) this.shells = this.shells.filter(x => x !== s)
    const d = p.clone().sub(from), len = d.length()
    if (len > 1e-6) this.add(from.clone().lerp(p, 0.5), d.multiplyScalar(1e-4), 0xffe08a, 0.14, 0.06, { length: len })
    this.flash(p, 0.5); this.sparks(p, 0, 12, FIRE, 5, Math.PI, 0.05); this.smoke(p, 3, 0.4, 0xb9bfb0, 0.5); this.pulse(p, 0.7, 0xffe08a, 0.3)
  }
  /** 부채꼴로 퍼지는 산탄 */
  private pellets(a: THREE.Vector3, d: THREE.Vector3, len: number): void {
    const aim = Math.atan2(d.x, d.z), life = 0.09
    for (let i = 0; i < 6; i++) {
      const t = aim + rand(-0.2, 0.2), far = len * rand(0.75, 1.05), v = new THREE.Vector3(Math.sin(t) * far, d.y + rand(-0.15, 0.15), Math.cos(t) * far)
      this.add(a, v.divideScalar(life), i % 2 ? 0xffd27a : HOT, life, 0.05, { length: Math.min(0.7, len * 0.4) })
    }
  }
  /** 부채꼴로 뿜는 불길. 멀어질수록 부푼다. */
  private spray(a: THREE.Vector3, b: THREE.Vector3): void {
    const aim = Math.atan2(b.x - a.x, b.z - a.z)
    for (let i = 0; i < 7; i++) {
      const t = aim + rand(-0.42, 0.42), life = rand(0.3, 0.46), v = rand(2.6, 3.9) / life, k = Math.random()
      this.add(a, new THREE.Vector3(Math.sin(t) * v, rand(-1.2, 0.6), Math.cos(t) * v), k < 0.3 ? 0xffe08a : k < 0.75 ? FIRE : 0xe85a1c, life, rand(0.2, 0.42), { ball: true, grow: 1.2, drag: 1.2 })
    }
  }
  /** 지직거리는 보라색 전파 */
  private zigzag(a: THREE.Vector3, b: THREE.Vector3): void {
    const n = 7, side = b.clone().sub(a).cross(UP).normalize()
    let from = a.clone()
    for (let i = 1; i <= n; i++) {
      const to = a.clone().lerp(b, i / n)
      if (i < n) to.addScaledVector(side, (i % 2 ? 1 : -1) * rand(0.12, 0.28)).add(new THREE.Vector3(0, rand(-0.12, 0.12), 0))
      const d = to.clone().sub(from)
      this.add(from.clone().lerp(to, 0.5), d.clone().multiplyScalar(1e-4), i % 2 ? VIOLET : 0xe6dcff, 0.18, 0.05, { length: d.length() })
      from = to
    }
  }
  /** 걸린 상태를 유닛 위에 보여 준다. at은 발밑, size는 유닛의 크기(배) */
  ail(kind: Ail, at: THREE.Vector3, size: number, dt: number, clock: number): void {
    const near = (r: number, y0: number, y1: number) => at.clone().add(new THREE.Vector3(rand(-r, r), rand(y0, y1), rand(-r, r)).multiplyScalar(size))
    if (kind === 'stun') { // 머리 위를 도는 노란 별
      if (Math.random() < dt * 40) { const a = clock * 9 + Math.floor(rand(0, 3)) * 2.1; this.add(at.clone().add(new THREE.Vector3(Math.sin(a) * 0.42, 1.5, Math.cos(a) * 0.42).multiplyScalar(size)), new THREE.Vector3(), 0xffd83d, 0.16, 0.13 * size, { spin: 10 }) }
    } else if (kind === 'chill') { // 발치에 맺히는 얼음과 흘러내리는 냉기
      if (Math.random() < dt * 16) this.add(near(0.5, 0.05, 1.1), new THREE.Vector3(0, -0.3, 0), Math.random() < 0.5 ? ICE : 0xffffff, 0.55, rand(0.08, 0.15) * size, { spin: 2 })
      if (Math.random() < dt * 7) this.smoke(near(0.35, 0.1, 0.3), 1, 0.4 * size, 0xbfeaff, 0.6)
    } else if (kind === 'jam') {
      if (Math.random() < dt * 15) { const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)); this.add(near(0.4, 0.7, 1.3), v, Math.random() < 0.6 ? VIOLET : 0xe6dcff, 0.12, 0.04 * size, { length: rand(0.25, 0.5) * size }) }
    } else if (Math.random() < dt * 22) this.add(near(0.32, 0.4, 1.0), new THREE.Vector3(0, rand(0.9, 1.7), 0), Math.random() < 0.4 ? 0xffd45e : FIRE, rand(0.25, 0.45), rand(0.1, 0.18) * size, { length: rand(0.25, 0.45) * size })
  }
  /** 표적에서 빨아들인 초록 빛이 총구로 돌아온다. */
  private drain(a: THREE.Vector3, b: THREE.Vector3, d: THREE.Vector3): void {
    this.add(a.clone().lerp(b, 0.5), d.clone().multiplyScalar(1e-4), MINT, 0.16, 0.05, { length: d.length() })
    for (let i = 0; i < 5; i++) {
      const life = rand(0.22, 0.5)
      this.add(b.clone().add(new THREE.Vector3(rand(-0.25, 0.25), rand(-0.2, 0.3), rand(-0.25, 0.25))), d.clone().multiplyScalar(-1 / life), i % 2 ? MINT : 0xc8ffd8, life, rand(0.07, 0.13), { spin: 6 })
    }
  }
  /** 표적을 따라 날아가는 탄. 닿으면 터진다. side는 옆으로 휘는 정도 */
  shell(from: THREE.Vector3, to: () => THREE.Vector3, weapon: string, flight: number, splash: number, onLand?: (at: THREE.Vector3) => void, side = 0, id = 0): void {
    this.shells.push({ from: from.clone(), to, weapon, age: 0, life: flight, splash, side, id, last: from.clone(), smoke: 0, onLand })
  }
  /** 불타는 자리. seen이 거짓인 동안은 안개에 가려 보이지 않는다. */
  burn(at: THREE.Vector3, radius: number, life: number, seen: () => boolean = () => true): void {
    if (this.burns.length >= 40) return
    const mat = new THREE.MeshBasicMaterial({ color: 0x2b1d12, transparent: true, depthWrite: false }), mesh = new THREE.Mesh(SCORCH, mat)
    mesh.position.copy(at).setY(0.04); mesh.scale.setScalar(radius); mesh.renderOrder = 1; mesh.visible = false
    this.scene.add(mesh); this.burns.push({ mesh, mat, radius, age: 0, life, owe: 0, seen })
  }
  impact(at: THREE.Vector3, aim: number, weapon: string): void {
    if (weapon === 'flame') return // 불길이 이미 덮고 있다
    if (weapon === 'hammer') { this.sparks(at, aim, 7, FIRE, 5, 1.2, 0.045); this.puff(at.clone().setY(0.1), 5); return }
    if (weapon === 'beam') { this.sparks(at, aim + Math.PI, 3, 0xff8aa6, 3.5, 1.2, 0.035); this.flash(at, 0.2, 0xffd0d8, 0.12); return }
    if (weapon === 'saw' || weapon === 'scythe') { this.sparks(at, aim, 6, weapon === 'saw' ? FIRE : 0xe6dcff, 5, 1.2, 0.045); return }
    if (weapon === 'wave') { if (Math.random() < 0.4) this.pulse(at, 0.5, 0x7fe0ff, 0.25); return }
    if (weapon === 'jammer') { this.flash(at, 0.35, VIOLET, 0.12); this.pulse(at, 0.6, VIOLET, 0.3); return }
    const big = weapon === 'sniper' || weapon === 'lance'
    this.flash(at, big ? 0.55 : 0.26)
    this.sparks(at, aim, weapon === 'drill' ? 9 : big ? 14 : 5, weapon === 'drill' ? BRASS : FIRE, big ? 7 : 4.5, big ? 0.6 : 1.2)
    for (let i = 0; i < (big ? 5 : 2); i++) this.add(at, new THREE.Vector3(Math.sin(aim) * rand(0.5, 2) + rand(-1, 1), rand(1.5, 3), Math.cos(aim) * rand(0.5, 2) + rand(-1, 1)), STEEL, 0.55, rand(0.05, 0.1), { gravity: 11, spin: 10, floor: true })
  }
  /** 방어에 막혀 튕김. 쏜 쪽으로 되돌아 튀는 차가운 색 불꽃 */
  /** 고슴도치의 가시가 쏜 적에게 튄다. */
  spines(from: THREE.Vector3, to: THREE.Vector3): void {
    const aim = Math.atan2(to.x - from.x, to.z - from.z)
    this.flash(from, 0.3, 0xffd9a0, 0.08); this.sparks(from, aim, 9, 0xffa24a, 9, 0.35, 0.06); this.sparks(to, aim + Math.PI, 5, 0xffd9a0, 4, 1.2, 0.045)
  }
  /** 숨어 있던 도깨비가 일렁이며 드러난다. */
  shimmer(at: THREE.Vector3): void { this.flash(at, 0.7, 0xd9ccff, 0.12); this.sparks(at, 0, 12, 0xb79cff, 3, Math.PI, 0.055) }
  /** 부서진 자리의 조각이 고물상에게 빨려 온다. */
  scrap(from: THREE.Vector3, to: () => THREE.Vector3): void {
    const end = to(), life = 0.55
    for (let i = 0; i < 9; i++) {
      const at = from.clone().add(new THREE.Vector3(rand(-0.5, 0.5), rand(0, 0.5), rand(-0.5, 0.5))), v = end.clone().sub(at).divideScalar(life)
      this.add(at, v, i % 3 ? 0xffc65c : 0xc3ccd4, life, rand(0.06, 0.11), { spin: 14 })
    }
    this.flash(from, 0.35, 0xffd98a, 0.1)
  }
  /** 항아리의 보호막이 조각난다. */
  shatter(at: THREE.Vector3): void { this.flash(at, 1, 0xbfefff, 0.12); this.sparks(at, 0, 18, 0x8fe9ff, 5, Math.PI, 0.075); this.pulse(at.clone().setY(0.12), 1.3, 0x8fe9ff, 0.4) }
  bounce(at: THREE.Vector3, aim: number): void { this.sparks(at, aim + Math.PI, 7, 0x3f8fe0, 5.5, 0.8, 0.055); this.flash(at, 0.2, 0xffffff, 0.07) }

  /** 방패에 막힌 자리의 물결. aim은 쏜 쪽 방향 */
  guard(at: THREE.Vector3, aim: number): void { const p = at.clone().add(new THREE.Vector3(Math.sin(aim) * 0.85, 0, Math.cos(aim) * 0.85)); this.flash(p, 0.4, 0xbfeaff, 0.12); this.sparks(p, aim, 6, 0x7fd0ff, 4, 1.2, 0.045) }
  /** 고치는 동안 떠오르는 초록 반짝임 */
  mend(at: THREE.Vector3, dt: number): void { if (Math.random() < dt * 14) this.add(at.clone().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.4, 0.3), rand(-0.4, 0.4))), new THREE.Vector3(0, rand(0.6, 1.1), 0), 0x57e07a, 0.6, rand(0.07, 0.12), { spin: 4 }) }

  /** power 0–1: 싼 유닛의 작은 폭발부터 기지의 큰 폭발까지 */
  explode(at: THREE.Vector3, power: number, color: number): void {
    const size = 0.7 + power * 1.3
    this.flash(at, size * 1.3, HOT, 0.12); this.flash(at, size, FIRE, 0.24)
    for (let i = 0; i < 6 + power * 10; i++) {
      const a = rand(0, 6.28), v = rand(1, 3 + power * 2)
      this.add(at, new THREE.Vector3(Math.sin(a) * v, rand(2.5, 5 + power * 2), Math.cos(a) * v), i % 2 ? color : STEEL, rand(0.7, 1.1), rand(0.1, 0.2 + power * 0.12), { gravity: 11, spin: rand(4, 12), floor: true })
    }
    this.sparks(at, 0, 8 + power * 10, FIRE, 6 + power * 2, Math.PI)
    this.smoke(at, 4 + power * 6, 0.45 + power * 0.45, 0x565e57, 1 + power * 0.5)
    this.pulse(at.clone().setY(0.1), size * 1.1, HOT, 0.35)
  }
  dust(at: THREE.Vector3, n = 1): void { this.smoke(at, n, 0.22, DUST, 0.55) }
  /** 바닥에서 고리 모양으로 퍼지는 흙먼지 */
  puff(at: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.28, v = rand(1.4, 2.4); this.add(at.clone(), new THREE.Vector3(Math.sin(a) * v, rand(0.2, 0.6), Math.cos(a) * v), DUST, rand(0.4, 0.65), rand(0.2, 0.32), { ball: true, grow: 0.8, drag: 4 }) }
  }
  /** 들이받은 자리 */
  slam(at: THREE.Vector3, aim: number): void { this.flash(at, 0.9); this.sparks(at, aim, 16, HOT, 7, 1.1, 0.05); this.puff(at.clone().setY(0.1), 10); this.pulse(at.clone().setY(0.12), 1.1, 0xfff1c9, 0.35) }
  /** 기지가 변신하다 큰 조각이 맞물린다 */
  latch(at: THREE.Vector3): void { this.flash(at, 0.55, 0xfff1c9, 0.12); this.sparks(at, 0, 9, HOT, 4.5, Math.PI, 0.06) }
  /** 기지의 분사가 땅을 때려 먼지를 사방으로 민다 */
downwash(at: THREE.Vector3, power: number): void {
    const a = rand(0, 6.28), r = rand(1.6, 2.3), v = rand(2, 3.4) * power
    this.add(at.clone().add(new THREE.Vector3(Math.sin(a) * r, 0, Math.cos(a) * r)), new THREE.Vector3(Math.sin(a) * v, rand(0.1, 0.5), Math.cos(a) * v), Math.random() < 0.5 ? 0xb4b3aa : DUST, rand(0.6, 1), rand(0.28, 0.5), { ball: true, grow: 0.9, drag: 2.2 })
  }
  smoulder(at: THREE.Vector3): void { this.smoke(at, 1, 0.55, 0x4c534d, 1.5) }
  pulse(at: THREE.Vector3, radius: number, color: number, life = 0.45, thin = false): void {
    if (this.rings.length >= 80) return
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }), mesh = new THREE.Mesh(thin ? THIN : RING, mat)
    mesh.position.copy(at); mesh.renderOrder = 3; mesh.scale.setScalar(0.2)
    this.scene.add(mesh); this.rings.push({ mesh, mat, radius, age: 0, life })
  }

  /** 곧 포탄이 떨어질 자리 */
  warn(at: THREE.Vector3, radius: number, life: number, color: number): void {
    for (const warn of ['floor', 'edge', 'close'] as const) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }), mesh = new THREE.Mesh(warn === 'floor' ? SCORCH : RING, mat)
      mesh.position.copy(at).setY(warn === 'floor' ? 0.06 : 0.09); mesh.renderOrder = 2; mesh.scale.setScalar(radius)
      this.scene.add(mesh); this.rings.push({ mesh, mat, radius, age: 0, life, warn })
    }
  }
  private flame(b: Burn): void {
    const a = rand(0, 6.28), r = Math.sqrt(Math.random()) * b.radius * 0.92, at = b.mesh.position.clone().add(new THREE.Vector3(Math.sin(a) * r, 0.12, Math.cos(a) * r))
    if (Math.random() < 0.1) this.smoke(at.setY(0.5), 1, 0.3, 0x5b5a50, 0.8)
    else this.add(at, new THREE.Vector3(rand(-0.15, 0.15), rand(0.9, 1.9), rand(-0.15, 0.15)), Math.random() < 0.35 ? 0xffd45e : Math.random() < 0.6 ? FIRE : 0xe85a1c, rand(0.3, 0.55), rand(0.13, 0.24), { length: rand(0.28, 0.55) })
  }
  /** 드릴이 파고드는 동안 튀는 불꽃 */
  grind(at: THREE.Vector3, dt: number): void { if (Math.random() < dt * 30) this.sparks(at, rand(0, 6.28), 2, Math.random() < 0.5 ? BRASS : HOT, 4, 0.8, 0.04) }
  /** 달아오른 총열에서 나는 연기 */
  steam(at: THREE.Vector3): void { this.smoke(at, 1, 0.2, 0xd5d2c4, 0.6) }
  private land(s: Shell, at: THREE.Vector3): void {
    if (s.weapon === 'mortar') {
      this.flash(at, 1.2, FIRE, 0.16); this.flash(at, 0.8, HOT, 0.1)
      this.sparks(at, 0, 12, FIRE, 6, Math.PI)
      for (let i = 0; i < 7; i++) this.add(at, new THREE.Vector3(rand(-2.5, 2.5), rand(3, 5.5), rand(-2.5, 2.5)), 0x59636c, 0.7, rand(0.07, 0.14), { gravity: 12, spin: 8, floor: true })
      this.smoke(at, 6, 0.55, 0x6a747c, 0.9)
      this.pulse(at.clone().setY(0.1), s.splash, 0xe0672e, 0.5)
    } else if (s.weapon === 'siege') {
      this.explode(at, 1, 0x59636c); this.puff(at.clone().setY(0.1), 18)
      this.pulse(at.clone().setY(0.12), s.splash, 0xffc27a, 0.7); this.smoke(at, 8, 1.1, 0x4c534d, 1.4)
    } else if (s.weapon === 'rockets') {
      this.flash(at, 0.8, FIRE, 0.15); this.flash(at, 0.5, HOT, 0.1); this.sparks(at, 0, 8, FIRE, 5, Math.PI)
      this.smoke(at, 3, 0.45, 0x6a747c, 0.7); this.pulse(at.clone().setY(0.1), s.splash, 0xe0672e, 0.4)
    } else if (s.weapon === 'frost') { // 얼음 조각이 튀고 서리가 바닥을 덮는다
      this.flash(at, 1, 0xffffff, 0.1); this.flash(at, 0.8, ICE, 0.18)
      for (let i = 0; i < 14; i++) { const a = rand(0, 6.28), v = rand(1, 4); this.add(at, new THREE.Vector3(Math.sin(a) * v, rand(1.5, 4), Math.cos(a) * v), i % 2 ? ICE : 0xffffff, rand(0.45, 0.8), rand(0.08, 0.17), { gravity: 11, spin: 8, floor: true }) }
      this.smoke(at, 7, 0.7, 0xd6f2ff, 0.8)
      this.pulse(at.clone().setY(0.1), s.splash, ICE, 0.5)
    } else if (s.weapon === 'tracker') {
      this.flash(at, 0.5); this.sparks(at, 0, 12, FIRE, 5.5, Math.PI, 0.05); this.smoke(at, 3, 0.4, 0x6a747c, 0.6)
    } else if (s.weapon === 'burst') { // 공중에서 터져 파편이 사방으로 튄다
      this.flash(at, 0.95, HOT, 0.12); this.smoke(at, 5, 0.6, 0x4c534d, 0.8)
      for (let i = 0; i < 16; i++) { const a = rand(0, 6.28), v = rand(4, 8); this.add(at, new THREE.Vector3(Math.sin(a) * v, rand(-2, 4), Math.cos(a) * v), i % 3 ? FIRE : 0xffe08a, rand(0.16, 0.26), 0.045, { length: 0.3 }) }
      this.pulse(at, s.splash, 0xffd27a, 0.35)
    } else {
      this.flash(at, 0.55, HOT, 0.11); this.sparks(at, 0, 5, FIRE, 4, Math.PI); this.smoke(at, 2, 0.35, 0xc9cbbd, 0.6)
      this.pulse(at, 0.6, 0xfff4d6, 0.35)
    }
    s.onLand?.(at)
  }

  update(dt: number): void {
    if (dt > 0) {
      this.shake = Math.max(0, this.shake - dt * 3)
      const landed: Shell[] = []
      for (const s of this.shells) {
        s.age += dt; s.last.copy(this.place(s))
        s.smoke -= dt
        if (s.age < s.life && s.smoke <= 0) { s.smoke = 0.025; this.add(s.last, new THREE.Vector3(0, 0.2, 0), s.weapon === 'flak' ? 0xe4e2d2 : 0x8b9186, 0.35, s.weapon === 'flak' ? 0.11 : 0.17, { ball: true, grow: 0.7 }) }
        if (s.age >= s.life) landed.push(s)
      }
      this.fists = this.fists.filter(f => {
        const to = f.now()
        if (!to) return false
        const d = to.clone().sub(f.at)
        if (d.lengthSq() > 1e-4) f.aim.setFromUnitVectors(FORWARD, d.clone().normalize())
        f.at.addScaledVector(d, 1 - Math.exp(-dt * 35))
        this.add(f.at, new THREE.Vector3(), 0xffb066, 0.18, 0.12, { ball: true })
        return true
      })
      if (landed.length) this.shells = this.shells.filter(s => s.age < s.life)
      this.particles = this.particles.filter(p => {
        p.age += dt
        if (p.age >= p.life) return false
        p.v.y -= p.gravity * dt
        if (p.drag) p.v.multiplyScalar(Math.exp(-p.drag * dt))
        p.at.addScaledVector(p.v, dt)
        if (p.spin) p.q.multiply(this.spin.setFromAxisAngle(UP, p.spin * dt))
        if (p.floor && p.at.y < 0.06 && p.v.y < 0) { p.at.y = 0.06; p.v.set(p.v.x * 0.4, -p.v.y * 0.3, p.v.z * 0.4) }
        return true
      })
      for (const s of landed) this.land(s, s.to().clone())
      this.burns = this.burns.filter(b => {
        b.age += dt
        if (b.age >= b.life + 0.6) { this.scene.remove(b.mesh); b.mat.dispose(); return false }
        b.mesh.visible = b.seen()
        b.mat.opacity = 0.55 * Math.min(1, (b.life + 0.6 - b.age) / 0.6)
        if (b.age < b.life && b.mesh.visible) for (b.owe += dt * Math.min(80, 560 / this.burns.length); b.owe >= 1; b.owe--) this.flame(b)
        return true
      })
      this.rings = this.rings.filter(r => {
        r.age += dt
        const k = r.age / r.life
        if (k >= 1) { this.scene.remove(r.mesh); r.mat.dispose(); return false }
        r.mesh.scale.setScalar(r.warn ? (r.warn === 'close' ? Math.max(0.05, r.radius * (1 - k)) : r.radius) : 0.2 + r.radius * Math.sqrt(k))
        r.mat.opacity = r.warn === 'floor' ? 0.16 + 0.22 * k : r.warn ? 0.9 : 1 - k
        return true
      })
    }
    this.draw()
  }
  /** 탄의 지금 위치. 박격포는 높이 솟고, 미사일은 옆으로 벌어졌다 모인다. */
  private place(s: Shell): THREE.Vector3 {
    const k = Math.min(1, s.age / s.life), to = s.to(), p = s.from.clone().lerp(to, k), arc = Math.sin(k * Math.PI)
    p.y += arc * (s.weapon === 'mortar' ? 3 : s.weapon === 'siege' ? 6 : s.weapon === 'frost' ? 1.8 : s.weapon === 'rockets' ? 1.6 : 0.7 + Math.abs(s.side) * 0.3)
    if (s.side) p.addScaledVector(to.clone().sub(s.from).cross(UP).normalize(), arc * s.side)
    return p
  }
  private draw(): void {
    const n = [0, 0], put = (ball: boolean, at: THREE.Vector3, q: THREE.Quaternion, x: number, z: number, color: THREE.Color) => {
      const i = ball ? 1 : 0
      if (n[i] >= MAX_PARTICLES) return
      this.meshes[i].setMatrixAt(n[i], this.m.compose(at, q, this.s.set(x, x, z)))
      this.meshes[i].setColorAt(n[i]++, color)
    }
    const dark = new THREE.Color(0x2a3330), pale = new THREE.Color(0xffffff), ice = new THREE.Color(ICE), amber = new THREE.Color(BRASS), steel = new THREE.Color(0x8b98a3)
    for (const p of this.particles) {
      const k = p.age / p.life
      // 연기는 부풀다가 끝에서 빠르게 사라지고, 나머지는 줄어든다
      const size = p.grow ? p.size * (0.5 + p.grow * k) * (k > 0.6 ? Math.sqrt(1 - (k - 0.6) / 0.4) : 1) : p.size * (p.length ? 1 - k * k : p.floor ? Math.min(1, 3 * (1 - k)) : 1 - k * 0.7)
      put(p.ball, p.at, p.q, Math.max(1e-3, size), Math.max(1e-3, p.length || size), p.color)
    }
    for (const f of this.fists) { put(false, f.at, f.aim, 0.24, 0.3, steel); put(false, f.at.clone().add(new THREE.Vector3(0, 0, -0.2).applyQuaternion(f.aim)), f.aim, 0.15, 0.2, amber) }
    for (const s of this.shells) {
      const ahead = this.place({ ...s, age: Math.min(s.life, s.age + 0.02) }).sub(s.last)
      const q = new THREE.Quaternion()
      if (ahead.lengthSq() > 1e-9) q.setFromUnitVectors(FORWARD, ahead.normalize())
      if (s.weapon === 'mortar') put(true, s.last, q, 0.3, 0.36, dark); else if (s.weapon === 'siege') put(true, s.last, q, 0.46, 0.6, dark); else if (s.weapon === 'rockets') put(false, s.last, q, 0.11, 0.36, amber); else if (s.weapon === 'frost') put(true, s.last, q, 0.26, 0.32, ice); else put(false, s.last, q, 0.08, 0.3, pale)
    }
    this.meshes.forEach((mesh, i) => {
      mesh.count = n[i]
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    })
  }
  dispose(): void {
    for (const r of this.rings) { this.scene.remove(r.mesh); r.mat.dispose() }
    for (const b of this.burns) { this.scene.remove(b.mesh); b.mat.dispose() }
    for (const o of this.meshes) { this.scene.remove(o); o.geometry.dispose(); (o.material as THREE.Material).dispose(); o.dispose() }
    this.rings = []; this.burns = []; this.particles = []; this.shells = []; this.fists = []
  }
}
