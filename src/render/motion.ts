import * as THREE from 'three'

export type Motion = {
  /** 지금까지 걸은 거리. 발놀림을 여기에 맞춰 미끄러져 보이지 않게 한다. */
  walk: number
  /** 걷는 정도 0–1 */
  stride: number
  /** 앞으로 쏠림(+)과 뒤로 젖혀짐(−), −1–1 */
  lean: number
  /** 마지막으로 쏜 뒤 지난 시간(초) */
  sinceShot: number
  shots: number
  /** 쌍발포가 다른 적을 겨눌 때 두 포신(+x쪽, −x쪽)이 몸통에서 돌아간 각도 */
  yaw?: [number, number]
  /** 메뚜기가 뛴 정도 0–1. 땅에 있으면 0 */
  hop?: number
  /** 내려앉은 정도 0–1. 박힌 꽃게와 막 착지한 메뚜기 */
  dug?: number
  /** 무한궤도의 웅크림(−1)과 돌진(+1) */
  rush?: number
  /** 매미가 앉은 정도 0–1 */
  perch?: number
  /** 끊긴 꼬리 */
  loose?: boolean
  /** 자라의 등딱지가 닫힌 정도 0–1 */
  shut?: number
  /** 싸움꾼이 화난 정도 0–1 */
  rage?: number
  /** 촛불의 불꽃 크기 0–1 */
  fuel?: number
  /** 고슴도치의 가시가 솟은 정도 0–1 */
  prick?: number
  /** 북잡이가 북을 내리친 정도 0–1. 없으면 천천히 혼자 두드린다 */
  beat?: number
}
export const REST: Motion = { walk: 0, stride: 0, lean: 0, sinceShot: Infinity, shots: 0 }

/** 공격 동작의 길이(초). 무기의 공격 간격보다 짧아야 한다. */
export const RECOIL: Record<string, number> = { drill: 0.55, drone: 0.2, rapid: 0.2, twin: 0.4, flak: 0.5, sniper: 1, mortar: 0.8, shotgun: 0.6, lance: 0.6, leech: 0.4, burst: 0.4, flame: 0.14, hammer: 1, jammer: 0.45, frost: 0.8, beam: 0.14, rockets: 0.9, siege: 2.2, aegis: 1.2, harpoon: 0.7, scythe: 0.5, popgun: 0.25, saw: 0.45, fist: 0.8, tracker: 0.8, wave: 0.2 }
/** 쏠 때 몸 전체가 뒤로 밀리는 거리(칸). 음수는 앞으로 내지르기 */
export const PUSH: Record<string, number> = { drill: -0.32, drone: 0.06, sniper: 0.2, twin: 0.04, mortar: 0.03, shotgun: 0.12, lance: 0.05, burst: 0.04, hammer: -0.24, frost: 0.05, rockets: 0.05, siege: 0.24, harpoon: 0.06, scythe: -0.2, fist: 0.1, tracker: 0.06 }
/** 쏠 때 포신이 물러나는 거리와 상체가 젖혀지는 각도. 음수는 앞으로 내지르기 */
const SLIDE: Record<string, [number, number]> = { shotgun: [0.15, 0.12], lance: [-0.24, -0.05], leech: [0.08, 0.04], burst: [0.12, 0.05], flame: [0.012, 0], jammer: [0.05, 0.03], frost: [0.14, 0.07], beam: [0.01, 0], rockets: [0.1, 0.12], siege: [0.34, 0.2], harpoon: [0.1, 0.05], popgun: [0.08, 0.04], fist: [0.16, 0.1], tracker: [0.14, 0.08], wave: [0.02, 0] }

/** 순식간에 밀렸다가 천천히 돌아온다. */
export const kick = (since: number, length: number): number => {
  const k = since / length
  return k < 0 || k >= 1 ? 0 : k < 0.12 ? k / 0.12 : (1 - (k - 0.12) / 0.88) ** 2
}

const GRIP = 1.2
/** 무기가 움직인 정도 0–1. 드릴은 다음 타격까지 박힌 채로 버틴다. */
export const drive = (weapon: string, since: number): number => {
  const k = kick(since, RECOIL[weapon])
  return weapon === 'drill' && since > 0.05 && since < GRIP ? Math.max(k, Math.min(0.7, (GRIP - since) * 3)) : k
}

const { sin, cos, abs, max, PI } = Math
type Part = THREE.Object3D | undefined

function step(leg: string, m: Motion, time: number, get: (n: string) => Part): { y: number; pitch: number; roll: number } {
  const a = get('legA'), b = get('legB'), wa = get('wingA'), wb = get('wingB'), s = m.stride
  const swing = (p: Part, angle: number, lift = 0) => { if (p) { p.rotation.x = angle; p.position.y += lift } }
  const flap = (angle: number) => { if (wa) wa.rotation.z = angle; if (wb) wb.rotation.z = -angle }
  if (leg === 'hopper') {
    if (m.hop) { // 힘껏 차고, 접고, 앞으로 내민다
      swing(a, cos(m.hop * PI) * 0.9)
      if (a) a.scale.y = 1 + abs(cos(m.hop * PI)) * 0.25
      return { y: 0, pitch: cos(m.hop * PI) * -0.3, roll: 0 }
    }
    if (m.dug && a) a.scale.y = 1 - m.dug * 0.35
    if (m.dug) return { y: -m.dug * 0.22, pitch: 0.15 * m.dug, roll: 0 }
    const t = m.walk * 3.4, up = abs(sin(t)), y = up * 0.2 * s
    swing(a, sin(2 * t) * 0.5 * s) // 뛰어오를 때 뒤로 차고 내려올 때 앞으로 내민다
    if (a) a.scale.y = 1 + (up - 0.5) * 0.24 * s // 땅에서 움츠리고 공중에서 뻗는다
    return { y, pitch: 0.12 * s, roll: 0 }
  }
  if (leg === 'biped') {
    const t = m.walk * 5.6
    swing(a, sin(t) * 0.55 * s, max(0, -cos(t)) * 0.08 * s); swing(b, -sin(t) * 0.55 * s, max(0, cos(t)) * 0.08 * s) // 앞으로 나가는 발만 든다
    return { y: abs(cos(t)) * 0.05 * s, pitch: 0.04 * s + m.lean * 0.08, roll: sin(t) * 0.05 * s }
  }
  if (leg === 'crab') {
    const t = m.walk * 12
    for (const [g, f] of [[a, 1], [b, -1]] as const) if (g) { g.position.z -= f * sin(t) * 0.13 * s; g.position.y += max(0, -f * cos(t)) * 0.08 * s }
    const dug = m.dug ?? 0
    for (const g of [a, b]) if (g) g.scale.x = 1 + dug * 0.42 // 다리를 벌리며 땅에 박는다
    return { y: -dug * 0.25, pitch: 0, roll: sin(t) * 0.015 * s }
  }
  if (leg === 'track') {
    return { y: (sin(m.walk * 38) * 0.012 + sin(m.walk * 23) * 0.008) * s, pitch: -m.lean * 0.16 * (1 - abs(m.rush ?? 0)) + (m.rush ?? 0) * 0.17, roll: sin(m.walk * 9) * 0.012 * s }
  }
  if (leg === 'wheel') {
    swing(a, m.walk / 0.36)
    return { y: abs(sin(m.walk * 7)) * 0.02 * s, pitch: 0.14 * s + m.lean * 0.16, roll: sin(m.walk * 2.2) * 0.05 * s }
  }
  if (leg === 'strider') { // 미끄러지듯 두 다리씩 밀고 당긴다
    const t = m.walk * 3.2
    for (const [g, f] of [[a, 1], [b, -1]] as const) if (g) { g.position.z += f * sin(t) * 0.1 * s; g.rotation.y = f * sin(t) * 0.1 * s }
    return { y: sin(time * 2.2) * 0.015 + abs(cos(t)) * 0.03 * s, pitch: 0.05 * s, roll: sin(t) * 0.03 * s }
  }
  if (leg === 'centipede') {
    const t = m.walk * 14
    for (const [g, f] of [[a, 1], [b, -1]] as const) if (g) { g.position.z -= f * sin(t) * 0.07 * s; g.position.y += max(0, -f * cos(t)) * 0.05 * s }
    return { y: abs(cos(t)) * 0.012 * s, pitch: sin(m.walk * 7) * 0.02 * s, roll: sin(m.walk * 7) * 0.03 * s }
  }
  if (leg === 'spider') {
    const t = m.walk * 9
    for (const [g, f] of [[a, 1], [b, -1]] as const) if (g) { g.rotation.y = f * sin(t) * 0.13 * s; g.position.y += max(0, f * cos(t)) * 0.09 * s }
    return { y: sin(time * 1.7) * 0.012 + abs(cos(t)) * 0.02 * s, pitch: 0.03 * s, roll: sin(t) * 0.02 * s }
  }
  if (leg === 'snail') return { y: 0.03 + sin(time * 2) * 0.012 + sin(m.walk * 5) * 0.012 * s, pitch: m.lean * 0.06, roll: sin(m.walk * 2.5) * 0.015 * s }
  if (leg === 'lizard') {
    const t = m.walk * 7, tail = get('tail')
    if (tail) tail.rotation.y = m.loose ? sin(time * 26) * 0.55 : sin(t * 0.5 + time * 1.4) * (0.12 + 0.2 * s)
    for (const [g, f] of [[a, 1], [b, -1]] as const) if (g) { g.position.z += f * sin(t) * 0.12 * s; g.position.y += max(0, f * cos(t)) * 0.07 * s }
    return { y: abs(cos(t)) * 0.03 * s, pitch: 0.04 * s + m.lean * 0.08, roll: sin(t) * 0.05 * s }
  }
  if (leg === 'moth') {
    flap(0.1 + sin(time * 13) * 0.3)
    return { y: sin(time * 13 + 2.4) * 0.03 + sin(time * 1.6) * 0.06, pitch: 0.16 * s + m.lean * 0.12, roll: sin(time * 1.1) * 0.04 }
  }
  if (leg === 'cicada') {
    const k = m.perch ?? 0, up = 1 - k
    flap(sin(time * 54) * 0.4 * up - 0.12 * k)
    if (wa) wa.rotation.y = 0.5 * k
    if (wb) wb.rotation.y = -0.5 * k
    return { y: sin(time * 2.2) * 0.07 * up, pitch: (0.18 * s + m.lean * 0.12) * up, roll: 0 }
  }
  if (leg === 'dragonfly') {
    flap(sin(time * 62) * 0.55)
    return { y: sin(time * 2.6) * 0.06, pitch: 0.24 * s + m.lean * 0.12, roll: 0 }
  }
  if (leg === 'beetle') {
    flap(sin(time * 27) * 0.42)
    return { y: sin(time * 1.9) * 0.11, pitch: 0.12 * s + m.lean * 0.1, roll: sin(time * 1.3) * 0.03 }
  }
  return { y: 0, pitch: 0, roll: 0 }
}

/** 체력에 따라 바뀌는 몸통의 모습: 불꽃, 화난 눈, 등딱지 */
function change(upper: THREE.Object3D, m: Motion, time: number): void {
  const get = (n: string) => upper.children.find(c => c.name === n), flame = get('flame'), rage = get('rage'), shell = get('shell'), spikes = get('spikes'), sticks = get('sticks'), rotor = get('rotor')
  if (rotor) { rotor.rotation.y = time * 31; upper.position.y += sin(time * 3.2) * 0.05; upper.rotation.x = m.stride * 0.25 }
  if (spikes) { const k = m.prick ?? 0; spikes.scale.setScalar(1 + k * 0.55); if (k) upper.rotation.x += k * 0.12 }
  if (sticks) { const k = m.beat ?? max(0, sin(time * 3)) ** 6; sticks.rotation.x = -0.5 + k * 0.62; upper.position.y -= k * 0.025 }
  if (flame) {
    const k = 0.35 + 0.65 * (m.fuel ?? 1), beat = sin(time * 13) * 0.07 + sin(time * 23) * 0.05
    flame.scale.set(k * (1 - beat), k * (1 + beat * 1.6), k * (1 - beat)); flame.rotation.z = sin(time * 7) * 0.1
  }
  if (rage) {
    const k = m.rage ?? 0
    rage.visible = k > 0.05
    if (k) { rage.scale.setScalar(1 + k * (0.02 + sin(time * 16) * 0.012)); upper.position.y += abs(sin(time * 9)) * 0.03 * k; upper.rotation.x += 0.1 * k } // 거칠게 숨 쉰다
  }
  if (shell) {
    const k = m.shut ?? 0
    shell.visible = k > 0.03
    shell.rotation.x = (k - 1) * PI * 0.75; shell.scale.setScalar(0.8 + 0.2 * k) // 등 뒤에서 앞으로 덮는다
    if (k) { upper.position.y -= 0.12 * k; for (const n of ['gunA', 'gunB']) { const g = get(n); if (g) g.position.z -= 0.2 * k } }
  }
}

/** 두 손으로 쥔 망치의 자세: 두 손 가운데의 자리(몸통 높이 기준), 자루가 앞으로 넘어간 각도, 옆으로 기운 각도, 자루를 축으로 돈 각도 */
type Hold = [y: number, z: number, pitch: number, roll: number, turn: number]
const CARRY: Hold = [0.27, 0.42, 0.2, -0.75, 1.2], RAISED: Hold = [0.8, 0.24, -0.7, 0, 0], STRUCK: Hold = [0.16, 0.52, 1.95, 0, 0]
const ease = (t: number, a: number, b: number): number => { const k = Math.min(1, max(0, (t - a) / (b - a))); return k * k * (3 - 2 * k) }
/** 몸이 앞으로 숙은 정도. 1이면 땅을 때린 자세, 음수면 치켜들며 젖힌 자세 */
export const smash = (since: number): number => (since < 0 || since > 9 ? 0 : since < 0.07 ? (since / 0.07) ** 1.6 * 1.35 - 0.35 : 1 - ease(since, 0.4, 1) - 0.35 * (ease(since, 1.2, 1.7) - ease(since, 2.4, 3)))
const UPPER = 0.195, FORE = 0.255, _s = new THREE.Vector3(), _t = new THREE.Vector3(), _u = new THREE.Vector3(), _n = new THREE.Vector3(), _e = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0), AHEAD = new THREE.Vector3(0, 0, 1)
/** 망치를 휘두르는 자리에 놓고, 두 손이 자루를 쥐도록 두 팔을 굽힌다. 싸우는 동안에는 다음 타격 앞에 미리 치켜든다. */
export function grip(upper: THREE.Object3D, since: number): void {
  const get = (n: string) => upper.children.find(c => c.name === n), g = get('gunA')
  if (!g) return
  const fight = since >= 0 && since < 3, down = !fight ? 0 : since < 0.07 ? (since / 0.07) ** 1.6 : 1, [from, to, k] = !fight ? [CARRY, CARRY, 0] : since < 0.4 ? [RAISED, STRUCK, down] : since < 1.1 ? [STRUCK, CARRY, ease(since, 0.4, 1)] : since < 2.4 ? [CARRY, RAISED, ease(since, 1.2, 1.7)] : [RAISED, CARRY, ease(since, 2.4, 3)]
  const [y, z, pitch, roll, turn] = from.map((v, i) => v + (to[i] - v) * k), arc = from === CARRY || to === CARRY ? 0 : sin(k * PI) * 0.2
  // 다리가 낮으면 덜 내리고 높으면 더 내려 땅에 맞춘다
  const low = to === STRUCK ? k : from === STRUCK ? 1 - k : 0, tall = upper.userData.y as number | undefined ?? GROUND
  g.position.set(0, y - low * max(-0.3, Math.min(0.25, tall - GROUND)), z + arc); g.rotation.set(pitch, turn, roll, 'XZY')
  for (const [side, s, hold] of [['A', 1, 0.1], ['B', -1, -0.1]] as const) {
    const arm = get('arm' + side), fore = get('fore' + side)
    if (!arm || !fore) continue
    _s.fromArray(arm.userData.at as number[]); _t.set(0, hold, 0).applyEuler(g.rotation).add(g.position)
    _u.copy(_t).sub(_s)
    const d = _u.length(), long = max(1, d / ((UPPER + FORE) * 0.985)), a = UPPER * long, b = FORE * long, along = (a * a - b * b + d * d) / (2 * d)
    _u.divideScalar(d); _n.set(s * 0.8, -0.7, -0.2); _n.addScaledVector(_u, -_n.dot(_u)).normalize()
    _e.copy(_s).addScaledVector(_u, along).addScaledVector(_n, Math.sqrt(max(0, a * a - along * along)))
    arm.quaternion.setFromUnitVectors(DOWN, _n.copy(_e).sub(_s).normalize()); arm.scale.set(1, long, 1)
    fore.position.copy(_e); fore.quaternion.setFromUnitVectors(AHEAD, _n.copy(_t).sub(_e).normalize()); fore.scale.set(1, 1, long)
  }
}
/** 두 발 다리의 몸통 높이 */
const GROUND = 0.76

/** 로봇의 조각을 지금 동작에 맞춰 놓는다. 바라보는 방향(rotation.y)은 건드리지 않는다. */
export function poseMech(mech: THREE.Object3D, leg: string | undefined, weapon: string | undefined, m: Motion, time: number): void {
  const lower = mech.getObjectByName('lower'), upper = mech.getObjectByName('upper')
  for (const g of [lower, upper]) {
    if (!g) continue
    g.position.y = g.userData.y; g.rotation.x = g.rotation.z = 0; g.scale.y = 1
    for (const p of g.children) { const at = p.userData.at as [number, number, number]; p.position.set(...at); p.rotation.set(0, 0, 0); p.scale.set(1, 1, 1) }
  }
  if (lower && leg) {
    const b = step(leg, m, time, n => lower.children.find(c => c.name === n))
    lower.position.y += b.y; lower.rotation.x = b.pitch; lower.rotation.z = b.roll
    if (upper) { upper.position.y += b.y + (1 - m.stride) * sin(time * 2.2) * 0.008; upper.rotation.x = b.pitch; upper.rotation.z = b.roll }
  }
  if (upper) change(upper, m, time)
  if (!upper || !weapon) return
  if (weapon === 'hammer') {
    const k = smash(m.sinceShot)
    grip(upper, m.sinceShot); upper.rotation.x += k * 0.42; upper.position.y -= max(0, k) * 0.1
    return
  }
  const k = drive(weapon, m.sinceShot), yaw = m.yaw ?? [0, 0]
  if (k === 0 && !yaw[0] && !yaw[1]) return
  const a = upper.children.find(c => c.name === 'gunA'), b = upper.children.find(c => c.name === 'gunB')
  if (weapon === 'drill') {
    // 여섯 모 드릴이 네 바퀴 돌고 제자리에 선다
    for (const [g, dir] of [[a, 1], [b, -1]] as const) if (g) { g.position.z += k * 0.48; g.rotation.z = dir * (m.sinceShot / GRIP) * PI * 8 }
    upper.rotation.x += k * 0.12
  } else if (weapon === 'rapid') {
    const g = m.shots % 2 ? a : b
    if (g) g.position.z -= k * 0.13
  } else if (weapon === 'twin') {
    for (const [g, turn] of [[a, yaw[0]], [b, yaw[1]]] as const) if (g) { g.rotation.y = turn; g.position.x -= sin(turn) * k * 0.2; g.position.z -= cos(turn) * k * 0.2 }
    upper.rotation.x -= k * 0.06
  } else if (weapon === 'flak') {
    if (a) { a.rotation.x = -k * 0.35; a.position.y += k * 0.05 }
    upper.rotation.x -= k * 0.08
  } else if (weapon === 'sniper') {
    if (a) a.position.z -= k * 0.42
    upper.rotation.x -= k * 0.17
    if (lower) lower.rotation.x -= k * 0.06
  } else if (weapon === 'mortar') {
    if (a) a.position.y -= k * 0.17
    upper.position.y -= k * 0.1
    if (lower) lower.scale.y = 1 - k * 0.16
  } else if (weapon === 'scythe') { // 어깨 위에서 앞으로 내려 벤다
    if (a) a.rotation.x = k * 1.5
    upper.rotation.x += k * 0.14
  } else if (weapon === 'saw') {
    if (a) a.rotation.y = k * PI
  } else if (weapon === 'aegis') {
    if (a) { a.position.y += k * 0.14; a.rotation.y = k * PI / 2 }
  } else if (SLIDE[weapon]) {
    const [back, tilt] = SLIDE[weapon]
    for (const g of [a, b]) if (g) g.position.z -= k * back
    upper.rotation.x -= k * tilt
  }
}

export type Follow = { x: number; y: number; vx: number; vy: number }
/** 화면 위치가 규칙 위치에서 벗어날 수 있는 거리(칸) */
export const MAX_LAG = 0.4
const STIFF = 26

/** 목표를 부드럽게 뒤쫓는다(임계 감쇠). 시간 간격이 달라도 결과가 튀지 않는 식을 쓴다. */
export function follow(s: Follow, to: { x: number; y: number }, dt: number): void {
  const e = Math.exp(-STIFF * dt)
  const axis = (p: number, v: number, t: number): [number, number] => {
    const d = p - t, c = (v + STIFF * d) * dt
    return [t + (d + c) * e, (v - STIFF * c) * e]
  }
  ;[s.x, s.vx] = axis(s.x, s.vx, to.x)
  ;[s.y, s.vy] = axis(s.y, s.vy, to.y)
  const dx = s.x - to.x, dy = s.y - to.y, d = Math.hypot(dx, dy)
  if (d > MAX_LAG) { s.x = to.x + (dx / d) * MAX_LAG; s.y = to.y + (dy / d) * MAX_LAG }
}
