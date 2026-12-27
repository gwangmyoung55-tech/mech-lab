import * as THREE from 'three'
import { expect, test } from 'vitest'
import { BODIES, LEGS, WEAPONS } from '../src/data/parts.ts'
import { buildMech } from '../src/render/mech.ts'
import { follow, MAX_LAG, poseMech, RECOIL, REST, type Follow, type Motion } from '../src/render/motion.ts'
import { createWorld, spawnUnit, type Unit } from '../src/sim/world.ts'
import { isShared, UnitView } from '../src/render/unitView.ts'
import { TICK } from '../src/sim/world.ts'

const BODY_FOR: Record<string, string> = { arm: 'sentry', shoulder: 'porter', tower: 'watchtower' }
const pose = (leg: string, weapon: string, m: Partial<Motion>, time = 0): string => {
  const g = buildMech({ leg, body: BODY_FOR[WEAPONS[weapon].mount], weapon }, 0)
  poseMech(g, leg, weapon, { ...REST, ...m }, time)
  g.updateMatrixWorld(true)
  const out: string[] = []
  g.traverse(o => { if (o instanceof THREE.Mesh) out.push(o.matrixWorld.elements.map(v => (Math.round(v * 1000) / 1000 || 0).toFixed(3)).join()) })
  return out.join('|')
}

test('로봇 하나는 6덩어리를 넘지 않는다', () => {
  for (const leg in LEGS) for (const body in BODIES) for (const weapon in WEAPONS) {
    if (BODIES[body].mount !== WEAPONS[weapon].mount) continue
    let n = 0
    buildMech({ leg, body, weapon, support: 'plate' }, 0).traverse(o => { if (o instanceof THREE.Mesh && o.visible) n++ })
    expect(n).toBeLessThanOrEqual(6 + +['candle', 'urchin', 'drummer'].includes(body) + +(leg === 'lizard')) // 불꽃, 가시, 북채, 끊어지는 꼬리가 하나 더 있다
  }
})
test('다리마다 걸음이 다르다', () => {
  const walks = Object.keys(LEGS).map(leg => {
    const still = pose(leg, 'rapid', {}, 0.13)
    const steps = [0.1, 0.23, 0.36].map(walk => pose(leg, 'rapid', { walk, stride: 1 }, walk))
    expect(steps.some(s => s !== still), leg).toBe(true)
    expect(new Set(steps).size, leg).toBeGreaterThan(1)
    return steps.join('/')
  })
  expect(new Set(walks).size).toBe(Object.keys(LEGS).length)
})
test('무기마다 쏘는 순간 움직이고 다음 발사 전에 제자리로 온다', () => {
  for (const w in WEAPONS) {
    const rest = pose('biped', w, {})
    expect(pose('biped', w, { sinceShot: RECOIL[w] * 0.2, shots: 1 }), w).not.toBe(rest)
    if (w === 'drill') continue // 드릴은 다음 타격까지 박힌 채 버틴다
    expect(pose('biped', w, { sinceShot: RECOIL[w], shots: 1 }), w).toBe(rest)
    expect(RECOIL[w]).toBeLessThan(WEAPONS[w].fastest ?? WEAPONS[w].interval)
  }
})
test('속사포는 좌우를 번갈아 쏜다', () => {
  expect(pose('biped', 'rapid', { sinceShot: 0.04, shots: 1 })).not.toBe(pose('biped', 'rapid', { sinceShot: 0.04, shots: 2 }))
})
test('화면 위치는 가장 빠른 유닛도 0.4칸 안에서 따라간다', () => {
  for (const dt of [1 / 144, 1 / 60, 0.1]) {
    const s: Follow = { x: 0, y: 0, vx: 0, vy: 0 }
    for (let t = 0; t < 2; t += dt) {
      const x = 4.2 * t
      follow(s, { x, y: 0 }, dt)
      expect(Math.abs(s.x - x)).toBeLessThanOrEqual(MAX_LAG + 1e-9)
    }
  }
})
test('출발은 서서히 빨라진다', () => {
  const s: Follow = { x: 0, y: 0, vx: 0, vy: 0 }
  follow(s, { x: 0.06, y: 0 }, 1 / 60); const first = s.x
  follow(s, { x: 0.12, y: 0 }, 1 / 60)
  expect(s.x - first).toBeGreaterThan(first)
})
test('순간이동은 잇지 않고 바로 옮긴다', () => {
  const v = new UnitView({ leg: 'hopper', body: 'herald', weapon: 'twin' }, 0, { x: 20, y: 10 })
  v.tick({ x: 4, y: 16 })
  v.update(1 / 60, 0, 0)
  expect(v.root.position.x).toBeCloseTo(4)
  expect(v.root.position.z).toBeCloseTo(16)
})
test('반동과 피격 밀림을 더해도 규칙 위치에서 0.4칸을 넘지 않는다', () => {
  const v = new UnitView({ leg: 'dragonfly', body: 'watchtower', weapon: 'sniper' }, 0, { x: 10, y: 10 })
  let x = 10, clock = 0
  for (let i = 0; i < 40; i++) {
    x += 4.2 * TICK; v.tick({ x, y: 10 })
    if (i % 5 === 0) { v.fire(Math.PI / 2, clock); v.hit({ x: x + 5, y: 10 }, clock, false) }
    clock += TICK
    v.update(TICK, 1, clock)
    expect(Math.hypot(v.root.position.x - x, v.root.position.z - 10)).toBeLessThanOrEqual(MAX_LAG + 1e-6)
  }
})
test('맞으면 0.1초 동안만 번쩍인다', () => {
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 10, y: 10 })
  const mat = () => { let m: unknown; v.mech.traverse(o => { if (o instanceof THREE.Mesh) m = o.material }); return m }
  v.update(0.01, 0, 0); const normal = mat()
  v.hit({ x: 5, y: 10 }, 0, true); v.update(0.01, 0, 0.01)
  expect(mat()).not.toBe(normal)
  v.update(0.1, 0, 0.12)
  expect(mat()).toBe(normal)
})
test('디딘 발은 땅에서 미끄러지지 않고 뒤로, 든 발은 앞으로 간다', () => {
  for (const leg of ['biped', 'crab']) {
    const g = buildMech({ leg, body: 'sentry', weapon: 'rapid' }, 0)
    /** 발끝의 앞뒤 위치와 발을 든 높이 */
    const foot = (walk: number, name: string) => {
      poseMech(g, leg, 'rapid', { ...REST, walk, stride: 1 }, 0)
      g.updateMatrixWorld(true)
      const o = g.getObjectByName(name)!, at = o.userData.at as number[]
      return { z: o.localToWorld(new THREE.Vector3(0, -0.5, 0)).z, lift: o.position.y - at[1] }
    }
    for (let walk = 0; walk < 1.2; walk += 0.05) for (const name of ['legA', 'legB']) {
      const a = foot(walk, name), b = foot(walk + 0.004, name)
      if (a.lift > 0.02) expect(b.z, `${leg} ${name} ${walk}`).toBeGreaterThan(a.z - 0.004)
    }
  }
})
test('쉬지 않고 맞아도 편 색이 보이는 시간이 더 길다', () => {
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 10, y: 10 })
  let white = 0
  for (let i = 0; i < 200; i++) {
    v.hit({ x: 5, y: 10 }, i * 0.02, true); v.update(0.02, 0, i * 0.02)
    let flashed = false
    v.mech.traverse(o => { if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) flashed = true })
    if (flashed) white++
  }
  expect(white).toBeGreaterThan(0)
  expect(white / 200).toBeLessThan(0.4)
})
test('쌍발포의 두 포신은 서로 다른 적을 향하고 총구도 따라간다', () => {
  const v = new UnitView({ leg: 'biped', body: 'porter', weapon: 'twin' }, 0, { x: 10, y: 10 })
  for (const [a, b] of [[0, 0.8], [0, -0.8]]) {
    v.fire(a, 5, b)
    const [m, n] = v.muzzles()
    v.update(0.3, 1, 5.05)
    const yaw = ['gunA', 'gunB'].map(g => v.mech.getObjectByName(g)!.rotation.y)
    expect(yaw.some(y => Math.abs(y) < 0.05)).toBe(true); expect(yaw.some(y => Math.abs(y - b) < 0.05)).toBe(true)
    expect(Math.sign(n.x - m.x)).toBe(Math.sign(b)) // 포가 서로 엇갈리지 않는다
  }
})
test('속사포의 총열은 달아오르고, 번쩍인 뒤에도 식으면 원래대로 돌아온다', () => {
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'rapid' }, 0, { x: 10, y: 10 })
  const gun = v.mech.getObjectByName('gunA') as THREE.Mesh, body = v.mech.getObjectByName('torso') as THREE.Mesh, own = gun.material
  v.heat = 1; v.update(0.02, 1, 1)
  const hot = gun.material
  expect(hot).not.toBe(own); expect(body.material).toBe(own); expect(isShared(hot)).toBe(true)
  v.hit({ x: 1, y: 10 }, 1.1, true); v.update(0.02, 1, 1.12); expect(gun.material).toBe(body.material)
  v.update(0.02, 1, 1.5); expect(gun.material).toBe(hot); expect(body.material).toBe(own)
  v.heat = 0; v.update(0.02, 1, 1.6); expect(gun.material).toBe(own)
})
test('드릴은 다음 타격까지 박힌 채 돌고, 멈추면 제자리로 돌아온다', () => {
  const v = new UnitView({ leg: 'biped', body: 'sentry', weapon: 'drill' }, 0, { x: 10, y: 10 }), z = () => v.mech.getObjectByName('gunA')!.position.z
  v.update(0.02, 1, 1); const rest = z()
  v.fire(0, 1.1); v.update(0.02, 1, 1.8)
  expect(z() - rest).toBeGreaterThan(0.12)
  v.update(0.02, 1, 2.6); expect(z()).toBeCloseTo(rest)
})
test('뛰면 떠올랐다 내려오고, 박히면 내려앉고, 돌진 앞에는 웅크렸다 숙인다', () => {
  const world = createWorld([[], []], 1), at = { x: 10, y: 10 }
  const show = (leg: string, body: string, change: (u: Unit, t: number) => void) => {
    const b = { leg, body, weapon: 'twin' }, u = spawnUnit(world, 0, 0, b, at)!, v = new UnitView(b, 0, at)
    return (t: number) => { change(u, t); for (let i = 0; i < 20; i++) { v.sync(u, t); v.update(0.05, 1, t + i * 0.05) } return { y: v.mech.position.y, low: v.mech.getObjectByName('lower')!.position.y, pitch: v.mech.getObjectByName('lower')!.rotation.x } }
  }
  const hop = show('hopper', 'herald', (u, t) => { u.hop = t < 0.6 ? { from: at, to: at, at: 0 } : null })
  expect(hop(0.3).y).toBeGreaterThan(1.6); expect(hop(0.05).y).toBeLessThan(0.9); expect(hop(0.7).y).toBeCloseTo(0)
  const crab = show('crab', 'porter', (u, t) => { u.dug = t > 1 }), up = crab(0).low
  expect(crab(2).low).toBeLessThan(up - 0.08); expect(crab(0).low).toBeCloseTo(up, 2)
  const track = show('track', 'porter', (u, t) => { u.dash = t < 1 ? { target: 1, go: 0.25, until: 2 } : null })
  expect(track(0).pitch).toBeLessThan(-0.05); expect(track(0.5).pitch).toBeGreaterThan(0.05); expect(track(3).pitch).toBeCloseTo(0, 1)
})
test('물러나거나 밀릴 때는 등을 돌리지 않는다', () => {
  const world = createWorld([[], []], 1), b = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
  for (const how of ['sway', 'knock', 'walk']) {
    const u = spawnUnit(world, 0, 0, b, { x: 10, y: 10 })!, v = new UnitView(b, 0, u.pos), was = v.heading
    if (how === 'sway') u.sway = { home: { x: 10, y: 10 }, out: { x: 8, y: 10 }, back: false }
    if (how === 'knock') u.knock = { x: -1, y: 0, left: 1 }
    for (let i = 0; i < 8; i++) { u.pos = { x: u.pos.x - 0.2, y: 10 }; v.sync(u, 1); v.update(0.05, 1, 1 + i * 0.05) }
    expect(Math.abs(v.heading - was) < 0.01, how).toBe(how !== 'walk')
  }
})
