import * as THREE from 'three'
import type { Build } from '../sim/assembly.ts'
import { isVisible } from '../sim/vision.ts'
import { BASE_RADIUS, baseSight, hasBase, type Side, type SimEvent, type Unit, type Vec, type World } from '../sim/world.ts'
import { buildMech, releaseMechs, SIDE_COLOR } from './mech.ts'

const AIR_Y = 1.7, SCALE = 0.9
type View = { root: THREE.Group; mech: THREE.Group; ring: THREE.Mesh; prev: Vec; cur: Vec; air: boolean; heading: number; aim: number; aimUntil: number }
type Effect = { obj: THREE.Object3D; age: number; life: number; tick: (k: number) => void }
export type ScreenPoint = { x: number; y: number; behind: boolean }

const unitBox = new THREE.BoxGeometry(1, 1, 1), ballGeo = new THREE.IcosahedronGeometry(0.13, 1), ringGeo = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2)
const turn = (from: number, to: number, max: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + Math.max(-max, Math.min(max, d))
}

export class BattleScene {
  readonly canvas: HTMLCanvasElement
  readonly focus = new THREE.Vector3(10, 0, 16)
  distance = 21
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(38, 1, 0.5, 200)
  private views = new Map<number, View>()
  private effects: Effect[] = []
  private fog: CanvasRenderingContext2D
  private fogTexture: THREE.CanvasTexture
  private fogAt = -1
  private clock = 0
  private aimRing: THREE.Mesh
  private ray = new THREE.Raycaster()

  constructor(private host: HTMLElement, private w: World, private side: Side) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    this.renderer.shadowMap.enabled = true
    this.canvas = this.renderer.domElement
    host.prepend(this.canvas)
    this.scene.background = new THREE.Color(0xa9b394)
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8d9a7b, 2.1))
    const sun = new THREE.DirectionalLight(0xfff2d8, 2.3)
    sun.position.set(14, 34, 30); sun.target.position.set(24, 0, 16)
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.001
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 1, far: 80 })
    this.scene.add(sun, sun.target)
    this.terrain()

    const c = document.createElement('canvas')
    c.width = w.map.width * 4; c.height = w.map.height * 4
    this.fog = c.getContext('2d')!
    this.fogTexture = new THREE.CanvasTexture(c)
    const fogPlane = new THREE.Mesh(new THREE.PlaneGeometry(w.map.width, w.map.height).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: this.fogTexture, transparent: true, depthWrite: false }))
    fogPlane.position.set(w.map.width / 2, 0.02, w.map.height / 2); fogPlane.renderOrder = 1
    this.aimRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }))
    this.aimRing.visible = false; this.aimRing.renderOrder = 5
    this.scene.add(fogPlane, this.aimRing)
    this.resize()
  }

  private terrain(): void {
    const { width: W, height: H, blocked, bases } = this.w.map
    const c = document.createElement('canvas'); c.width = W * 16; c.height = H * 16
    const g = c.getContext('2d')!
    g.fillStyle = '#c3c8a4'; g.fillRect(0, 0, c.width, c.height)
    let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 700; i++) {
      g.fillStyle = rnd() < 0.5 ? 'rgba(160,172,128,.28)' : 'rgba(222,220,186,.3)'
      g.beginPath(); g.ellipse(rnd() * c.width, rnd() * c.height, 6 + rnd() * 34, 4 + rnd() * 16, rnd() * 3, 0, 7); g.fill()
    }
    // 세 갈래 길
    g.strokeStyle = 'rgba(226,214,172,.75)'; g.lineWidth = 34; g.lineCap = 'round'; g.lineJoin = 'round'
    for (const lane of [[[4, 16], [12, 8.5], [15, 5], [33, 5], [38, 11], [44, 16]], [[4, 16], [44, 16]], [[4, 16], [10, 21], [15, 27], [33, 27], [36, 23.5], [44, 16]]]) {
      g.beginPath(); lane.forEach(([x, y], i) => (i ? g.lineTo(x * 16, y * 16) : g.moveTo(x * 16, y * 16))); g.stroke()
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex }))
    ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x97a37f }))
    outside.position.set(W / 2, -0.15, H / 2)
    this.scene.add(ground, outside)

    const homes = bases.map((b, i) => ({ b, side: i as Side })).filter(h => hasBase(this.w, h.side))
    const inBase = (x: number, y: number) => homes.some(({ b }) => Math.abs(x + 0.5 - b.x) < BASE_RADIUS && Math.abs(y + 0.5 - b.y) < BASE_RADIUS)
    const rocks: [number, number][] = []
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blocked[y * W + x] && !inBase(x, y)) rocks.push([x, y])
    const mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.56, 0.74, 1, 7), new THREE.MeshLambertMaterial({ flatShading: true }), rocks.length)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color()
    rocks.forEach(([x, y], i) => {
      const h = 0.7 + rnd() * 0.75
      m.compose(new THREE.Vector3(x + 0.5, h / 2, y + 0.5), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 6), new THREE.Vector3(1, h, 1))
      mesh.setMatrixAt(i, m); mesh.setColorAt(i, color.setHex(0x7f8b72).offsetHSL(0, 0, (rnd() - 0.5) * 0.09))
    })
    mesh.castShadow = mesh.receiveShadow = true
    this.scene.add(mesh)

    homes.forEach(({ b, side: i }) => {
      const add = (geo: THREE.BufferGeometry, col: number, x: number, y: number, z: number) => {
        const o = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: col, flatShading: true }))
        o.position.set(b.x + x, y, b.y + z); o.castShadow = o.receiveShadow = true; this.scene.add(o); return o
      }
      const col = SIDE_COLOR[i], dir = i === 0 ? 1 : -1
      add(new THREE.CylinderGeometry(1.95, 2.15, 0.5, 8), 0x55605c, 0, 0.25, 0)
      add(new THREE.BoxGeometry(2.3, 1.2, 2.3), col, 0, 1.1, 0)
      add(new THREE.CylinderGeometry(0.1, 1.55, 0.8, 4).rotateY(Math.PI / 4), 0x2a3330, 0, 2.1, 0)
      add(new THREE.BoxGeometry(0.12, 0.85, 1.1), 0xe9e4d0, dir * 1.16, 0.93, 0)
      add(new THREE.CylinderGeometry(0.17, 0.2, 1.7, 8), 0x55605c, -dir * 0.8, 2.2, -0.7)
      add(new THREE.SphereGeometry(0.2, 8, 6), 0xe0a32e, 0, 2.6, 0)
    })
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
  }

  /** 틱 직전에 불러 보간의 시작점을 남긴다. */
  beforeTick(): void { for (const v of this.views.values()) v.prev = v.cur }

  afterTick(decks: (Build | null)[][]): void {
    const alive = new Set<number>()
    for (const u of this.w.units) {
      alive.add(u.id)
      const v = this.views.get(u.id)
      if (!v) this.addView(u, decks[u.side][u.slot]!)
      else {
        v.cur = { ...u.pos }
        if (Math.hypot(v.cur.x - v.prev.x, v.cur.y - v.prev.y) > 2) v.prev = v.cur // 소환은 순간이동
      }
    }
    for (const [id, v] of this.views) if (!alive.has(id)) { this.scene.remove(v.root); (v.ring.material as THREE.Material).dispose(); this.views.delete(id) }
    for (const e of this.w.events) this.showEvent(e)
  }

  private addView(u: Unit, b: Build): void {
    const root = new THREE.Group(), mech = buildMech(b, u.side)
    mech.scale.setScalar(SCALE * (u.boss ? 1.9 : 1))
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }))
    ring.scale.setScalar(u.boss ? 1.2 : 0.62); ring.position.y = 0.05; ring.visible = false; ring.renderOrder = 2
    root.add(mech, ring); this.scene.add(root)
    const heading = u.side === 0 ? Math.PI / 2 : -Math.PI / 2
    this.views.set(u.id, { root, mech, ring, prev: { ...u.pos }, cur: { ...u.pos }, air: u.stats.air, heading, aim: heading, aimUntil: 0 })
  }

  private effect(obj: THREE.Object3D, life: number, tick: (k: number) => void): void {
    this.scene.add(obj); tick(0); this.effects.push({ obj, age: 0, life, tick })
  }
  private pulse(at: Vec, y: number, radius: number, color: number, life = 0.45): void {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false }), o = new THREE.Mesh(ringGeo, mat)
    o.position.set(at.x, y, at.y); o.renderOrder = 3
    this.effect(o, life, k => { o.scale.setScalar(0.2 + radius * Math.sqrt(k)); mat.opacity = 1 - k })
  }

  private showEvent(e: SimEvent): void {
    const see = (p: Vec) => isVisible(this.w, this.side, p)
    if (e.t === 'death') {
      if (e.side !== this.side && !see(e.pos)) return
      for (let i = 0; i < 6; i++) {
        const mat = new THREE.MeshLambertMaterial({ color: i % 2 ? SIDE_COLOR[e.side] : 0x3a4541, transparent: true }), o = new THREE.Mesh(unitBox, mat)
        const a = i * 1.05 + e.pos.x, y0 = e.air ? AIR_Y : 0.4, size = 0.14 + (i % 3) * 0.05
        this.effect(o, 0.8, k => {
          o.position.set(e.pos.x + Math.cos(a) * k * 1.1, Math.max(0.08, y0 + k * 2.2 - k * k * (3 + y0)), e.pos.y + Math.sin(a) * k * 1.1)
          o.rotation.set(k * 5, k * 4, 0); o.scale.setScalar(size); mat.opacity = Math.min(1, 2.5 * (1 - k))
        })
      }
      this.pulse(e.pos, e.air ? AIR_Y : 0.1, 0.9, 0xfff1c9)
    } else if (e.t === 'skill') {
      if (e.side !== this.side && !see(e.at)) return
      const color = { charge: 0xe0a32e, refund: 0xe0a32e, recall: 0x7fc4ff, root: 0xb18cff }[e.skill]
      this.pulse(e.at, 0.12, e.skill === 'charge' ? 3 : e.skill === 'refund' ? 1.2 : 4, color, 0.8)
    } else {
      const v = e.by === null ? undefined : this.views.get(e.by)
      if (v) { v.aim = Math.atan2(e.to.x - e.from.x, e.to.y - e.from.y); v.aimUntil = this.clock + 1.1 }
      if (!see(e.from) && !see(e.to)) return
      const a = new THREE.Vector3(e.from.x, e.weapon === 'base' ? 2.6 : e.fromAir ? AIR_Y + 0.6 : 1, e.from.y)
      const b = new THREE.Vector3(e.to.x, e.toAir ? AIR_Y + 0.5 : 0.6, e.to.y)
      if (e.weapon === 'mortar' || e.weapon === 'flak') {
        const o = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: e.weapon === 'mortar' ? 0x2a3330 : 0xfff4d6 }))
        const arc = e.weapon === 'mortar' ? 3 : 0.8
        this.effect(o, 0.32, k => { o.position.lerpVectors(a, b, k); o.position.y += Math.sin(k * Math.PI) * arc })
        this.pulse(e.to, e.toAir ? AIR_Y : 0.1, e.splash, e.weapon === 'mortar' ? 0xe0672e : 0xfff4d6, 0.6)
        return
      }
      const heavy = e.weapon === 'sniper', mat = new THREE.MeshBasicMaterial({ color: heavy ? 0xffffff : 0xffe08a, transparent: true, depthWrite: false })
      const o = new THREE.Mesh(unitBox, mat), width = heavy ? 0.1 : e.weapon === 'drill' ? 0.16 : 0.05
      o.position.lerpVectors(a, b, 0.5); o.lookAt(b); o.scale.set(width, width, a.distanceTo(b))
      this.effect(o, heavy ? 0.35 : 0.1, k => { mat.opacity = 1 - k })
    }
  }

  private drawFog(): void {
    const g = this.fog, k = 4, W = g.canvas.width, H = g.canvas.height
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(38,52,46,.5)'; g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'destination-out'
    const hole = (p: Vec, r: number) => {
      const f = g.createRadialGradient(p.x * k, p.y * k, (r - 0.8) * k, p.x * k, p.y * k, r * k)
      f.addColorStop(0, '#000'); f.addColorStop(1, 'transparent')
      g.fillStyle = f; g.beginPath(); g.arc(p.x * k, p.y * k, r * k, 0, 7); g.fill()
    }
    hole(this.w.map.bases[this.side], baseSight(this.w))
    for (const u of this.w.units) if (u.side === this.side) hole(u.pos, u.stats.sight)
    this.fogTexture.needsUpdate = true
  }

  setAim(p: Vec | null, radius: number, ok: boolean): void {
    this.aimRing.visible = !!p
    if (!p) return
    this.aimRing.position.set(p.x, 0.15, p.y); this.aimRing.scale.setScalar(radius)
    ;(this.aimRing.material as THREE.MeshBasicMaterial).color.setHex(ok ? 0xffffff : 0xe08a78)
  }

  render(dt: number, alpha: number, selected: Set<number>): void {
    this.clock += dt
    const { width: W, height: H } = this.w.map
    this.focus.x = Math.max(3, Math.min(W - 3, this.focus.x)); this.focus.z = Math.max(2, Math.min(H - 1, this.focus.z))
    this.camera.position.set(this.focus.x, this.distance * 0.83, this.focus.z + this.distance * 0.6)
    this.camera.lookAt(this.focus); this.camera.updateMatrixWorld()
    if (this.clock - this.fogAt > 0.1) { this.fogAt = this.clock; this.drawFog() }
    for (const u of this.w.units) {
      const v = this.views.get(u.id)
      if (!v) continue
      v.root.visible = u.side === this.side || isVisible(this.w, this.side, u.pos)
      const x = v.prev.x + (v.cur.x - v.prev.x) * alpha, y = v.prev.y + (v.cur.y - v.prev.y) * alpha
      const dx = v.cur.x - v.prev.x, dy = v.cur.y - v.prev.y, moving = Math.hypot(dx, dy) > 0.02
      if (moving) v.heading = turn(v.heading, Math.atan2(dx, dy), dt * 9)
      const lower = v.mech.getObjectByName('lower'), upper = v.mech.getObjectByName('upper')
      const aiming = this.clock < v.aimUntil
      if (!moving && aiming) v.heading = turn(v.heading, v.aim, dt * 6)
      if (lower) lower.rotation.y = v.heading
      if (upper) upper.rotation.y = turn(upper.rotation.y, aiming ? v.aim : v.heading, dt * 12)
      v.root.position.set(x, 0, y)
      v.mech.position.y = v.air ? AIR_Y - 0.3 + Math.sin(this.clock * 2.4 + u.id) * 0.08 : moving ? Math.abs(Math.sin(this.clock * 11 + u.id)) * 0.06 : 0
      const rooted = this.w.time < u.rootedUntil, mat = v.ring.material as THREE.MeshBasicMaterial
      v.ring.visible = rooted || selected.has(u.id)
      mat.color.setHex(rooted ? 0x9a6cf0 : 0xffffff)
    }
    this.effects = this.effects.filter(e => {
      e.age += dt
      if (e.age < e.life) { e.tick(e.age / e.life); return true }
      this.scene.remove(e.obj); ((e.obj as THREE.Mesh).material as THREE.Material).dispose()
      return false
    })
    this.renderer.render(this.scene, this.camera)
  }

  /** 유닛 몸통 가운데의 화면 좌표. dy는 위로 올릴 높이 */
  screenOf(u: Unit, dy = 0): ScreenPoint {
    const p = this.views.get(u.id)?.root.position
    return this.project(p?.x ?? u.pos.x, (u.stats.air ? AIR_Y + 0.2 : 0.6) + dy, p?.z ?? u.pos.y)
  }
  project(x: number, y: number, z: number): ScreenPoint {
    const v = new THREE.Vector3(x, y, z).project(this.camera)
    return { x: ((v.x + 1) / 2) * this.host.clientWidth, y: ((1 - v.y) / 2) * this.host.clientHeight, behind: v.z > 1 }
  }
  groundAt(sx: number, sy: number): Vec | null {
    this.ray.setFromCamera(new THREE.Vector2((sx / this.host.clientWidth) * 2 - 1, 1 - (sy / this.host.clientHeight) * 2), this.camera)
    const p = this.ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
    return p && { x: p.x, y: p.z }
  }

  dispose(): void {
    this.scene.traverse(o => {
      if (o instanceof THREE.DirectionalLight || o instanceof THREE.InstancedMesh) o.dispose()
      const m = o as THREE.Mesh
      if (!m.isMesh || m.name === 'lower' || m.name === 'upper' || m.name === 'model') return // 로봇 모양은 공용 캐시
      if (m.geometry !== ringGeo && m.geometry !== unitBox && m.geometry !== ballGeo) m.geometry.dispose()
      const mat = m.material as THREE.MeshLambertMaterial
      mat.map?.dispose(); mat.dispose()
    })
    releaseMechs()
    for (const g of [unitBox, ballGeo, ringGeo]) g.dispose()
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove()
  }
}
