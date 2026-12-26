import * as THREE from 'three'
import { LEGS } from '../data/parts.ts'
import type { Build } from '../sim/assembly.ts'
import type { Side, Vec } from '../sim/world.ts'
import { buildMech, MECH_MATERIAL, releaseMechs } from './mech.ts'
import { follow, kick, MAX_LAG, poseMech, PUSH, RECOIL, type Follow, type Motion } from './motion.ts'

export const AIR_Y = 1.7
const SCALE = 0.9, FLASH = 0.1, /** 집중 공격을 받아도 편 색이 보이도록 번쩍임 사이를 띄운다. */ FLASH_GAP = 0.32, NUDGE = 0.12, NUDGE_TIME = 0.22
const FLASH_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xffffff })
/** 유닛 모양에 함께 쓰는 재질인지. 화면을 닫을 때 지우면 안 된다. */
export const isShared = (m: THREE.Material | THREE.Material[]): boolean => m === MECH_MATERIAL || m === FLASH_MATERIAL

/** 화면을 닫을 때 공용 자원을 놓아준다. 다시 그리면 알아서 올라간다. */
export const releaseUnits = (): void => { releaseMechs(); FLASH_MATERIAL.dispose() }

export const turn = (from: number, to: number, max: number): number => {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + Math.max(-max, Math.min(max, d))
}

/** 로봇 하나의 화면 모습. 규칙 위치를 부드럽게 따라가고 걸음, 반동, 피격을 더한다. */
export class UnitView {
  readonly root = new THREE.Group()
  readonly mech: THREE.Group
  readonly air: boolean
  heading: number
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
  private flashing = false

  /** 보통 유닛의 몇 배 크기인지. 버티기의 큰 유닛에 쓴다. */
  readonly size: number

  constructor(readonly build: Build, side: Side, pos: Vec, { size = 1, heading = side === 0 ? Math.PI / 2 : -Math.PI / 2 } = {}) {
    this.size = size
    this.mech = buildMech(build, side)
    this.mech.scale.setScalar(SCALE * size)
    this.root.add(this.mech)
    this.air = !!LEGS[build.leg].air
    this.heading = this.aim = heading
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
  fire(aim: number, clock: number): void { this.aim = aim; this.firedAt = clock; this.motion.shots++ }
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
    follow(this.at, goal, dt)
    const speed = Math.hypot(this.at.vx, this.at.vy), full = LEGS[this.build.leg].speed / 25
    m.walk += Math.hypot(this.at.x - x0, this.at.y - y0) / (SCALE * this.size)
    const want = Math.min(1, speed / (full * 0.6))
    m.stride += (want < 0.12 ? -m.stride : want - m.stride) * (1 - Math.exp(-dt * 14))
    this.slow += (speed / full - this.slow) * (1 - Math.exp(-dt * 5))
    m.lean = Math.max(-1, Math.min(1, (speed / full - this.slow) * 1.6))
    m.sinceShot = clock - this.firedAt

    const aiming = m.sinceShot < 1.1
    if (speed > full * 0.25) this.heading = turn(this.heading, Math.atan2(this.at.vx, this.at.vy), dt * 9)
    else if (aiming) this.heading = turn(this.heading, this.aim, dt * 6)
    const lower = this.mech.getObjectByName('lower'), upper = this.mech.getObjectByName('upper')
    if (lower) lower.rotation.y = this.heading
    if (upper) upper.rotation.y = turn(upper.rotation.y, aiming ? this.aim : this.heading, dt * 14)
    poseMech(this.mech, this.build.leg, this.build.weapon, m, clock + this.root.id)

    const back = -kick(m.sinceShot, RECOIL[this.build.weapon]) * (PUSH[this.build.weapon] ?? 0), shove = kick(clock - this.hitAt, NUDGE_TIME) * NUDGE
    let ox = this.at.x + Math.sin(this.aim) * back + this.push.x * shove - goal.x, oy = this.at.y + Math.cos(this.aim) * back + this.push.y * shove - goal.y
    const d = Math.hypot(ox, oy)
    if (d > MAX_LAG) { ox *= MAX_LAG / d; oy *= MAX_LAG / d }
    this.root.position.set(goal.x + ox, 0, goal.y + oy)
    this.mech.position.y = this.air ? AIR_Y - 0.3 : 0

    const flash = clock - this.flashAt < FLASH
    if (flash !== this.flashing) {
      this.flashing = flash
      this.mech.traverse(o => { if (o instanceof THREE.Mesh) { if (flash) { o.userData.own = o.material; o.material = FLASH_MATERIAL } else o.material = o.userData.own } })
    }
  }

  /** 방금 쏜 총구들의 위치. 번갈아 쏘는 무기는 한 곳, 함께 쏘는 무기는 모두 */
  muzzles(): THREE.Vector3[] {
    const upper = this.mech.getObjectByName('upper')
    if (!upper) return [this.root.position.clone()]
    upper.rotation.y = this.aim
    upper.updateWorldMatrix(true, false)
    const all = (upper.userData.muzzles as THREE.Vector3[]).map(v => upper.localToWorld(v.clone()))
    return this.build.weapon === 'rapid' ? [all[this.motion.shots % 2 ? 0 : 1]] : all
  }
}
