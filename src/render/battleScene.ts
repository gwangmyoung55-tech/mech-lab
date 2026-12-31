import * as THREE from 'three'
import { aloft } from '../sim/flight.ts'
import { CHEER_REACH, SLAM_REACH } from '../data/baseParts.ts'
import { attachModels } from './models.ts'
import { BaseMotion, hopPose, wreckLevel, cuesBetween, FLY_HEIGHT, TOUCH } from './baseMotion.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRAITS } from '../data/parts.ts'
import type { Build } from '../sim/assembly.ts'
import { explodes, steady, heatOf } from '../sim/combat.ts'
import { reach } from '../sim/legs.ts'
import { HOLD_TIME, PLANT_RADIUS } from '../sim/power.ts'
import { isVisible, secret, spotted } from '../sim/vision.ts'
import { BASE_RADIUS, baseOwner, baseSight, hasBase, sideOf, type Aim, type Side, type SimEvent, type Unit, type Vec, type Who, type World } from '../sim/world.ts'
import { Effects } from './effects.ts'
import { PAINTS, paintsOf } from './paint.ts'
import { baseModel, blocks, hollow, paintGround, plantModel, shaft } from './scenery.ts'
import { Trails } from './trails.ts'
import { AIR_Y, isShared, releaseUnits, UnitView } from './unitView.ts'

type View = { unit: UnitView; ring: THREE.Mesh; dustAt: number; mark: THREE.Mesh; beam: THREE.Mesh | null; /** 지휘 안테나의 도움을 받는 표시 */ cheer?: THREE.Mesh; /** 북소리를 받는 유닛의 발밑 */ drum: THREE.Mesh | null }
/** 이보다 비싼 유닛이 부서지면 화면이 흔들린다. */
const HEAVY = 400
export type ScreenPoint = { x: number; y: number; behind: boolean }

/** 이보다 유닛이 많으면 그림자를 덜 자주 그린다. */
const CROWD = 50
/** 주인 없는 발전소의 빛 */
const DARK = new THREE.Color(0x8d99a3)
const ringGeo = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2)
/** 전령의 표식과 곳간의 광선. 모양과 재질은 모든 유닛이 함께 쓴다. */
/** 네 토막으로 끊긴 북소리 표시 */
const drumGeo = mergeGeometries([0, 1, 2, 3].map(i => new THREE.RingGeometry(0.62, 0.72, 5, 1, (i * Math.PI) / 2, 0.85).rotateX(-Math.PI / 2)))
const drumMat = new THREE.MeshBasicMaterial({ color: 0xffc65c, transparent: true, opacity: 0.8, depthWrite: false })
const markGeo = new THREE.ConeGeometry(0.16, 0.3, 4).rotateX(Math.PI), beamGeo = new THREE.CylinderGeometry(0.05, 0.05, 1, 6, 1, true).rotateX(Math.PI / 2)
/** 바깥을 가리키는 작은 화살 넷 */
const cheerGeo = mergeGeometries([0, 1, 2, 3].map(i => new THREE.CircleGeometry(0.13, 3).rotateX(-Math.PI / 2).translate(0.62, 0, 0).rotateY((i * Math.PI) / 2 + Math.PI / 4)))
const cheerMat = new THREE.MeshBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.85, depthWrite: false })
const markMat = new THREE.MeshBasicMaterial({ color: 0xffc62e }), beamMat = new THREE.MeshBasicMaterial({ color: 0x57e07a, transparent: true, opacity: 0.6, depthWrite: false })

const gap2 = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
export class BattleScene {
  readonly canvas: HTMLCanvasElement
  readonly focus = new THREE.Vector3(10, 0, 16)
  distance = 21
  /** 포탄이 터질 때 알린다(소리용). */
  onBlast: (weapon: string, at: Vec) => void = () => {}
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(38, 1, 0.5, 200)
  private views = new Map<number, View>()
  private fx: Effects
  private bases: THREE.Group[] = []
  /** 기지마다 변신 모습, 화면에 그린 자리, 변신 정도 0–1, 나아가는 세기, 땅을 친 시각, 내릴 자리 표시 */
  private flights: { motion: BaseMotion; at: THREE.Vector2; k: number; push: number; slam: number; pad: THREE.Mesh; /** 굴러간 거리와 세기, 뛰는 길의 길이 */ trip: number; roll: number; leap: number }[] = []
  /** 기지에서 떨어져 구르는 장갑판 */
  /** 방어막을 단 기지를 감싸는 빛 */
  /** 땅에 놓인 지뢰와 놓인 시각 */
  private mines = new Map<number, { o: THREE.Group; at: number }>()
  private cheerAt = 0
  private domes: (THREE.Mesh | null)[] = []
  private plates: { o: THREE.Object3D; v: THREE.Vector3; spin: THREE.Vector3; born: number; lift: number }[] = []
  private lookAt = 0
  private baseHitAt: number[]
  private readonly side: Side
  /** 지휘관마다의 색 번호(PAINTS) */
  readonly paints: number[]
  /** 탈락한 뒤 지켜볼 때 맵 전체를 보여 준다. */
  all = false
  private sun: THREE.DirectionalLight
  private smokeAt = 0
  private dropping: { id: number; unit: UnitView; at: number; spin: number }[] = []
  private fallen: { who: number; at: number; bursts: number }[] = []
  private fullHp: number[]
  private odd = false
  private plants: { glow: THREE.MeshBasicMaterial; edge: THREE.MeshBasicMaterial; fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> }[] = []
  private still = matchMedia('(prefers-reduced-motion: reduce)').matches
  private fog: CanvasRenderingContext2D
  private fogTexture: THREE.CanvasTexture
  private fogAt = -1
  private clock = 0
  private aimRing: THREE.Mesh
  private aimPad: THREE.Mesh | null = null
  private ray = new THREE.Raycaster()

  private readonly trails: Trails
  constructor(private host: HTMLElement, private w: World, private who: Who) {
    this.side = sideOf(w, who); this.paints = paintsOf(w.players.map(p => p.side)); this.baseHitAt = w.players.map(() => -Infinity)
    const home = w.map.bases[who]; this.focus.set(home.x + home.face.x * 6, 0, home.y + home.face.y * 6)
    this.fullHp = w.players.map(p => p.baseHp)
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    this.renderer.shadowMap.enabled = true
    this.canvas = this.renderer.domElement
    host.prepend(this.canvas)
    this.scene.background = new THREE.Color(0x20272e)
    this.scene.add(new THREE.HemisphereLight(0xeaf2fa, 0x6f7a85, 2.2))
    const sun = new THREE.DirectionalLight(0xfff4e4, 2.6)
    sun.position.set(14, 34, 30); sun.target.position.set(24, 0, 16)
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.001
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 24, bottom: -24, near: 1, far: 80 })
    this.scene.add(sun, sun.target); this.sun = sun
    this.terrain()
    this.fx = new Effects(this.scene)
    this.trails = new Trails(this.scene, this.side, from => sideOf(w, from) === this.side)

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
    const { width: W, height: H, blocked, bases, pits } = this.w.map, c = document.createElement('canvas')
    paintGround(c, this.w.map)
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, H).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: tex, alphaTest: pits.length ? 0.5 : 0 }))
    ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true
    const land = new THREE.Shape([[-100, -100], [100, -100], [100, 100], [-100, 100]].map(([x, y]) => new THREE.Vector2(x, y)))
    for (const [x0, y0, x1, y1] of pits) land.holes.push(new THREE.Path([[x0, y0], [x0, y1], [x1, y1], [x1, y0]].map(([x, y]) => new THREE.Vector2(x - W / 2, H / 2 - y))))
    if (pits.length) this.scene.add(shaft(this.w.map))
    const outside = new THREE.Mesh(new THREE.ShapeGeometry(land).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x2b333b }))
    outside.position.set(W / 2, -0.15, H / 2)
    this.scene.add(ground, outside)

    const homes = bases.map((b, who) => ({ b, who })).filter(h => h.who < this.w.players.length && hasBase(this.w, h.who))
    const inBase = (x: number, y: number) => homes.some(({ b }) => Math.abs(x + 0.5 - b.x) < BASE_RADIUS && Math.abs(y + 0.5 - b.y) < BASE_RADIUS)
    const rocks: [number, number][] = []
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (blocked[y * W + x] && !inBase(x, y) && !hollow(this.w.map, x, y)) rocks.push([x, y])
    this.scene.add(blocks(rocks, this.w.map))
    for (const p of this.w.plants) {
      const { root, glow } = plantModel(), edge = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.75, depthWrite: false })
      const ring = new THREE.Mesh(new THREE.RingGeometry(PLANT_RADIUS - 0.12, PLANT_RADIUS, 64).rotateX(-Math.PI / 2), edge), fill = new THREE.Mesh(new THREE.CircleGeometry(PLANT_RADIUS - 0.12, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.22, depthWrite: false }))
      ring.position.y = 0.04; fill.position.y = 0.035; ring.renderOrder = fill.renderOrder = 2; root.add(ring, fill)
      root.position.set(p.at.x, 0, p.at.y); this.scene.add(root); this.plants.push({ glow, edge, fill })
    }
    for (const { b, who } of homes) {
      const base = baseModel(this.paints[who], this.w.players[who].base); base.rotation.y = Math.atan2(-b.face.y, b.face.x); base.position.set(b.x, 0, b.y)
      this.scene.add(base); this.bases.push(base)
      const pad = this.square(PAINTS[this.paints[who]].main)
      const dome = this.w.players[who].kit.barrier ? new THREE.Mesh(new THREE.IcosahedronGeometry(3.3, 2).scale(1, 0.95, 1), new THREE.MeshBasicMaterial({ color: PAINTS[this.paints[who]].main, transparent: true, depthWrite: false })) : null
      if (dome) this.scene.add(dome)
      this.domes.push(dome)
      this.flights.push({ motion: new BaseMotion(base, PAINTS[this.paints[who]].main), at: new THREE.Vector2(b.x, b.y), k: 0, push: 0, slam: -Infinity, pad, trip: 0, roll: 0, leap: 1 })
    }
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.host
    if (!w || !h) return
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix()
  }

  /** 규칙이 한 틱 진행될 때마다 부른다. */
  afterTick(decks: (Build | null)[][]): void {
    const alive = new Set<number>()
    for (const u of this.w.units) {
      alive.add(u.id)
      const v = this.views.get(u.id)
      if (v) { v.unit.sync(u, this.w.time); v.unit.heat = heatOf(this.w, u) } else this.addView(u, u.hive === null ? decks[u.owner][u.slot]! : { leg: '', body: 'drone', weapon: 'drone' })
    }
    for (const e of this.w.events) this.showEvent(e)
    for (const [id, v] of this.views) if (!alive.has(id)) { if (this.w.wrecks.some(f => f.id === id)) { this.drop(id, v.unit); v.ring.visible = false } else this.scene.remove(v.unit.root); if (v.beam) this.scene.remove(v.beam); (v.ring.material as THREE.Material).dispose(); this.views.delete(id) }
  }

  private addView(u: Unit, b: Build): void {
    const unit = new UnitView(b, u.side, u.pos, { size: u.boss ? 1.9 : 1, paint: this.paints[u.owner], ...(u.tail ? { tail: true, heading: this.views.get(u.tail)?.unit.heading } : {}) })
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }))
    ring.scale.setScalar(u.boss ? 1.2 : u.hive === null ? 0.62 : 0.35); ring.position.y = 0.05; ring.visible = false; ring.renderOrder = 2
    const mark = new THREE.Mesh(markGeo, markMat); mark.name = 'model'; mark.visible = false
    unit.root.add(ring, mark); this.scene.add(unit.root)
    this.views.set(u.id, { unit, ring, dustAt: 0, mark, beam: null, drum: null })
    // 막 만든 유닛은 기지 문에서 나온다. 보이지 않는 적 기지의 문은 움직이지 않는다.
    const home = this.w.map.bases[u.owner], base = this.flights[u.owner], p = this.w.players[u.owner]
    if (this.w.time > 0 && u.hive === null && !u.tail && base && !p.out && !aloft(p) && gap2(u.pos, home) < 9 && (u.side === this.side || this.see(u.pos))) {
      const via = base.motion.launch(this.clock)
      if (!this.still) unit.leave(via.map(v => ({ x: v.x, y: v.z })), this.clock)
    }
  }

  private see(p: Vec): boolean { return this.all || isVisible(this.w, this.side, p) }
  /** 그 자리가 보이거나, 그 유닛에 표식이 붙어 있는지 */
  private seeUnit(id: number | null, p: Vec): boolean { return (id !== null && !!this.views.get(id)?.unit.marked && this.views.get(id)!.unit.side !== this.side) || this.see(p) }
  /** 유닛이나 기지에서 맞는 자리. 화면에 보이는 위치를 따른다. */
  private bodyOf(id: number, pos: Vec, air: boolean): THREE.Vector3 {
    if (id < 0) return new THREE.Vector3(pos.x, 1.2, pos.y)
    const v = this.views.get(id)?.unit, p = v?.root.position, k = v?.size ?? 1
    return new THREE.Vector3(p?.x ?? pos.x, 0.75 * k + (AIR_Y - 0.3 * k) * (v?.level(air) ?? +air) + (v?.lift ?? 0), p?.z ?? pos.y)
  }
  private onScreen(at: THREE.Vector3): boolean {
    const p = this.project(at.x, at.y, at.z)
    return !p.behind && p.x > 0 && p.y > 0 && p.x < this.host.clientWidth && p.y < this.host.clientHeight
  }
  private shake(at: THREE.Vector3, power: number): void { if (!this.still && this.onScreen(at)) this.fx.shake = Math.max(this.fx.shake, power) }

  private showEvent(e: SimEvent): void {
    if (e.t === 'shot') this.showShot(e)
    else if (e.t === 'hit') {
      if (e.side !== this.side && !this.seeUnit(e.target, e.to)) return
      const at = this.bodyOf(e.target, e.to, e.air), aim = Math.atan2(e.to.x - e.from.x, e.to.y - e.from.y)
      if (e.target < 0) { // 기지는 크니 쏜 쪽 벽면에 맞은 것으로 그린다
        at.x -= Math.sin(aim) * 1.3; at.z -= Math.cos(aim) * 1.3
        this.baseHitAt[baseOwner(e.target)] = this.clock
      } else {
        at.x -= Math.sin(aim) * 0.25; at.z -= Math.cos(aim) * 0.25
        const unit = this.views.get(e.target)?.unit
        if (!steady(e.weapon)) unit?.hit(e.from, this.clock, !e.bounced)
        if (e.weapon === 'drill' && unit?.size === 1) unit.hold(this.clock)
      }
      if (e.bounced && !steady(e.weapon)) this.fx.bounce(at, aim)
      else if (!explodes(e.weapon)) this.fx.impact(at, aim, e.weapon) // 포탄은 터지는 효과가 따로 있다
      if (e.assist) this.fx.pulse(at, 1, 0xffc65c, 0.35)
    } else if (e.t === 'death') {
      if (e.side !== this.side && !this.seeUnit(e.id, e.pos)) return
      const at = new THREE.Vector3(e.pos.x, e.air ? AIR_Y : 0.5, e.pos.y), boss = (this.views.get(e.id)?.unit.size ?? 1) > 1
      this.fx.explode(at, boss ? 1 : Math.max(0, Math.min(0.75, (e.watt - 150) / 500)), this.tint(e.id, e.side))
      if (boss || e.watt >= HEAVY) this.shake(at, boss ? 0.8 : 0.5)
    } else if (e.t === 'fire') this.fx.burn(new THREE.Vector3(e.pos.x, 0, e.pos.y), e.radius, e.time, () => this.see(e.pos))
    else if (e.t === 'warn') { if (e.side === this.side || this.see(e.pos)) this.fx.warn(new THREE.Vector3(e.pos.x, 0, e.pos.y), e.radius, e.time, e.side === this.side ? 0x6fb0f2 : 0xff5a3c) }
    else if (e.t === 'ward') {
      const unit = this.views.get(e.id)?.unit
      unit?.fire(unit.heading, this.clock)
      if (e.side === this.side || this.seeUnit(e.id, e.pos)) this.fx.pulse(new THREE.Vector3(e.pos.x, 0.15, e.pos.y), e.radius, 0x9fefff, 0.6)
    }
    else if (e.t === 'parry') {
      if (e.side !== this.side && !this.seeUnit(e.id, e.pos) && !this.see(e.at)) return
      this.fx.parry(this.bodyOf(e.id, e.pos, !!this.views.get(e.id)?.unit.air).setY(1.2), e.shell, e.gone, new THREE.Vector3(e.at.x, 1.2, e.at.y))
    }
    else if (e.t === 'leg') this.showLeg(e)
    else if (e.t === 'body') this.showBody(e)
    else if (e.t === 'scrap') {
      if (e.who !== this.who) return
      const unit = this.views.get(e.id)?.unit
      this.fx.scrap(new THREE.Vector3(e.from.x, 0.5, e.from.y), () => this.bodyOf(e.id, e.pos, !!unit?.air))
    }
    else if (e.t === 'mine') { if (e.act === 'boom') { this.fx.explode(new THREE.Vector3(e.pos.x, 0.3, e.pos.y), 0.7, 0xffa53a); this.fx.pulse(new THREE.Vector3(e.pos.x, 0.1, e.pos.y), 1.8, 0xffd08a, 0.35); this.shake(new THREE.Vector3(e.pos.x, 0, e.pos.y), 0.3) } }
    else if (e.t === 'base') { if (e.act === 'slam') this.stomp(e.who) }
    else if (e.t === 'fall') this.fallen.push({ who: e.who, at: this.clock, bursts: 0 })
    else if (e.t === 'plant') { if (e.side !== null) this.fx.pulse(new THREE.Vector3(e.at.x, 0.12, e.at.y), PLANT_RADIUS, new THREE.Color(this.sideTone(e.side)).getHex(), 1) }
    else if (e.t === 'signal') { if (e.side === this.side) this.fx.pulse(new THREE.Vector3(e.at.x, 0.12, e.at.y), 4, e.kind === 'attack' ? 0xff8a5c : 0x7fd8ff, 1.4) }
    else if (e.t === 'skill') {
      if (e.side !== this.side && !this.see(e.at)) return
      const color = { charge: 0xe0a32e, refund: 0xe0a32e, recall: 0x7fc4ff, root: 0xb18cff }[e.skill]
      this.fx.pulse(new THREE.Vector3(e.at.x, 0.12, e.at.y), e.skill === 'charge' ? 3 : e.skill === 'refund' ? 1.2 : 4, color, 0.8)
    }
  }
  /** 발전소와 미니맵에 쓰는 편의 색. 팀이면 첫 지휘관의 색 */
  sideTone(side: Side): string { return PAINTS[this.paints[this.w.players.findIndex(p => p.side === side)]].ui }
  private lightPlants(): void {
    this.w.plants.forEach((p, i) => {
      const { glow, edge, fill } = this.plants[i], k = p.by === null ? 0 : Math.min(1, p.held / HOLD_TIME)
      if (p.side === null) { glow.color.copy(DARK); edge.color.copy(DARK) } else { glow.color.set(this.sideTone(p.side)); edge.color.set(this.sideTone(p.side)) }
      fill.visible = k > 0; if (p.by !== null) { fill.scale.setScalar(Math.max(0.01, k)); fill.material.color.set(this.sideTone(p.by)) }
    })
  }
  /** 그 유닛의 색. 이미 사라졌으면 그 편의 색 */
  private tint(id: number, side: Side): number {
    const unit = this.views.get(id)?.unit ?? this.dropping.find(d => d.id === id)?.unit
    return PAINTS[unit?.tone ?? this.paints[this.w.players.findIndex(p => p.side === side)]].main
  }
  private showBody(e: Extract<SimEvent, { t: 'body' }>): void {
    const unit = this.views.get(e.id)?.unit
    if (e.act === 'guard') unit?.block(e.from, this.clock); else if (e.act === 'thorn') unit?.prick(this.clock); else if (e.act === 'drum') unit?.beat(this.clock)
    if (e.side !== this.side && (!this.seeUnit(e.id, e.pos) || secret(this.w, this.side, e.id))) return
    const at = new THREE.Vector3(e.pos.x, 0.12, e.pos.y)
    if (e.act === 'guard') this.fx.guard(this.bodyOf(e.id, e.pos, !!unit?.air), Math.atan2(e.from.x - e.pos.x, e.from.y - e.pos.y))
    else if (e.act === 'rage') { this.fx.pulse(at, 1, 0xff4a1c, 0.45); this.steam(e.id, e.pos, !!unit?.air, 5) }
    else if (e.act === 'shut') { this.fx.pulse(at, 1.1, 0x9fe0ff, 0.45); this.fx.puff(at, 10); this.shake(at, 0.25) }
    else if (e.act === 'open') this.steam(e.id, e.pos, !!unit?.air, 3)
    else if (e.act === 'thorn') this.fx.spines(this.bodyOf(e.id, e.pos, !!unit?.air), new THREE.Vector3(e.from.x, 0.75, e.from.y))
    else if (e.act === 'crack') { const p = this.bodyOf(e.id, e.pos, !!unit?.air); this.fx.shatter(p) }
    else if (e.act === 'reveal') { this.fx.pulse(at, 1.2, 0xb79cff, 0.5); this.fx.shimmer(this.bodyOf(e.id, e.pos, !!unit?.air)) }
    else if (e.act === 'launch' || e.act === 'fold') this.fx.steam(new THREE.Vector3(e.pos.x, AIR_Y, e.pos.y))
    else if (e.act === 'drum') this.fx.pulse(at, TRAITS.drumReach, 0xffc65c, 0.7, true)
    else if (e.act === 'aim') { if (e.side === this.side) this.fx.pulse(at, 0.8, 0x8fe6ff, 0.45, true) }
    else if (e.act === 'taunt') this.fx.pulse(at, TRAITS.tauntReach, 0xff7a4a, 0.7, true)
    else if (e.act === 'mark') this.fx.pulse(at, 1.1, 0xffc62e, 0.6)
    else { this.fx.explode(at.setY(0.4), 0.15, this.tint(e.id, e.side)); this.fx.puff(at.clone().setY(0.1), 10) }
  }
  /** 몸 위로 김을 뿜는다. */
  private steam(id: number, pos: Vec, air: boolean, n: number): void { for (let i = 0; i < n; i++) { const p = this.bodyOf(id, pos, air); this.fx.steam(p.setY(p.y + 0.4)) } }
  /** 머리 위 표식과, 곳간에서 고치는 유닛까지 이어지는 광선 */
  private showLinks(u: Unit, v: View, dt: number): void {
    if (v.unit.raging && v.unit.root.visible && Math.random() < dt * 5) this.steam(u.id, u.pos, u.stats.air, 1)
    if (u.drummed && !v.drum) { v.drum = new THREE.Mesh(drumGeo, drumMat); v.drum.name = 'model'; v.drum.position.y = 0.06; v.drum.renderOrder = 2; v.unit.root.add(v.drum) }
    if (v.drum) { v.drum.visible = u.drummed; v.drum.rotation.y = this.clock * 0.8; v.drum.scale.setScalar(v.unit.size * (1 + Math.max(0, Math.sin(this.clock * Math.PI * 2)) * 0.1)) }
    if (u.cheered && !v.cheer) { v.cheer = new THREE.Mesh(cheerGeo, cheerMat); v.cheer.name = 'model'; v.cheer.position.y = 0.05; v.cheer.renderOrder = 2; v.unit.root.add(v.cheer) }
    if (v.cheer) { v.cheer.visible = u.cheered > 0; v.cheer.scale.setScalar(v.unit.size) }
    v.mark.visible = v.unit.marked // 내 유닛에 붙었으면 상대가 보고 있다는 뜻이다
    if (v.mark.visible) { v.mark.position.y = AIR_Y * v.unit.level(u.stats.air) + 1.65 * v.unit.size + Math.sin(this.clock * 5) * 0.06; v.mark.rotation.y = this.clock * 3 }
    const t = u.healing === null ? undefined : this.views.get(u.healing)
    if (!t || !v.unit.root.visible || !t.unit.root.visible) { if (v.beam) v.beam.visible = false; return }
    if (!v.beam) { v.beam = new THREE.Mesh(beamGeo, beamMat); v.beam.name = 'model'; v.beam.renderOrder = 3; this.scene.add(v.beam) }
    const a = this.bodyOf(u.id, u.pos, u.stats.air), b = this.bodyOf(u.healing!, u.pos, t.unit.air), k = 1 + Math.sin(this.clock * 14) * 0.3
    v.beam.visible = true
    v.beam.position.copy(a).lerp(b, 0.5); v.beam.lookAt(b); v.beam.scale.set(k, k, Math.max(0.01, a.distanceTo(b)))
    this.fx.mend(b, dt)
  }
  private showLeg(e: Extract<SimEvent, { t: 'leg' }>): void {
    const unit = this.views.get(e.id)?.unit
    if (e.act === 'land') unit?.land(this.clock)
    if (e.side !== this.side && (!this.see(e.pos) || secret(this.w, this.side, e.id))) return
    const at = new THREE.Vector3(e.pos.x, 0.1, e.pos.y)
    if (e.act === 'crash') { this.fx.explode(at.setY(0.4), 0.7, this.tint(e.id, e.side)); this.fx.pulse(at.clone().setY(0.12), TRAITS.crashRadius, 0xe0672e, 0.5); this.shake(at, 0.6) }
    else if (e.act === 'ram') { this.fx.slam(at.setY(0.6), unit?.heading ?? 0); this.shake(at, 0.4) }
    else if (e.act === 'bomb') this.fx.shell(this.bodyOf(e.id, e.pos, true).setY(AIR_Y - 0.2), () => new THREE.Vector3(e.pos.x, 0.1, e.pos.y), 'moth', TRAITS.bombFall, TRAITS.bombRadius)
    else if (e.act === 'boom') return // 폭탄이 땅에 닿을 때 이미 그렸다
    else if (e.act === 'slam') { this.fx.slam(at.setY(0.6), unit?.heading ?? 0); this.shake(at, 0.3) }
    else if (e.act === 'web') this.fx.pulse(at, TRAITS.webReach, e.side === this.side ? 0x8fd0ff : 0xff8f70, 0.35, true)
    else this.fx.puff(at, e.act === 'land' ? 12 : e.act === 'dig' ? 14 : 7)
  }
  /** 격추된 풍뎅이는 연기를 끌며 떨어진다. */
  private drop(id: number, unit: UnitView): void { unit.fall(); this.dropping.push({ id, unit, at: this.clock, spin: Math.random() < 0.5 ? 1 : -1 }); this.views.delete(id) }
  private animateDrops(): void {
    this.dropping = this.dropping.filter(d => {
      const k = (this.clock - d.at) / TRAITS.crashTime, p = d.unit.root.position
      if (k >= 1) { this.scene.remove(d.unit.root); return false }
      d.unit.root.visible = this.see({ x: p.x, y: p.z }) || this.side === d.unit.side
      d.unit.mech.position.y = (AIR_Y - 0.3) * (1 - k * k)
      d.unit.mech.rotation.set(k * 0.9, d.spin * k * 5, d.spin * k * 0.6)
      if (d.unit.root.visible) this.fx.smoulder(new THREE.Vector3(p.x, d.unit.mech.position.y + 0.4, p.z))
      return true
    })
  }

  private showShot(e: Extract<SimEvent, { t: 'shot' }>): void {
    const v = e.by === null ? undefined : this.views.get(e.by), toward = (to: Vec) => Math.atan2(to.x - e.from.x, to.y - e.from.y), aim = toward(e.to)
    v?.unit.fire(aim, this.clock, e.weapon === 'twin' && e.aims[1] ? toward(e.aims[1].to) : aim)
    const from = e.side === this.side || this.seeUnit(e.by, e.from), shown = e.aims.map(a => from || e.side !== this.side || this.seeUnit(a.target, a.to))
    if (!shown.includes(true)) return
    const who = e.by === null ? this.w.map.bases.findIndex(b => b.x === e.from.x && b.y === e.from.y) : -1
    const guns = this.flights[who]?.motion.fire(new THREE.Vector3(e.to.x, 0, e.to.y), this.clock) ?? []
    const points = v ? v.unit.muzzles() : guns.length ? guns : [new THREE.Vector3(e.from.x + Math.sin(aim) * 1.2, 2.2, e.from.y + Math.cos(aim) * 1.2)]
    if (from) {
      if (e.weapon === 'twin' && e.aims[1]) e.aims.forEach((a, i) => this.fx.muzzle([points[i % points.length]], toward(a.to), e.weapon))
      else this.fx.muzzle(points, aim, e.weapon)
      if (v && v.unit.heat > 0.8) this.fx.steam(points[0])
      if (e.weapon === 'hammer') this.shake(points[0], 0.12)
    }
    e.aims.forEach((a, i) => {
      if (!shown[i]) return
      const end = this.bodyOf(a.target, a.to, a.air)
      if (a.flight) return this.showShell(e, a, points[i % points.length], end, e.aims.length > 1 ? (i - 1.5) * 0.9 : 0)
      if (e.weapon === 'hammer' || (e.weapon === 'sniper' && a.target >= 0)) { // 빛줄기와 충격파는 표적을 지나 최대 사거리까지 뻗는다
        const by = this.w.units.find(u => u.id === e.by), range = by ? reach(by) : 0, d = Math.hypot(a.to.x - e.from.x, a.to.y - e.from.y)
        if (range > d) end.add(new THREE.Vector3(Math.sin(aim), 0, Math.cos(aim)).multiplyScalar(range - d))
      }
      for (const p of e.aims.length > 1 ? [points[i % points.length]] : points) this.fx.tracer(p, end, e.weapon, v?.unit.heat)
    })
  }
  /** 탄은 규칙이 정한 표적을 따라간다. 표적을 잃으면 마지막으로 본 자리에 떨어진다. */
  private showShell(e: Extract<SimEvent, { t: 'shot' }>, a: Aim, from: THREE.Vector3, end: THREE.Vector3, side: number): void {
    const shell = this.w.shells.find(s => s.id === a.shell)
    if (e.weapon === 'fist') { // 규칙이 옮기는 주먹을 그대로 따라간다. 안개 속으로 들어가면 보이지 않는다
      if (shell) this.fx.fist(from, () => (this.w.shells.includes(shell) && (e.side === this.side || this.see(shell.pos)) ? new THREE.Vector3(shell.pos.x, from.y, shell.pos.y) : null))
      return
    }
    if (shell?.fixed) end.set(a.to.x, a.target < 0 ? 1 : 0.15, a.to.y)
    const target = () => {
      if (shell?.fixed) return end
      const id = shell?.target ?? 0
      if (id < 0 || this.views.has(id)) end.copy(this.bodyOf(id, a.to, a.air))
      return end
    }
    this.fx.shell(from, target, e.weapon, a.flight, e.splash, at => { this.onBlast(e.weapon, { x: at.x, y: at.z }); if (e.weapon === 'mortar') this.shake(at, 0.35); else if (e.weapon === 'siege') this.shake(at, 0.8) }, side, a.shell)
  }

  /** 기지의 떨림과 연기, 무너지는 연출 */
  /** 기지가 차지할 네 칸 네모 */
  private square(color: number): THREE.Mesh {
    const m = new THREE.Mesh(new THREE.RingGeometry(BASE_RADIUS * Math.SQRT2 * 0.93, BASE_RADIUS * Math.SQRT2, 4, 1, Math.PI / 4).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthTest: false }))
    m.visible = false; m.renderOrder = 5; this.scene.add(m)
    return m
  }
  /** 기지가 떠 있는 높이 */
  baseLift(who: number): number { return this.flights[who]?.motion.body.position.y ?? 0 }
  /** 규칙이 정한 변신 단계를 부드럽게 그린다. */
  private flyBase(i: number, dt: number): void {
    const v = this.flights[i], p = this.w.players[i], b = this.w.map.bases[i], f = p.flight, g = this.bases[i]
    if (!v || dt <= 0) return
    const ease = 1 - Math.exp(-dt * 16), took = f ? this.w.time - f.since : 0
    const wasX = v.at.x, wasY = v.at.y, { way } = p.kit, gone = way === 'leap' && !!f && !p.out
    v.at.x += (b.x - v.at.x) * ease; v.at.y += (b.y - v.at.y) * ease
    if (way === 'roll') { const d = Math.hypot(v.at.x - wasX, v.at.y - wasY); v.trip += d; v.roll += ((f && !p.out ? 1 : 0) - v.roll) * ease; if (f && d > 0 && Math.random() < dt * 14 && (p.side === this.side || this.all || this.see(b))) this.fx.dust(new THREE.Vector3(v.at.x - b.face.x * 1.9 + (Math.random() - 0.5) * 3.4 * Math.abs(b.face.y), 0.12, v.at.y - b.face.y * 1.9 + (Math.random() - 0.5) * 3.4 * Math.abs(b.face.x))) }
    if (gone && f.phase === 'rise') v.leap = Math.max(0.1, gap2(b, f.to))
    if (!p.out) {
      const goal = !f || way !== 'fly' ? 0 : f.phase === 'rise' ? Math.min(1, took / p.kit.rise) : f.phase === 'fly' ? 1 : Math.max(0, 1 - took / p.kit.land)
      const before = v.k
      v.k = Math.abs(goal - v.k) < 0.002 ? goal : v.k + (goal - v.k) * ease
      v.push += ((f?.phase === 'fly' && gap2(b, f.to) > 1.5 ? 1 : 0) - v.push) * (1 - Math.exp(-dt * 2.5))
      const turn = Math.atan2(Math.sin(Math.atan2(-b.face.y, b.face.x) - g.rotation.y), Math.cos(Math.atan2(-b.face.y, b.face.x) - g.rotation.y))
      const most = dt * (way === 'roll' ? 1 : way === 'leap' ? 3 : 1.7)
      if (v.k > 0 || way !== 'fly') g.rotation.y += Math.max(-most, Math.min(most, turn))
      if (before !== v.k && (p.side === this.side || this.all || this.see(b))) this.baseEffects(i, v.motion, before, v.k, dt)
      if (before > TOUCH && v.k <= TOUCH) v.slam = this.clock
    }
    const hit = this.clock - v.slam
    v.motion.pose(v.k, this.still ? 0 : this.clock, { dt, clock: this.clock, push: v.push, trip: v.trip, roll: v.roll, hop: gone && f.phase !== 'roll' ? hopPose(f.phase, took, p.kit.rise, p.kit.land, 1 - gap2(b, f.to) / v.leap) : undefined, landing: f?.phase === 'land', jolt: hit < 1 ? Math.exp(-hit * 7) * Math.cos(hit * 16) : 0 })
    v.pad.visible = !!f && f.phase !== 'land' && (p.side === this.side || this.all)
    if (f) v.pad.position.set(f.to.x, 0.12, f.to.y)
  }
  /** 뛰어내린 기지가 땅을 치는 순간 */
  private stomp(who: number): void {
    const v = this.flights[who], b = this.w.map.bases[who]
    if (!v) return
    v.slam = this.clock
    if (!(this.w.players[who].side === this.side || this.all || this.see(b))) return
    const at = new THREE.Vector3(b.x, 0.1, b.y)
    this.fx.pulse(at, SLAM_REACH, 0xffd9a0, 0.5); this.fx.pulse(at, SLAM_REACH * 0.7, 0xfff1c9, 0.3); this.shake(at, 1)
    for (let i = 0; i < 60; i++) this.fx.downwash(at, 2)
  }
  /** 지뢰, 지휘 안테나의 물결, 수리 드론 */
  private serveBases(dt: number): void {
    for (const m of this.w.mines) {
      let v = this.mines.get(m.id)
      if (!v) {
        v = { o: new THREE.Group(), at: this.clock }
        attachModels(v.o, [{ id: 'minelayer', at: [0, 0, 0], piece: 'mine' }], PAINTS[this.paints[m.from]].main)
        v.o.position.set(m.pos.x, 0, m.pos.y); v.o.rotation.y = m.id; this.scene.add(v.o); this.mines.set(m.id, v)
      }
      v.o.visible = this.all || this.w.players[m.from].side === this.side || this.see(m.pos)
      v.o.position.y = Math.max(0, 1.2 - ((this.clock - v.at) * 3) ** 2)
    }
    if (this.mines.size > this.w.mines.length) for (const [id, v] of this.mines) if (!this.w.mines.some(m => m.id === id)) { this.scene.remove(v.o); this.mines.delete(id) }
    const beat = this.clock > this.cheerAt
    if (beat) this.cheerAt = this.clock + 3
    this.w.players.forEach((p, i) => {
      if (beat && p.kit.cheer && !p.out && !aloft(p) && !this.still && (p.side === this.side || this.all)) this.fx.pulse(new THREE.Vector3(this.flights[i].at.x, 0.1, this.flights[i].at.y), CHEER_REACH, 0x7fd8ff, 1.3, true)
      for (let n = 0; n < p.kit.drones; n++) {
        const id = p.out ? undefined : p.mending[n], t = id === undefined ? undefined : this.views.get(id), u = this.w.units.find(x => x.id === id), to = t && u ? this.bodyOf(u.id, u.pos, t.unit.air) : null
        const at = this.flights[i].motion.drone(n, to && to.clone().add(new THREE.Vector3(n ? 0.7 : -0.7, 1.3, 0.3)), dt, this.clock)
        if (at && to && at.distanceTo(to) < 2.2 && (p.side === this.side || this.all || this.see({ x: to.x, y: to.z }))) this.fx.mend(to, dt * 1.6)
      }
    })
  }
  private animateBases(dt: number): void {
    this.serveBases(dt)
    const smoking = this.clock > this.smokeAt
    if (smoking) this.smokeAt = this.clock + 0.16
    // 포탑은 사거리에 들어오려는 가장 가까운 적을 미리 겨눈다
    if (this.clock > this.lookAt) {
      this.lookAt = this.clock + 0.15
      this.flights.forEach((v, i) => {
        const p = this.w.players[i], b = this.w.map.bases[i]
        let best: Unit | null = null, bd = p.out || aloft(p) ? 0 : p.kit.gun.range + BASE_RADIUS + 3
        for (const u of this.w.units) if (u.side !== p.side && gap2(u.pos, b) < bd && isVisible(this.w, p.side, u.pos) && (u.side === this.side || this.see(u.pos))) { best = u; bd = gap2(u.pos, b) }
        v.motion.aim(best && new THREE.Vector3(best.pos.x, 0, best.pos.y))
      })
    }
    this.domes.forEach((o, i) => {
      if (!o) return
      const p = this.w.players[i], left = p.barrier / p.kit.barrier, since = this.clock - this.baseHitAt[i], m = o.material as THREE.MeshBasicMaterial
      o.visible = left > 0 && !p.out && (p.side === this.side || this.all || this.see(this.w.map.bases[i]))
      o.position.set(this.flights[i].at.x, this.baseLift(i), this.flights[i].at.y)
      m.opacity = 0.05 + 0.09 * left + (since < 0.25 ? (1 - since / 0.25) * 0.3 : 0)
    })
    this.bases.forEach((g, i) => {
      this.shed(i)
      this.flyBase(i, dt)
      const p = { x: this.flights[i].at.x, y: this.flights[i].at.y }, since = this.clock - this.baseHitAt[i], k = since < 0.18 ? (1 - since / 0.18) * 0.05 : 0
      g.position.set(p.x + Math.sin(this.clock * 90) * k, g.position.y, p.y + Math.cos(this.clock * 77) * k)
      if (smoking && this.w.players[i].baseHp < this.fullHp[i] / 2 && (this.w.players[i].side === this.side || this.see(p))) this.fx.smoulder(new THREE.Vector3(p.x + 0.5, 2.4 + this.baseLift(i), p.y - 0.4))
    })
    for (const f of this.fallen) this.collapse(f)
    this.plates = this.plates.filter(p => {
      const age = this.clock - p.born
      if (age > 7) { this.scene.remove(p.o); return false }
      if (age > 5.5) p.o.position.y -= dt * 0.5 // 땅에 묻히듯 사라진다
      else if (p.o.position.y > p.lift || p.v.y > 0) {
        p.v.y -= 14 * dt; p.o.position.addScaledVector(p.v, dt)
        p.o.rotation.x += p.spin.x * dt; p.o.rotation.z += p.spin.z * dt
        if (p.o.position.y <= p.lift) { p.o.position.y = p.lift; this.fx.dust(p.o.position.clone().setY(0.1)); p.v.set(p.v.x * 0.35, p.v.y < -3 ? -p.v.y * 0.25 : 0, p.v.z * 0.35); p.spin.multiplyScalar(0.3) }
      }
      return true
    })
  }
  /** 체력에 맞춰 장갑판을 떨어뜨린다. */
  private shed(i: number): void {
    const v = this.flights[i], p = this.w.players[i], g = this.bases[i]
    if (p.out) return
    const off = v.motion.wreck(wreckLevel(p.baseHp / this.fullHp[i]))
    if (this.still || !(p.side === this.side || this.see(this.w.map.bases[i]))) return
    for (const o of off) {
      const out = o.position.clone().sub(g.position).setY(0).normalize()
      this.fx.explode(o.position, 0.3, PAINTS[this.paints[i]].main); this.shake(o.position, 0.35)
      this.scene.add(o)
      this.plates.push({ o, v: out.multiplyScalar(2.6).setY(3.4), spin: new THREE.Vector3(3.2, 0, -2.4), born: this.clock, lift: 0.22 })
    }
  }
  /** 변신 k가 from에서 to로 가는 동안의 불꽃, 먼지, 흔들림 */
  baseEffects(who: number, m: BaseMotion, from: number, to: number, dt: number): void {
    const g = this.bases[who]
    m.body.updateWorldMatrix(true, false)
    const world = (p: [number, number, number]) => m.body.localToWorld(new THREE.Vector3(...p))
    for (const c of cuesBetween(from, to)) {
      if (c.kind === 'slam') {
        const at = g.position.clone().setY(0.1)
        this.fx.pulse(at, 5.5, 0xd8cdb4, 0.6); this.fx.pulse(at, 3.4, 0xfff1c9, 0.35); this.shake(at, 0.8)
        for (let i = 0; i < 44; i++) this.fx.downwash(at, 1.5)
      } else if (c.kind === 'blast') {
        for (let i = 0; i < 20; i++) this.fx.downwash(g.position.clone().setY(0.1), 1.1)
        this.fx.pulse(g.position.clone().setY(0.1), 4, 0xd8cdb4, 0.6); this.shake(g.position, 0.3)
      } else { for (const p of c.at) this.fx.latch(world(p)); this.shake(g.position, 0.12) }
    }
    // 낮게 떠 있는 동안 분사가 먼지를 민다
    const low = 1 - m.body.position.y / FLY_HEIGHT
    if (to > 0.2 && to < 0.8) for (let n = dt * 70 * low + Math.random(); n >= 1; n--) this.fx.downwash(g.position.clone().setY(0.1), 0.7 + low * 0.4)
  }
  private collapse(f: { who: number; at: number; bursts: number }): void {
    const p = this.w.map.bases[f.who], t = this.clock - f.at
    if (f.bursts < 5 && t > f.bursts * 0.2) { // 작은 폭발이 이어지다 크게 터진다
      const a = f.bursts * 2.4, at = new THREE.Vector3(p.x + Math.sin(a) * 1.1, 1 + (f.bursts % 3) * 0.6, p.y + Math.cos(a) * 1.1)
      this.fx.explode(at, 0.35, PAINTS[this.paints[f.who]].main); this.shake(at, 0.4); f.bursts++
    } else if (f.bursts === 5 && t > 1) {
      const at = new THREE.Vector3(p.x, 1.2, p.y)
      this.fx.explode(at, 1, PAINTS[this.paints[f.who]].main); this.fx.explode(at, 1, 0x55605c)
      this.fx.pulse(at.clone().setY(0.15), 7, 0xfff1c9, 0.8); this.shake(at, 1); f.bursts++
    }
    if (f.bursts > 5) this.bases[f.who].position.y = Math.max(-1.7 - this.baseLift(f.who), -(t - 1) * 6) // 날다가 부서지면 떨어진다
  }

  private drawFog(): void {
    const g = this.fog, k = 4, W = g.canvas.width, H = g.canvas.height
    g.globalCompositeOperation = 'source-over'
    g.clearRect(0, 0, W, H); g.fillStyle = 'rgba(8,13,20,.55)'; g.fillRect(0, 0, W, H)
    g.globalCompositeOperation = 'destination-out'
    const hole = (p: Vec, r: number) => {
      const f = g.createRadialGradient(p.x * k, p.y * k, (r - 0.8) * k, p.x * k, p.y * k, r * k)
      f.addColorStop(0, '#000'); f.addColorStop(1, 'transparent')
      g.fillStyle = f; g.beginPath(); g.arc(p.x * k, p.y * k, r * k, 0, 7); g.fill()
    }
    if (this.all) return void (this.fogTexture.needsUpdate = true, g.globalCompositeOperation = 'source-over', g.clearRect(0, 0, W, H))
    this.w.players.forEach((p, i) => { if (p.side === this.side && (!p.out || this.w.winner !== null)) hole(this.w.map.bases[i], baseSight(this.w, i)) })
    for (const u of this.w.units) if (u.side === this.side) hole(u.pos, u.stats.sight)
    this.fogTexture.needsUpdate = true
  }

  /** 기지를 내릴 자리를 고르는 네모 */
  setPad(p: Vec | null, ok: boolean): void {
    this.aimPad ??= this.square(0xffffff)
    this.aimPad.visible = !!p
    if (p) { this.aimPad.position.set(p.x, 0.15, p.y); (this.aimPad.material as THREE.MeshBasicMaterial).color.setHex(ok ? 0x9ff0b0 : 0xff7d68) }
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
    if (W > 48) { // 큰 맵에서는 그림자를 보는 곳 둘레에만 만든다. 자리를 두 칸씩 끊어 옮겨야 그림자 가장자리가 떨리지 않는다.
      const x = Math.round(this.focus.x / 2) * 2, z = Math.round(this.focus.z / 2) * 2
      this.sun.position.set(x - 10, 34, z + 14); this.sun.target.position.set(x, 0, z)
    }
    if (this.clock - this.fogAt > 0.1) { this.fogAt = this.clock; this.drawFog() }
    if (this.plants.length) this.lightPlants()
    for (const u of this.w.units) {
      const v = this.views.get(u.id)
      if (!v) continue
      v.unit.root.visible = this.all || u.side === this.side || spotted(this.w, this.side, u)
      v.unit.update(dt, alpha, this.clock); v.unit.showAils(this.fx, dt, this.clock)
      if (v.unit.root.visible && v.unit.held(this.clock)) this.fx.grind(new THREE.Vector3(v.unit.root.position.x, 0.75, v.unit.root.position.z), dt)
      if ((v.unit.build.leg === 'track' || v.unit.build.leg === 'wheel') && !u.turretUntil && v.unit.stride > 0.4 && v.unit.root.visible && this.clock > v.dustAt) {
        v.dustAt = this.clock + (v.unit.rushing ? 0.02 : 0.09)
        const p = v.unit.root.position, h = v.unit.heading, s = Math.random() < 0.5 ? 0.32 : -0.32
        this.fx.dust(new THREE.Vector3(p.x - Math.sin(h) * 0.4 + Math.cos(h) * s, 0.1, p.z - Math.cos(h) * 0.4 - Math.sin(h) * s))
      }
      const rooted = this.w.time < u.rootedUntil, mat = v.ring.material as THREE.MeshBasicMaterial
      v.ring.visible = rooted || selected.has(u.id)
      mat.color.setHex(rooted ? 0x9a6cf0 : 0xffffff)
    }
    for (const u of this.w.units) { const v = this.views.get(u.id); if (v) this.showLinks(u, v, dt) }
    this.trails.draw(this.w.trails, this.w.time, p => this.see(p))
    this.animateDrops()
    this.animateBases(dt)
    this.fx.update(dt)
    if (this.fx.shake > 0) {
      const k = this.fx.shake ** 2 * 0.35
      this.camera.position.x += Math.sin(this.clock * 71) * k; this.camera.position.y += Math.sin(this.clock * 93) * k
      this.camera.updateMatrixWorld()
    }
    // 유닛이 아주 많으면 그림자는 한 장 걸러 새로 그린다. 그리는 일의 절반이 그림자다.
    const { shadowMap } = this.renderer
    shadowMap.autoUpdate = this.w.units.length < CROWD
    if (!shadowMap.autoUpdate) shadowMap.needsUpdate = (this.odd = !this.odd)
    this.renderer.render(this.scene, this.camera)
  }

  /** 유닛 몸통 가운데의 화면 좌표. dy는 위로 올릴 높이 */
  screenOf(u: Unit, dy = 0): ScreenPoint {
    const v = this.views.get(u.id)?.unit, p = v?.root.position
    return this.project(p?.x ?? u.pos.x, 0.6 + (AIR_Y - 0.4) * (v?.level(u.stats.air) ?? +u.stats.air) + dy, p?.z ?? u.pos.y)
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
    this.fx.dispose()
    this.scene.traverse(o => {
      if (o instanceof THREE.DirectionalLight || o instanceof THREE.InstancedMesh) o.dispose()
      const m = o as THREE.Mesh
      if (!m.isMesh || isShared(m.material) || m.name === 'model') return // 로봇 모양은 공용 캐시
      if (m.geometry !== ringGeo) m.geometry.dispose()
      const mat = m.material as THREE.MeshLambertMaterial
      mat.map?.dispose(); mat.dispose()
    })
    releaseUnits(); for (const x of [ringGeo, markGeo, beamGeo, drumGeo, cheerGeo, cheerMat, markMat, beamMat, drumMat]) x.dispose()
    this.renderer.dispose(); this.renderer.forceContextLoss(); this.canvas.remove()
  }
}
