import * as THREE from 'three'
import { LEGS, TRAITS } from '../data/parts.ts'
import type { Build } from '../sim/assembly.ts'
import type { Side, Unit, Vec } from '../sim/world.ts'
import type { Ail, Effects } from './effects.ts'
import { buildMech, LIT_MATERIAL, MECH_MATERIAL, releaseMechs, TWIN } from './mech.ts'
import { drive, follow, kick, MAX_LAG, poseMech, PUSH, type Follow, type Motion } from './motion.ts'

export const AIR_Y = 1.7
const SCALE = 0.9, FLASH = 0.1, /** 집중 공격을 받아도 편 색이 보이도록 번쩍임 사이를 띄운다. */ FLASH_GAP = 0.32, NUDGE = 0.12, NUDGE_TIME = 0.22, /** 드러날 때 일렁이는 시간 */ SHIMMER = 0.4
const FLASH_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xffffff })
/** 달아오른 총열. 뒤로 갈수록 뜨겁다. */
const HOT_MATERIALS = [0.3, 0.65, 1].map(k => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, emissive: 0xff4a14, emissiveIntensity: k }))
/** 방패 몸통 앞의 반투명 방패. 평소와, 막은 순간 */
const GUARD_MATERIALS = [0.16, 0.62].map(opacity => new THREE.MeshBasicMaterial({ color: 0x9fe0ff, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }))
const GUARD = new THREE.CylinderGeometry(0.85, 0.85, 1.05, 14, 1, true, -Math.PI / 3, (Math.PI * 2) / 3)
const GUARD_TIME = 0.3, FALL = AIR_Y - 0.3
/** 항아리의 보호막. 항아리 모양으로 몸을 감싼다. */
const POT = new THREE.LatheGeometry([[0.5, 0.05], [0.72, 0.35], [0.78, 0.7], [0.68, 1.05], [0.44, 1.3], [0.34, 1.42], [0.42, 1.5]].map(([x, y]) => new THREE.Vector2(x, y)), 14)
const POT_MATERIALS = [0.1, 0.36].map(opacity => new THREE.MeshBasicMaterial({ color: 0x8fe9ff, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }))
/** 방벽탑이 씌운 보호막 */
const WARD_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x8fe9ff, transparent: true, opacity: 0.2, depthWrite: false }), WARD_EDGE = new THREE.MeshBasicMaterial({ color: 0xc9f6ff, transparent: true, opacity: 0.18, wireframe: true, depthWrite: false })
const WARD = new THREE.IcosahedronGeometry(0.86, 1)
/** 숨은 도깨비를 비치게 그리는 재질. 제 재질마다 하나씩 만들어 둔다. */
const VEILED = new Map<THREE.Material, THREE.Material>()
const veilOf = (m: THREE.Material): THREE.Material => {
  let v = VEILED.get(m)
  if (!v) { v = m.clone(); v.transparent = true; v.opacity = 0.34; v.depthWrite = false; VEILED.set(m, v); SHARED.add(v) }
  return v
}
const SHARED = new Set<unknown>([WARD_MATERIAL, WARD_EDGE, MECH_MATERIAL, LIT_MATERIAL, FLASH_MATERIAL, ...HOT_MATERIALS, ...GUARD_MATERIALS, ...POT_MATERIALS])
/** 유닛 모양에 함께 쓰는 재질인지. 화면을 닫을 때 지우면 안 된다. */
export const isShared = (m: THREE.Material | THREE.Material[]): boolean => SHARED.has(m)

/** 화면을 닫을 때 공용 자원을 놓아준다. 다시 그리면 알아서 올라간다. */
export const releaseUnits = (): void => { for (const v of VEILED.values()) { v.dispose(); SHARED.delete(v) } VEILED.clear(); releaseMechs(); FLASH_MATERIAL.dispose(); GUARD.dispose(); POT.dispose(); WARD.dispose(); for (const m of [WARD_MATERIAL, WARD_EDGE, ...HOT_MATERIALS, ...GUARD_MATERIALS, ...POT_MATERIALS]) m.dispose() }

const between = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from))
export const turn = (from: number, to: number, max: number): number => {
  const d = between(from, to)
  return from + Math.max(-max, Math.min(max, d))
}

/** 바위(높이 1.5칸)를 넉넉히 넘는다. */
const HOP_HEIGHT = 2.3
const near = (v: number): number => (Math.abs(v) < 1e-3 ? 0 : v)

/** 달아오를 총열인지. 그림이 있거나 스스로 빛나는 모델은 제 재질을 지킨다. */
const heats = (o: THREE.Mesh, own: THREE.Material): boolean => own === MECH_MATERIAL ? o.name.startsWith('gun') : !!o.parent?.name.startsWith('gun') && own.vertexColors && !own.userData.glows && !(own as THREE.MeshLambertMaterial).map

/** 기지 문에서 앞마당까지 나오는 시간(초) */
const EXIT_TIME = 0.9
/** 로봇 하나의 화면 모습. 규칙 위치를 부드럽게 따라가고 걸음, 반동, 피격을 더한다. */
export class UnitView {
  readonly root = new THREE.Group()
  readonly mech: THREE.Group
  readonly air: boolean
  heading: number
  private readonly pace: number
  /** 숨어 있는 도깨비와, 드러난 시각 */
  veil = false
  private shownAt = -Infinity
  /** 지금 걷는 정도 0–1 */
  get stride(): number { return this.motion.stride }
  private prev: Vec
  private cur: Vec
  private at: Follow
  private motion: Motion = { walk: 0, stride: 0, lean: 0, sinceShot: Infinity, shots: 0 }
  private slow = 0
  private aim: number
  private firedAt = -Infinity
  private hitAt = -Infinity
  private flashAt = -Infinity
  private push: Vec = { x: 0, y: 0 }
  private look = 0
  private heldAt = -Infinity
  /** 두 포신(+x쪽, −x쪽)이 겨눈 각도 */
  private spread: [number, number] = [0, 0]
  /** 총열이 달아오른 정도 0–1 */
  heat = 0
  /** 뛰어오른 높이(칸) */
  lift = 0
  private hop: [number, number] = [0, 0]
  private stance = { dug: 0, rush: 0, backing: false }
  private mood = { shut: 0, rage: 0, fuel: 1 }
  private landedAt = -Infinity
  private guard: THREE.Mesh | null = null
  private guardAt = -Infinity
  private guardAim = 0
  /** 포탑이 된 뒤 지난 시간(초). 아직이면 −1 */
  private turret = -1
  private pot: THREE.Mesh | null = null
  /** 항아리 보호막이 남은 정도 0–1 */
  private jar = 0
  private jarAt = -Infinity
  private jarHit = false
  private prickAt = -Infinity
  private beatAt = -Infinity
  /** 북소리를 받아 빨리 쏘는지 */
  drummed = false
  /** 전령의 표식이 붙어 있는지 */
  marked = false
  /** 무기에 맞아 걸린 상태 */
  ails: Ail[] = []
  /** 남은 보호막 0–1 */
  ward = 0
  private bubble: THREE.Group | null = null
  private readonly scale: number
  private goal = 1
  /** 떠 있는 정도 0–1. 매미만 오르내린다 */
  private alt = 1

  /** 도마뱀이 두고 간 꼬리인지 */
  readonly loose: boolean
  /** 보통 유닛의 몇 배 크기인지. 버티기의 큰 유닛에 쓴다. */
  readonly size: number

  /** 색 번호(PAINTS) */
  readonly tone: number
  constructor(readonly build: Build, readonly side: Side, pos: Vec, { size = 1, tail = false, heading = side === 0 ? Math.PI / 2 : -Math.PI / 2, paint = side } = {}) {
    this.tone = paint
    this.size = size
    this.mech = buildMech(tail ? { leg: build.leg } : build, paint)
    this.loose = tail
    if (tail) for (const p of this.mech.getObjectByName('lower')!.children) p.visible = p.name === 'tail'
    this.scale = SCALE * size * (build.body === 'sentry' ? TWIN : 1)
    this.mech.scale.setScalar(this.scale)
    this.root.add(this.mech)
    if (build.body === 'shield' && !tail) {
      this.guard = new THREE.Mesh(GUARD, GUARD_MATERIALS[0])
      this.guard.name = 'model'; this.guard.position.y = 0.75 * size; this.guard.scale.setScalar(size); this.guard.renderOrder = 2
      this.root.add(this.guard)
    }
    if (build.body === 'jar') {
      this.pot = new THREE.Mesh(POT, POT_MATERIALS[0])
      this.pot.name = 'model'; this.pot.renderOrder = 3; this.pot.visible = false
      const at = new THREE.Group(); at.name = 'pot'; at.visible = false; at.add(this.pot); this.root.add(at)
    }
    this.air = LEGS[build.leg]?.air ?? build.body === 'drone'
    this.pace = (LEGS[build.leg]?.speed ?? TRAITS.droneSpeed) / 25
    this.heading = this.aim = heading
    this.alt = this.goal = +this.air
    const upper = this.mech.getObjectByName('upper')
    if (upper) upper.rotation.y = heading
    this.prev = this.cur = { ...pos }
    this.at = { ...pos, vx: 0, vy: 0 }
  }

  /** 규칙이 한 틱 진행된 뒤의 위치를 받는다. 2칸 넘게 움직였으면 소환된 것이라 바로 옮긴다. */
  tick(pos: Vec): void {
    this.prev = this.cur
    this.cur = { ...pos }
    if (Math.hypot(pos.x - this.prev.x, pos.y - this.prev.y) > 2) { this.prev = this.cur; this.at = { ...pos, vx: 0, vy: 0 } }
  }
  /** 규칙의 유닛 상태를 받는다: 위치와 뛰기, 박히기, 돌진 */
  sync(u: Unit, time: number): void {
    this.tick(u.pos)
    if (u.shed && !this.loose) { const t = this.mech.getObjectByName('tail'); if (t) t.visible = false }
    this.turret = u.turretUntil && !this.loose ? TRAITS.turretTime - (u.turretUntil - time) : -1
    this.marked = time < u.markedUntil
    if (u.leg === 'cicada') this.goal = u.perched && !u.riseAt ? 0 : 1
    this.ward = u.ward / TRAITS.ward
    this.drummed = u.drummed
    this.veil = u.veil
    if (u.stats.shield) { const k = u.jar / u.stats.shield; if (k < this.jar - 1e-6) this.jarHit = true; this.jar = k }
    this.ails = ([['stun', u.stunnedUntil], ['chill', u.chilledUntil], ['jam', u.jammedUntil], ['scorch', u.scorch?.until ?? 0]] as const).flatMap(([k, until]) => (time < until ? [k] : []))
    this.hop = [this.hop[1], u.hop ? Math.min(1, Math.max(0, (time - u.hop.at) / TRAITS.hopTime)) : this.hop[1] > 0 && this.hop[1] < 1 ? 1 : 0]
    if (this.hop[0] === 1 && this.hop[1] === 0) this.hop[0] = 0
    this.mood = { shut: time < u.shutUntil - 1e-9 ? 1 : 0, rage: u.raging ? 1 : 0, fuel: Math.max(0, Math.min(1, u.hp / u.stats.hp)) }
    this.stance = { dug: u.dug ? 1 : 0, rush: u.dash ? (time < u.dash.go ? -1 : 1) : 0, backing: !!u.sway || !!u.knock || (!!u.orbit && time - u.orbit.seen < 0.1) }
  }
  /** 그려진 높이 0–1. air는 규칙에서 공중인지. 매미는 내려앉는 중이면 그 사이 */
  level(air: boolean): number { return this.build.leg === 'cicada' && this.turret < 0 ? this.alt : +air }
  get raging(): boolean { return this.mood.rage > 0 }
  get rushing(): boolean { return this.stance.rush > 0 }
  /** 땅에 내린 순간 */
  land(clock: number): void { this.landedAt = clock }
  /** other는 쌍발포의 남은 포가 겨눈 방향. 그쪽에 가까운 포신이 돌아가 서로 엇갈리지 않는다. */
  fire(aim: number, clock: number, other = aim): void {
    const d = between(aim, other)
    this.spread = d > 0 ? [d, 0] : [0, d]
    this.aim = aim; this.firedAt = clock; this.motion.shots++
  }
  /** 걸린 상태를 그린다. */
  showAils(fx: Effects, dt: number, clock: number): void {
    if (this.ails.length && this.root.visible) for (const k of this.ails) fx.ail(k, this.root.position.clone().setY(this.air ? (AIR_Y - 0.3) * this.alt : this.lift), this.size, dt, clock)
  }
  /** 떨어지기 시작하면 방패를 끈다. */
  fall(): void { this.ward = this.jar = 0; if (this.pot) this.pot.parent!.visible = false; if (this.bubble) this.bubble.visible = false; if (this.guard) this.guard.visible = false }
  /** 방패로 막은 순간. 막은 쪽으로 방패를 돌린다. */
  block(from: Vec, clock: number): void { this.guardAim = Math.atan2(from.x - this.cur.x, from.y - this.cur.y); this.guardAt = clock }
  private exit: { via: Vec[]; at: number } | null = null
  /** 기지에서 막 나왔다. via는 문 앞과 활주로 끝 */
  leave(via: Vec[], clock: number): void {
    this.exit = { via, at: clock }
    Object.assign(this.at, via[0], { vx: 0, vy: 0 })
  }
  /** 고슴도치가 가시를 세운 순간 */
  prick(clock: number): void { this.prickAt = clock }
  /** 북잡이가 북을 친 순간 */
  beat(clock: number): void { this.beatAt = clock }
  /** 드릴에 붙잡혀 떤다. */
  hold(clock: number): void { this.heldAt = clock }
  held(clock: number): boolean { return clock - this.heldAt < TRAITS.hold }
  hit(from: Vec, clock: number, flash: boolean): void {
    const dx = this.cur.x - from.x, dy = this.cur.y - from.y, d = Math.hypot(dx, dy) || 1
    this.push = { x: dx / d, y: dy / d }
    this.hitAt = clock
    if (flash && clock - this.flashAt > FLASH_GAP) this.flashAt = clock
  }

  /** alpha는 이전 틱과 이번 틱 사이의 진행 정도 0–1 */
  update(dt: number, alpha: number, clock: number): void {
    const m = this.motion, goal = { x: this.prev.x + (this.cur.x - this.prev.x) * alpha, y: this.prev.y + (this.cur.y - this.prev.y) * alpha }
    const x0 = this.at.x, y0 = this.at.y
    let climb = 0
    if (this.exit) { // 기지 문에서 활주로를 따라 나와 제자리로 간다
      const [a, b] = this.exit.via, t = Math.min(1, (clock - this.exit.at) / EXIT_TIME), s = 1 - t
      goal.x = s * s * a.x + 2 * s * t * b.x + t * t * goal.x; goal.y = s * s * a.y + 2 * s * t * b.y + t * t * goal.y
      climb = Math.max(0, 1 - t * 2.4)
      if (t >= 1) this.exit = null
    }
    follow(this.at, goal, dt)
    const speed = Math.hypot(this.at.vx, this.at.vy), full = this.pace
    m.walk += Math.hypot(this.at.x - x0, this.at.y - y0) / this.scale
    const want = Math.min(1, speed / (full * 0.6))
    m.stride += (want < 0.12 ? -m.stride : want - m.stride) * (1 - Math.exp(-dt * 14))
    this.slow += (speed / full - this.slow) * (1 - Math.exp(-dt * 5))
    m.lean = Math.max(-1, Math.min(1, (speed / full - this.slow) * 1.6))
    m.sinceShot = clock - this.firedAt

    const aiming = m.sinceShot < 1.1
    if (speed > full * 0.25 && !this.stance.backing) this.heading = turn(this.heading, Math.atan2(this.at.vx, this.at.vy), dt * 9)
    else if (aiming) this.heading = turn(this.heading, this.aim, dt * 6)
    const lower = this.mech.getObjectByName('lower'), upper = this.mech.getObjectByName('upper')
    if (lower) lower.rotation.y = this.heading
    if (upper) upper.rotation.y = turn(upper.rotation.y, aiming ? this.aim : this.heading, dt * 14)
    const ease = 1 - Math.exp(-dt * 24), yaw = this.motion.yaw ?? [0, 0]
    m.yaw = [0, 1].map(i => { const to = aiming ? this.spread[i] : 0, v = yaw[i] + (to - yaw[i]) * ease; return Math.abs(v) < 1e-3 ? 0 : v }) as [number, number]
    const settle = 1 - Math.exp(-dt * 12), k = this.hop[0] + (this.hop[1] - this.hop[0]) * alpha
    m.hop = k > 0 && k < 1 ? k : 0
    m.rush = near((m.rush ?? 0) + (this.stance.rush - (m.rush ?? 0)) * settle)
    m.dug = this.build.leg === 'hopper' ? kick(clock - this.landedAt, 0.35) : near((m.dug ?? 0) + (this.stance.dug - (m.dug ?? 0)) * settle)
    for (const k of ['shut', 'rage', 'fuel'] as const) m[k] = near((m[k] ?? this.mood[k]) + (this.mood[k] - (m[k] ?? this.mood[k])) * settle)
    m.prick = kick(clock - this.prickAt, 0.45); m.beat = kick(clock - this.beatAt, 0.35)
    this.lift = 4 * m.hop * (1 - m.hop) * HOP_HEIGHT
    m.loose = this.loose
    if (this.turret < 0) this.alt = near(this.alt + (this.goal - this.alt) * (1 - Math.exp(-dt * 7)))
    m.perch = this.build.leg === 'cicada' ? 1 - this.alt : 0
    poseMech(this.mech, this.build.leg, this.build.weapon, m, clock + this.root.id)

    const back = -drive(this.build.weapon, m.sinceShot) * (PUSH[this.build.weapon] ?? 0), shove = kick(clock - this.hitAt, NUDGE_TIME) * NUDGE
    let ox = this.at.x + Math.sin(this.aim) * back + this.push.x * shove - goal.x, oy = this.at.y + Math.cos(this.aim) * back + this.push.y * shove - goal.y
    if (this.held(clock)) { ox += Math.sin(clock * 83) * 0.035; oy += Math.cos(clock * 71) * 0.035 }
    const d = Math.hypot(ox, oy)
    if (d > MAX_LAG) { ox *= MAX_LAG / d; oy *= MAX_LAG / d }
    this.root.position.set(goal.x + ox, 0, goal.y + oy)
    const down = this.air && this.turret >= 0 ? 1 - Math.min(1, this.turret / TRAITS.crashTime) ** 2 : 1
    this.mech.position.y = (this.air ? FALL * down * this.alt * (1 - climb) : climb * 0.34) + this.lift - (this.loose ? 0.3 * this.scale : 0) // 끊긴 꼬리는 땅에 떨어져 있다
    if (lower) lower.visible = this.turret < 0
    if (upper && this.turret >= 0) upper.position.y -= (upper.userData.y as number) - 0.08 // 다리가 사라지고 포만 땅에 남는다
    if (this.pot) {
      if (this.jarHit) { this.jarHit = false; this.jarAt = clock }
      const g = this.pot.parent!, hit = clock - this.jarAt < 0.14
      g.visible = this.jar > 0
      g.position.y = (this.air ? FALL * this.alt : 0) + this.lift; g.scale.setScalar(this.size * (0.72 + 0.16 * this.jar) * (hit ? 1.06 : 1)); g.rotation.y = clock * 0.4
      this.pot.material = POT_MATERIALS[hit ? 1 : 0]; this.pot.visible = true
    }
    if (this.guard) {
      const blocking = clock - this.guardAt < GUARD_TIME
      this.guard.rotation.y = clock - this.guardAt < 1 ? this.guardAim : upper?.rotation.y ?? this.heading
      this.guard.position.y = (this.air ? AIR_Y * this.alt : 0) + 0.75 * this.size
      this.guard.material = GUARD_MATERIALS[blocking ? 1 : 0]
      this.guard.scale.setScalar(this.size * (1 + (blocking ? 0.14 * (1 - (clock - this.guardAt) / GUARD_TIME) : 0)))
    }

    if (this.ward > 0 && !this.bubble) {
      this.bubble = new THREE.Group()
      for (const m of [WARD_MATERIAL, WARD_EDGE]) { const o = new THREE.Mesh(WARD, m); o.name = 'model'; o.renderOrder = 3; this.bubble.add(o) }
      this.root.add(this.bubble)
    }
    if (this.bubble) {
      this.bubble.visible = this.ward > 0
      this.bubble.position.y = (this.air ? AIR_Y * this.alt : this.lift) + 0.72 * this.size
      this.bubble.scale.setScalar(this.size * (0.86 + 0.14 * this.ward)); this.bubble.rotation.y = clock * 0.5
    }
    const blink = this.turret >= 0 && this.turret % (this.turret > TRAITS.turretTime - 2 ? 0.25 : 0.7) < 0.08
    if (this.veil) this.shownAt = clock
    const look = blink || clock - this.flashAt < FLASH ? -1 : clock - this.shownAt < SHIMMER && (this.veil || Math.sin(clock * 60) > 0) ? -2 : Math.ceil(Math.min(1, this.heat) * HOT_MATERIALS.length)
    if (look !== this.look) { this.look = look; this.paint() }
  }
  /** look이 −2면 비침, −1이면 번쩍임, 1부터는 달아오른 단계 */
  private paint(): void {
    this.mech.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return
      const own = (o.userData.own ??= o.material) as THREE.Material
      o.userData.casts ??= o.castShadow
      o.castShadow = this.look !== -2 && o.userData.casts
      o.material = this.look === -2 ? veilOf(own) : this.look < 0 ? FLASH_MATERIAL : this.look > 0 && heats(o, own) ? HOT_MATERIALS[this.look - 1] : own
    })
  }

  /** 방금 쏜 총구들의 위치. 나눠 쏠 때는 첫 표적을 쏜 포가 먼저다. 번갈아 쏘는 무기는 한 곳, 함께 쏘는 무기는 모두 */
  muzzles(): THREE.Vector3[] {
    const upper = this.mech.getObjectByName('upper')
    if (!upper) return [this.root.position.clone()]
    upper.rotation.y = this.aim
    upper.updateWorldMatrix(true, false)
    const all = (upper.userData.muzzles as THREE.Vector3[]).map((v, i) => {
      const yaw = this.spread[i] ?? 0, at = v.clone()
      if (yaw) { // 총구도 돌아간 포신 끝에 있다
        const gun = upper.children.find(c => c.name === (i ? 'gunB' : 'gunA'))?.userData.at as [number, number, number] | undefined
        const [px, , pz] = gun ?? [v.x, 0, 0]
        at.set(px + (v.x - px) * Math.cos(yaw) + (v.z - pz) * Math.sin(yaw), v.y, pz - (v.x - px) * Math.sin(yaw) + (v.z - pz) * Math.cos(yaw))
      }
      return upper.localToWorld(at)
    })
    if (this.build.weapon === 'rapid') return [all[this.motion.shots % 2 ? 0 : 1]]
    return this.spread[0] ? all.reverse() : all
  }
}
