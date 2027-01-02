import * as THREE from 'three'
import { BASE_PARTS, baseKindOf, baseStats, DEFAULT_BASE, type BaseBuild } from '../data/baseParts.ts'
import type { Build } from '../sim/assembly.ts'
import { createRange, FIRE_SECONDS, RANGE_TARGET, type Firing } from '../sim/testfire.ts'
import { explodes, FIXED, steady, heatOf } from '../sim/combat.ts'
import { spawnUnit, step, TICK, type Unit } from '../sim/world.ts'
import { TRAITS, WEAPONS } from '../data/parts.ts'
import type { Sound } from '../sound.ts'
import { Effects } from './effects.ts'
import { buildMech, TWIN } from './mech.ts'
import { poseMech, REST } from './motion.ts'
import { BaseMotion, hopPose } from './baseMotion.ts'
import { PAINTS } from './paint.ts'
import { baseModel, hangar, platform, skyline } from './scenery.ts'
import { AIR_Y, releaseUnits, UnitView } from './unitView.ts'

export type Preview = {
  /** 부대를 한 줄로 세운다. at은 view 너비에서의 자리(0–1), need는 보여야 하는 너비 */
  line(units: { at: number; build: Build }[], need: number): void
  show(b: Partial<Build>): void
  /** 표적을 세워 5초 동안 쏜다. 끝까지 쏘면 onDone을 부르고, 도중에 멈추면 부르지 않는다. */
  fire(b: Build, onDone: () => void): void
  stop(): void
  /** 조립한 기지를 세운다. */
  fort(b: BaseBuild): void
  /** 기지가 날아올랐다 내리거나(fly) 표적을 쏜다(fire). 끝나면 onDone */
  act(what: 'fly' | 'fire', onDone: () => void): void
  /** 기지 부품 하나의 그림 */
  snapBase(id: string): string
  /** 조립한 모습이나 부품 하나를 작은 그림으로 찍는다. */
  snap(b: Partial<Build>): string
  dispose(): void
}
type Range = Firing & { as: UnitView[]; bs: UnitView[]; fx: Effects; scene: THREE.Scene; clock: number; acc: number; quiet: number; /** 도중에 이만큼(배)으로 다친다 */ wound: number; /** 도중에 표적이 쏜다 */ hostile: boolean; /** 도중에 표적 하나가 부서진다 */ prey: boolean; /** 구경 온 아군까지 넣은 유닛 */ mine: Unit[]; gap: number; onDone: () => void }

function light(scene: THREE.Scene, at: THREE.Vector3, size: number): void {
  scene.add(new THREE.HemisphereLight(0xeaf2fa, 0x6f7a85, 2.4))
  const sun = new THREE.DirectionalLight(0xfff4e4, 2.8)
  sun.position.copy(at).add(new THREE.Vector3(2.5, 5, 3)); sun.target.position.copy(at)
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size })
  scene.add(sun, sun.target)
}

/** 받침 위의 모습. 보초는 작은 둘이 나란히 선다. */
function pose(b: Partial<Build>): THREE.Group {
  if (b.body !== 'sentry') return buildMech(b, 0)
  const g = new THREE.Group(), twins = [-0.62, 0.62].map(x => { const m = buildMech(b, 0); m.position.x = x; m.scale.setScalar(TWIN); return m })
  g.add(...twins); g.userData.twins = twins
  return g
}

/** 시험 사격 도중에 다친 모습을 보여 줄 몸통과 남길 체력(배) */
const WOUND: Record<string, number> = { brawler: 0.4, turtle: 0.3 }
/** 숨어 있는 모습이 보이도록 도깨비 앞의 표적을 물리는 거리 */
const LURK = 4.4
/** 맞아야 행동이 보이는 몸통 */
const HIT = new Set(['urchin', 'jar'])
/** 북잡이 곁에서 함께 쏘는 아군 */
const MATE: Build = { leg: 'biped', body: 'sentry', weapon: 'rapid' }
/** 변신 보기: 떠오르고, 떠 있고, 내려앉는 시간(초). 쏘기 보기의 길이 */
const SHOW = [3, 3.2, 2], SHOOT = 5
const SNAP = { w: 352, h: 264 }, HALF = Math.tan(THREE.MathUtils.degToRad(15))
const snaps = new Map<string, string>()
const buildKey = (b: Partial<Build>): string => [b.leg, b.body, b.weapon, b.support, b.support2].join()
function photoBooth(): THREE.Scene {
  const booth = new THREE.Scene()
  booth.add(new THREE.HemisphereLight(0xf2f8ff, 0x8793a0, 3.4), new THREE.DirectionalLight(0xfff4e4, 3.2).translateX(2).translateZ(3))
  return booth
}
/** 물건 하나를 부품 그림 크기로 찍어 key로 기억한다. */
function takePhoto(renderer: THREE.WebGLRenderer, booth: THREE.Scene, key: string, make: () => THREE.Object3D, close = 1): string {
  const had = snaps.get(key)
  if (had) return had
  const mech = make(), box = new THREE.Box3().setFromObject(mech), { w, h } = SNAP, k = renderer.getPixelRatio()
  if (box.isEmpty()) return ''
  const { center, radius } = box.getBoundingSphere(new THREE.Sphere()), eye = new THREE.PerspectiveCamera(24, w / h, 0.1, 40)
  eye.position.copy(center).add(new THREE.Vector3(0.62, 0.38, 0.9).normalize().multiplyScalar(Math.max(0.3, radius) * 4.1)); eye.lookAt(center)
  // 그림에 꽉 차게 맞춘다
  eye.updateMatrixWorld(); eye.updateProjectionMatrix()
  const flat = new THREE.Box2()
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const p = new THREE.Vector3(x, y, z).project(eye); flat.expandByPoint(new THREE.Vector2(p.x, p.y)) }
  const mid = flat.getCenter(new THREE.Vector2()), size = flat.getSize(new THREE.Vector2()), zoom = Math.min(1.9, 1.96 / Math.max(size.x, size.y)) * close
  eye.projectionMatrix.premultiply(new THREE.Matrix4().makeTranslation(-mid.x, -mid.y, 0)).premultiply(new THREE.Matrix4().makeScale(zoom, zoom, 1))
  booth.add(mech); renderer.setViewport(0, 0, w / k, h / k); renderer.render(booth, eye); booth.remove(mech)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  c.getContext('2d')!.drawImage(renderer.domElement, 0, renderer.domElement.height - h, w, h, 0, 0, w, h)
  const url = c.toDataURL()
  snaps.set(key, url)
  return url
}
/** 전투의 생산 카드에 넣을 유닛 그림. 찍어 둔 것이 없을 때만 그리는 도구를 잠깐 만든다. 못 그리면 빈 글자 */
export function unitPhotos(builds: (Build | null)[]): string[] {
  if (builds.some(b => b && !snaps.has(buildKey(b)))) {
    let renderer: THREE.WebGLRenderer
    try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return builds.map(() => '') }
    renderer.setSize(SNAP.w, SNAP.h, false)
    const booth = photoBooth()
    for (const b of builds) if (b) takePhoto(renderer, booth, buildKey(b), () => pose(b))
    renderer.dispose(); renderer.forceContextLoss()
  }
  return builds.map(b => (b && snaps.get(buildKey(b))) ?? '')
}

/**
 * 조립실 가운데에서 천천히 도는 로봇과 시험 사격장. 끌어서 돌릴 수 있다. WebGL을 못 쓰면 null.
 * 장면은 host 전체에 그리고, 로봇은 패널에 가리지 않는 자리(view) 가운데에 맞춘다.
 */
export function createPreview(host: HTMLElement, view: HTMLElement, sound: Sound): Preview | null {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return null }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.shadowMap.enabled = true
  host.prepend(renderer.domElement)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80)
  light(scene, new THREE.Vector3(), 2)
  const booth = photoBooth()
  const disc = platform(1.35)
  disc.position.y = -0.06; disc.receiveShadow = true
  const hall = hangar()
  scene.add(disc, hall)
  let fort: { scene: THREE.Scene; fx: Effects; root: THREE.Group; motion: BaseMotion; kit: BaseBuild; key: string; foes: THREE.Group[]; act: 'fly' | 'fire' | null; t: number; next: number; done: () => void } | null = null
  let mech = new THREE.Group(), shown = '', build: Partial<Build> = {}, angle = 0.5, dragging = false, raf = 0, last = performance.now(), clock = 0
  let range: Range | null = null, row: { scene: THREE.Scene; spots: { at: number; build: Build; mech: THREE.Group; disc: THREE.Object3D }[]; need: number } | null = null
  scene.add(mech)
  const down = () => { dragging = true }, up = () => { dragging = false }
  const drag = (e: PointerEvent) => { if (dragging) angle += e.movementX * 0.012 }
  renderer.domElement.addEventListener('pointerdown', down)
  addEventListener('pointerup', up); addEventListener('pointermove', drag)
  const aimCamera = () => {
    const { clientWidth: w, clientHeight: h } = host, a = host.getBoundingClientRect(), v = view.getBoundingClientRect()
    if (!w || !h || !v.width || !v.height) return
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(HALF * h / v.height)); camera.aspect = w / h
    camera.setViewOffset(w, h, w / 2 - (v.left - a.left + v.width / 2), h / 2 - (v.top - a.top + v.height / 2), w, h)
    if (fort) {
      // 떠오르거나 쏠 때는 물러나서 위와 앞을 함께 보여 준다
      const wide = v.width / v.height, d = Math.max(fort.act ? 15 : 12.5, (fort.act === 'fire' ? 18 : 13) / wide), x = fort.act === 'fire' ? 2.6 : 0
      camera.position.set(x, d * 0.46, d); camera.lookAt(x, fort.act === 'fly' ? 2 : 1.3, 0)
      return
    }
    if (row) {
      const wide = 2 * HALF * v.width / v.height, d = Math.max(row.need / wide, 2.5 / (2 * HALF))
      camera.position.set(0, 1.12 + d * 0.1, d); camera.lookAt(0, 1.12, 0)
      for (const s of row.spots) s.mech.position.x = s.disc.position.x = (s.at - 0.5) * d * wide
      return
    }
    if (!range) { camera.position.set(0, 2.1, 5.4); camera.lookAt(0, 0.62, 0); return }
    const half = HALF * v.width / v.height, d = Math.max(8, (range.gap / 2 + 1.7) / half)
    const x = range.shooters[0].pos.x + range.gap / 2, z = range.shooters[0].pos.y, y = range.bs[0].air ? 1.5 : 1
    camera.position.set(x - d * 0.12, y + d * 0.3, z + d * 0.95); camera.lookAt(x, y, z)
  }
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false); aimCamera()
  }
  const fit = new ResizeObserver(resize)
  fit.observe(host); fit.observe(view); resize()

  const stop = () => {
    if (fort?.act) { fort.act = null; for (const m of fort.foes) m.visible = false; fort.motion.aim(null); aimCamera() }
    if (!range) return
    range.fx.dispose()
    range.scene.traverse(o => { if (o instanceof THREE.Mesh && o.name === 'floor') { o.geometry.dispose(); (o.material as THREE.Material).dispose() } if (o instanceof THREE.Light) o.dispose() })
    range = null
    hall.position.set(0, 0, 0); scene.add(hall)
    for (const n of host.querySelectorAll('.dmg')) n.remove()
    aimCamera()
  }
  const damage = (at: THREE.Vector3, amount: number, bounced: boolean) => label(at, String(Math.max(1, Math.round(amount))), bounced ? 'dmg num weak' : 'dmg num')
  const label = (at: THREE.Vector3, text: string, kind: string) => {
    const p = at.clone().project(camera), n = document.createElement('span')
    n.className = kind; n.textContent = text
    n.style.left = `${((p.x + 1) / 2) * host.clientWidth + (Math.random() - 0.5) * 36}px`; n.style.top = `${((1 - p.y) / 2) * host.clientHeight}px`
    n.onanimationend = () => n.remove()
    host.append(n)
  }
  const tick = (r: Range) => {
    if (r.w.time > FIRE_SECONDS) for (const u of [...r.mine, ...r.targets]) u.cooldown = 1e6
    if (r.hostile && r.w.time > FIRE_SECONDS * 0.2) { for (const t of r.targets) { t.cooldown = 0; if (r.mine[0].stats.shield) t.stats = { ...t.stats, attack: 40 } } r.hostile = false }
    if (r.wound && r.w.time > FIRE_SECONDS * 0.4) { for (const u of r.shooters) u.hp = u.stats.hp * r.wound; r.wound = 0 }
    step(r.w, [[], []])
    for (const u of r.w.units) if (u.hive !== null && !r.mine.includes(u)) { const v = new UnitView({ leg: '', body: 'drone', weapon: 'drone' }, 0, u.pos); r.mine.push(u); r.as.push(v); r.scene.add(v.root) }
    if (r.prey && r.w.time > FIRE_SECONDS * 0.3) { r.targets[0].hp = 1; r.prey = false } // 고물상이 주울 적 하나
    r.as.forEach((a, i) => { a.sync(r.mine[i], r.w.time); a.heat = heatOf(r.w, r.mine[i]) }); r.bs.forEach((b, i) => b.sync(r.targets[i], r.w.time))
    for (const e of r.w.events) {
      const from = 'from' in e ? e.from : r.shooters[0].pos, toward = (p: { x: number; y: number }) => Math.atan2(p.x - from.x, p.y - from.y)
      const viewOf = (id: number) => r.bs[r.targets.findIndex(t => t.id === id)] ?? r.as[r.mine.findIndex(u => u.id === id)], at = (id: number) => { const b = viewOf(id); return new THREE.Vector3(b.root.position.x, 0.75 + (AIR_Y - 0.3) * b.level(b.air), b.root.position.z) }
      if (e.t === 'shot') {
        const a = viewOf(e.by ?? 0), aim = toward(e.to)
        if (!a) continue
        a.fire(aim, r.clock, e.weapon === 'twin' && e.aims[1] ? toward(e.aims[1].to) : aim)
        const points = a.muzzles()
        if (e.weapon === 'twin' && e.aims[1]) e.aims.forEach((a, i) => r.fx.muzzle([points[i % points.length]], toward(a.to), e.weapon)); else r.fx.muzzle(points, aim, e.weapon)
        sound.play(`shot-${e.weapon}`)
        if (a.heat > 0.8) r.fx.steam(points[0])
        e.aims.forEach((a, i) => {
          const p = points[i % points.length], end = at(a.target)
          if (e.weapon === 'fist') { const s = r.w.shells.find(s => s.id === a.shell); if (s) r.fx.fist(p, () => (r.w.shells.includes(s) ? new THREE.Vector3(s.pos.x, p.y, s.pos.y) : null)); return }
          if (a.flight) return r.fx.shell(p, FIXED.has(e.weapon) ? () => new THREE.Vector3(a.to.x, 0.15, a.to.y) : () => at(a.target), e.weapon, a.flight, e.splash, () => sound.play(e.weapon === 'frost' ? 'freeze' : e.weapon === 'siege' ? 'blast-big' : 'blast-small', { gain: 0.7, pan: 0.3 }), e.aims.length > 1 ? (i - 1.5) * 0.9 : 0)
          if (e.weapon === 'sniper') end.x += 3
          if (e.weapon === 'hammer') end.x = Math.max(end.x, p.x + WEAPONS.hammer.range)
          for (const q of e.aims.length > 1 ? [p] : points) r.fx.tracer(q, end, e.weapon, r.as[0].heat)
        })
      } else if (e.t === 'hit') {
        const b = viewOf(e.target), p = at(e.target), aim = toward(e.to)
        if (!steady(e.weapon)) b.hit(e.from, r.clock, !e.bounced)
        if (e.weapon === 'drill') b.hold(r.clock)
        if (e.side === 1) damage(p.clone().setY(p.y + 0.6), e.amount, e.bounced)
        p.x -= 0.25
        if (e.weapon === 'flame') continue
        if (e.bounced && !steady(e.weapon)) { r.fx.bounce(p, aim); sound.play('bounce') } else if (!explodes(e.weapon)) { r.fx.impact(p, aim, e.weapon); if (!steady(e.weapon)) sound.play('hit') }
      } else if (e.t === 'death') {
        const b = viewOf(e.id)
        if (b) { b.root.visible = false; r.fx.explode(b.root.position.clone().setY(0.6), 0.3, 0xe0672e); sound.play('blast-small') }
      } else if (e.t === 'scrap') {
        const a = viewOf(e.id), top = () => a.root.position.clone().setY((a.air ? AIR_Y : 0) + 0.8)
        r.fx.scrap(new THREE.Vector3(e.from.x, 0.5, e.from.y), top); label(top().setY(top().y + 0.7), `+${Math.round(e.amount)}`, 'dmg num gain'); sound.play('scrap')
      } else if (e.t === 'body') {
        const a = r.as[r.mine.findIndex(u => u.id === e.id)], p = new THREE.Vector3(e.pos.x, 0.12, e.pos.y), top = p.clone().setY((a?.air ? AIR_Y : 0) + 1.2)
        if (a && e.act === 'thorn') { a.prick(r.clock); r.fx.spines(p.setY(0.75), new THREE.Vector3(e.from.x, 0.75, e.from.y)); sound.play('thorn') }
        if (a && e.act === 'reveal') { r.fx.pulse(p, 1.2, 0xb79cff, 0.5); r.fx.shimmer(top.setY(top.y - 0.4)); sound.play('reveal') }
        if (e.act === 'launch') { r.fx.steam(new THREE.Vector3(e.pos.x, AIR_Y, e.pos.y)); sound.play('launch') }
        if (a && e.act === 'crack') { r.fx.shatter(top.setY(top.y - 0.4)); sound.play('crack') }
        if (a && e.act === 'taunt') r.fx.pulse(p, 1.6, 0xff7a4a, 0.7, true)
        if (a && e.act === 'aim') r.fx.pulse(p, 0.8, 0x8fe6ff, 0.45, true)
        if (a && e.act === 'drum') { a.beat(r.clock); r.fx.pulse(p, TRAITS.drumReach, 0xffc65c, 0.7, true); sound.play('drum') }
        if (!a || (e.act !== 'rage' && e.act !== 'shut' && e.act !== 'open')) continue
        r.fx.pulse(p, 1, e.act === 'rage' ? 0xff4a1c : 0x9fe0ff, 0.45); r.fx.steam(top); sound.play(e.act)
      } else if (e.t === 'warn') r.fx.warn(new THREE.Vector3(e.pos.x, 0, e.pos.y), e.radius, e.time, 0x6fb0f2)
      else if (e.t === 'fire') { r.fx.burn(new THREE.Vector3(e.pos.x, 0.03, e.pos.y), e.radius, e.time); sound.play('burn') }
    }
  }
  /** 기지를 돌리고, 변신시키고, 쏘게 한다. */
  const playFort = (f: NonNullable<typeof fort>, dt: number) => {
    if (!dragging && !still && f.act !== 'fire') angle += dt * 0.35
    f.t += dt
    let k = 0, push = 0, landing = false, hop: { y: number; out: number } | undefined, trip = 0, roll = 0
    const { way, rise: up0, land: down0 } = baseStats(f.kit), moves = way === 'leap' ? 2 * (up0 + 0.9 + down0 + 0.5) : way === 'roll' ? 6 : SHOW[0] + SHOW[1] + SHOW[2]
    f.root.position.set(0, 0, 0)
    if (f.act === 'fly' && way === 'roll') { // 앞뒤로 굴러 보인다
      const t = f.t / moves; trip = Math.sin(t * Math.PI * 2) * 1.6; roll = Math.sin(Math.min(1, t) * Math.PI)
      f.root.position.set(Math.cos(angle - 1) * trip, 0, -Math.sin(angle - 1) * trip)
      if (Math.random() < dt * 10) f.fx.dust(new THREE.Vector3(f.root.position.x + (Math.random() - 0.5) * 3, 0.1, f.root.position.z + (Math.random() - 0.5) * 3))
    } else if (f.act === 'fly' && way === 'leap') { // 제자리에서 두 번 뛴다
      const t = f.t % (moves / 2)
      hop = t < up0 ? hopPose('rise', t, up0, down0, 0) : t < up0 + 0.9 ? hopPose('fly', 0, up0, down0, (t - up0) / 0.9) : hopPose('land', t - up0 - 0.9, up0, down0, 1)
      if (hop.y > 0) hop.y *= 0.55 // 화면 밖으로 나가지 않게
      if (t >= up0 + 0.9 + down0 && t - dt < up0 + 0.9 + down0) { const at = new THREE.Vector3(0, 0.1, 0); f.fx.pulse(at, 4.5, 0xffd9a0, 0.5); for (let i = 0; i < 40; i++) f.fx.downwash(at, 2); sound.play('base-slam') }
    } else if (f.act === 'fly') {
      const [rise, hold, land] = SHOW
      k = f.t < rise ? f.t / rise : f.t < rise + hold ? 1 : Math.max(0, 1 - (f.t - rise - hold) / land)
      push = THREE.MathUtils.smoothstep(f.t, rise * 0.8, rise + 0.6) * k; landing = f.t > rise + hold
    }
    f.root.rotation.y = f.act === 'fire' ? 0 : angle - 1
    if (f.act === 'fire') {
      const gun = baseStats(f.kit).gun, up = gun.airAttack ? 2.4 : 0, at = f.foes[0].position
      f.motion.aim(new THREE.Vector3(at.x, 0, at.z))
      for (const [i, m] of f.foes.entries()) { m.position.y = up; poseMech(m.children[0] as THREE.Group, up ? RANGE_TARGET.air.leg : RANGE_TARGET.ground.leg, up ? RANGE_TARGET.air.weapon : RANGE_TARGET.ground.weapon, REST, still ? 0 : clock + i) }
      if (f.t >= f.next && f.t < SHOOT) {
        f.next = f.t + gun.interval
        const points = f.motion.fire(new THREE.Vector3(at.x, 0, at.z), clock), aim = Math.PI / 2, ends = (gun.all ? f.foes : [f.foes[0]]).map(m => m.position.clone().setY(up + 0.6))
        f.fx.muzzle(points, aim, gun.look); sound.play(gun.look === 'base' ? 'shot-twin' : `shot-${gun.look}`)
        for (const end of ends) if (gun.flight) f.fx.shell(points[0], () => end, gun.look, gun.flight, gun.splash, () => sound.play('blast-small'))
        else { for (const p of points) f.fx.tracer(p, end, gun.look); if (gun.look !== 'flame') f.fx.impact(end, aim, gun.look) }
      }
    }
    f.motion.pose(k, still ? 0 : clock, { hop, trip, roll, push, landing, dt, clock })
    f.fx.update(dt)
    if (f.act && f.t > (f.act === 'fly' ? moves : SHOOT + 0.8)) endAct()
  }
  const endAct = () => {
    if (!fort?.act) return
    if (fort.act === 'fire') angle = 1
    const { done } = fort
    fort.act = null; for (const m of fort.foes) m.visible = false
    fort.motion.aim(null); aimCamera(); done()
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame)
    const dt = Math.min(0.1, (t - last) / 1000)
    last = t; clock += dt
    if (range) {
      const r = range
      r.clock += dt; r.acc += dt
      while (r.acc >= TICK) { r.acc -= TICK; tick(r) }
      for (const a of r.as) a.update(dt, r.acc / TICK, r.clock); for (const b of r.bs) { b.update(dt, r.acc / TICK, r.clock); b.showAils(r.fx, dt, r.clock); if (b.held(r.clock)) r.fx.grind(new THREE.Vector3(b.root.position.x - 0.3, 0.75, b.root.position.z), dt) } r.fx.update(dt)
      renderer.render(r.scene, camera)
      if (r.w.time > FIRE_SECONDS && !r.w.shells.length && !r.w.fires.length && (r.quiet += dt) > 0.9) { stop(); r.onDone() }
      return
    }
    if (row) {
      for (const [i, s] of row.spots.entries()) for (const [j, m] of (s.mech.userData.twins as THREE.Object3D[] | undefined ?? [s.mech]).entries()) poseMech(m, s.build.leg, s.build.weapon, REST, still ? 0 : clock + i * 1.7 + j)
      renderer.render(row.scene, camera)
      return
    }
    if (fort) { playFort(fort, dt); renderer.render(fort.scene, camera); return }
    if (!dragging && !still) angle += dt * 0.45
    mech.rotation.y = angle
    for (const [i, m] of (mech.userData.twins as THREE.Object3D[] | undefined ?? [mech]).entries()) poseMech(m, build.leg, build.weapon, REST, still ? 0 : clock + i)
    renderer.render(scene, camera)
  }
  const photo = (key: string, make: () => THREE.Object3D, close = 1): string => {
    const url = takePhoto(renderer, booth, key, make, close)
    renderer.setViewport(0, 0, host.clientWidth, host.clientHeight)
    return url
  }
  aimCamera()
  raf = requestAnimationFrame(frame)
  return {
    line(units, need) {
      const yard = new THREE.Scene()
      light(yard, new THREE.Vector3(), 7)
      yard.add(hall, skyline())
      row = { scene: yard, need, spots: units.map(({ at, build }) => {
        const mech = pose(build), pad = disc.clone()
        mech.rotation.y = (0.5 - at) * 0.7 + 0.25; pad.scale.set(0.6, 1, 0.6)
        yard.add(mech, pad)
        return { at, build, mech, disc: pad }
      }) }
      aimCamera()
    },
    show(b) {
      const key = [b.leg, b.body, b.weapon, b.support, b.support2].join()
      if (key === shown) return
      stop()
      shown = key; build = { ...b }
      scene.remove(mech); mech = pose(b); scene.add(mech)
    },
    fire(b, onDone) {
      stop()
      const kind = createRange(b, 'ground') ? 'ground' : 'air', r = createRange(b, kind, undefined, b.body === 'goblin' ? LURK : undefined)
      if (!r) return
      const field = new THREE.Scene(), gap = r.targets[1].pos.x - r.shooters[0].pos.x, mid = new THREE.Vector3(r.shooters[0].pos.x + gap / 2, 0, r.shooters[0].pos.y)
      light(field, mid, gap / 2 + 3)
      hall.position.copy(mid); field.add(hall)
      for (const u of [r.shooters[0], ...r.targets]) {
        const o = platform(1)
        o.name = 'floor'; o.position.set(u.pos.x, -0.06, u.pos.y); o.receiveShadow = true; field.add(o)
      }
      const mates = b.body === 'drummer' ? [spawnUnit(r.w, 0, 0, MATE, { x: r.shooters[0].pos.x - 0.6, y: r.shooters[0].pos.y + 1.9 })!] : [], mine = [...r.shooters, ...mates]
      const as = mine.map((u, i) => new UnitView(i < r.shooters.length ? b : MATE, 0, u.pos)), bs = r.targets.map(t => new UnitView(RANGE_TARGET[kind], 1, t.pos))
      field.add(...as.map(a => a.root), ...bs.map(b => b.root))
      for (const [i, u] of mine.entries()) u.cooldown = (b.body === 'goblin' ? 1.3 : 0.5) + i * 0.15 // 표적을 알아볼 틈을 준다
      range = { ...r, as, bs, fx: new Effects(field), scene: field, clock: 0, acc: 0, quiet: 0, wound: WOUND[b.body] ?? 0, hostile: HIT.has(b.body), prey: b.body === 'junker', mine, gap, onDone }
      aimCamera()
    },
    fort(b) {
      const key = JSON.stringify(b)
      if (fort?.key === key) return
      let { scene: yard, fx, foes } = fort ?? {}
      if (!yard || !fx || !foes) {
        yard = new THREE.Scene(); fx = new Effects(yard)
        light(yard, new THREE.Vector3(), 9)
        const pad = platform(3.3), room = hall.clone(); pad.position.y = -0.06; pad.receiveShadow = true; pad.name = 'floor'; room.scale.setScalar(2.4)
        foes = [[7, 0], [7.5, 1.1], [7.4, -1.2]].map(([x, z]) => { const m = new THREE.Group(); m.position.set(x, 0, z); m.rotation.y = -Math.PI / 2; m.visible = false; return m })
        yard.add(pad, room, ...foes)
      }
      if (fort) yard.remove(fort.root)
      // 표적은 그 포가 쏘는 것으로 바꿔 세운다
      const sky = !!baseStats(b).gun.airAttack
      for (const m of foes) if (m.userData.sky !== sky) { m.clear(); m.add(buildMech(RANGE_TARGET[sky ? 'air' : 'ground'], 1)); m.userData.sky = sky }
      const root = baseModel(0, b)
      yard.add(root)
      fort = { scene: yard, fx, foes, root, motion: new BaseMotion(root, PAINTS[0].main), kit: b, key, act: null, t: 0, next: 0, done: () => {} }
      aimCamera()
    },
    act(what, onDone) {
      if (!fort) return
      fort.act = what; fort.t = 0; fort.next = 0.5; fort.done = onDone
      for (const m of fort.foes) m.visible = what === 'fire'
      aimCamera()
    },
    snapBase(id) {
      const kind = baseKindOf(id), kit: BaseBuild = { ...DEFAULT_BASE, [kind]: id }, flies = kind === 'engine' && baseStats(kit).fly && baseStats(kit).way === 'fly'
      if (kind === 'gear' && !BASE_PARTS.gear[id].price) return ''
      return photo(`base/${id}`, () => {
        const root = baseModel(0, kit)
        new BaseMotion(root, PAINTS[0].main).pose(flies ? 1 : 0, 0, {})
        const gun = kind === 'gun' ? root.getObjectByName('turretA') : null
        root.updateMatrixWorld(true)
        const o = gun ?? root
        if (gun) { gun.removeFromParent(); gun.position.set(0, 0, 0); gun.traverse(m => { m.visible = true }) }
        // 합치기 전의 숨은 조각과 불꽃은 크기를 재는 데 넣지 않는다
        const hidden: THREE.Object3D[] = []
        o.traverse(m => { if (!m.visible || m.name === 'fire') hidden.push(m) })
        for (const m of hidden) m.removeFromParent()
        return o
      }, kind === 'gun' ? 1.1 : 1.45) // 기지는 네모난 자리의 모서리가 비어 있어 더 당겨 찍는다
    },
    stop,
    snap(b) { return photo(buildKey(b), () => pose(b)) },
    dispose() {
      stop()
      fort?.fx.dispose()
      fort?.scene.traverse(o => { if (o instanceof THREE.Mesh && o.name === 'floor') { o.geometry.dispose(); (o.material as THREE.Material).dispose() } if (o instanceof THREE.Light) o.dispose() })
      cancelAnimationFrame(raf); fit.disconnect()
      removeEventListener('pointerup', up); removeEventListener('pointermove', drag)
      releaseUnits(); disc.geometry.dispose(); disc.material.dispose()
      for (const o of hall.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) { o.geometry.dispose(); o.material.dispose() }
      row?.scene.traverse(o => { if (o instanceof THREE.Mesh && o.name === 'sky') { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
      for (const s of [scene, booth, ...(row ? [row.scene] : [])]) s.traverse(o => { if (o instanceof THREE.Light) o.dispose() })
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}
