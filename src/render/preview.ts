import * as THREE from 'three'
import type { Build } from '../sim/assembly.ts'
import { createRange, FIRE_SECONDS, RANGE_TARGET, type Firing } from '../sim/testfire.ts'
import { explodes, FIXED, steady, heatOf } from '../sim/combat.ts'
import { step, TICK } from '../sim/world.ts'
import type { Sound } from '../sound.ts'
import { Effects } from './effects.ts'
import { buildMech, TWIN } from './mech.ts'
import { poseMech, REST } from './motion.ts'
import { platform } from './scenery.ts'
import { AIR_Y, releaseUnits, UnitView } from './unitView.ts'

export type Preview = {
  show(b: Partial<Build>): void
  /** 표적을 세워 5초 동안 쏜다. 끝까지 쏘면 onDone을 부르고, 도중에 멈추면 부르지 않는다. */
  fire(b: Build, onDone: () => void): void
  stop(): void
  dispose(): void
}
type Range = Firing & { as: UnitView[]; bs: UnitView[]; fx: Effects; scene: THREE.Scene; clock: number; acc: number; quiet: number; gap: number; onDone: () => void }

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

/** 조립실 가운데에서 천천히 도는 로봇과 시험 사격장. 끌어서 돌릴 수 있다. WebGL을 못 쓰면 null. */
export function createPreview(host: HTMLElement, sound: Sound): Preview | null {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return null }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.shadowMap.enabled = true
  host.prepend(renderer.domElement)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80)
  light(scene, new THREE.Vector3(), 2)
  const disc = platform(1.35)
  disc.position.y = -0.06; disc.receiveShadow = true
  scene.add(disc)
  let mech = new THREE.Group(), shown = '', build: Partial<Build> = {}, angle = 0.5, dragging = false, raf = 0, last = performance.now(), clock = 0
  let range: Range | null = null
  scene.add(mech)
  const down = () => { dragging = true }, up = () => { dragging = false }
  const drag = (e: PointerEvent) => { if (dragging) angle += e.movementX * 0.012 }
  renderer.domElement.addEventListener('pointerdown', down)
  addEventListener('pointerup', up); addEventListener('pointermove', drag)
  const aimCamera = () => {
    if (!range) { camera.position.set(0, 2.1, 5.4); camera.lookAt(0, 0.62, 0); return }
    const half = Math.tan(THREE.MathUtils.degToRad(15)) * camera.aspect, d = Math.max(8, (range.gap / 2 + 1.7) / half)
    const x = range.shooters[0].pos.x + range.gap / 2, z = range.shooters[0].pos.y, y = range.bs[0].air ? 1.5 : 1
    camera.position.set(x - d * 0.12, y + d * 0.3, z + d * 0.95); camera.lookAt(x, y, z)
  }
  const fit = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); aimCamera()
  })
  fit.observe(host)

  const stop = () => {
    if (!range) return
    range.fx.dispose()
    range.scene.traverse(o => { if (o instanceof THREE.Mesh && o.name === 'floor') { o.geometry.dispose(); (o.material as THREE.Material).dispose() } if (o instanceof THREE.Light) o.dispose() })
    range = null
    for (const n of host.querySelectorAll('.dmg')) n.remove()
    aimCamera()
  }
  const damage = (at: THREE.Vector3, amount: number, bounced: boolean) => {
    const p = at.clone().project(camera), n = document.createElement('span')
    n.className = bounced ? 'dmg num weak' : 'dmg num'
    n.textContent = String(Math.max(1, Math.round(amount)))
    n.style.left = `${((p.x + 1) / 2) * host.clientWidth + (Math.random() - 0.5) * 36}px`; n.style.top = `${((1 - p.y) / 2) * host.clientHeight}px`
    n.onanimationend = () => n.remove()
    host.append(n)
  }
  const tick = (r: Range) => {
    if (r.w.time > FIRE_SECONDS) for (const u of r.shooters) u.cooldown = 1e6
    step(r.w, [[], []]); r.as.forEach((a, i) => { a.sync(r.shooters[i], r.w.time); a.heat = heatOf(r.w, r.shooters[i]) }); r.bs.forEach((b, i) => b.sync(r.targets[i], r.w.time))
    for (const e of r.w.events) {
      const from = 'from' in e ? e.from : r.shooters[0].pos, toward = (p: { x: number; y: number }) => Math.atan2(p.x - from.x, p.y - from.y)
      const viewOf = (id: number) => r.bs[r.targets.findIndex(t => t.id === id)], at = (id: number) => { const b = viewOf(id); return new THREE.Vector3(b.root.position.x, b.air ? AIR_Y + 0.45 : 0.75, b.root.position.z) }
      if (e.t === 'shot') {
        const a = r.as[r.shooters.findIndex(u => u.id === e.by)], aim = toward(e.to)
        if (!a) continue
        a.fire(aim, r.clock, e.weapon === 'twin' && e.aims[1] ? toward(e.aims[1].to) : aim)
        const points = a.muzzles()
        if (e.weapon === 'twin' && e.aims[1]) e.aims.forEach((a, i) => r.fx.muzzle([points[i % points.length]], toward(a.to), e.weapon)); else r.fx.muzzle(points, aim, e.weapon)
        sound.play(`shot-${e.weapon}`)
        if (a.heat > 0.8) r.fx.steam(points[0])
        e.aims.forEach((a, i) => {
          const p = points[i % points.length], end = at(a.target)
          if (a.flight) return r.fx.shell(p, FIXED.has(e.weapon) ? () => new THREE.Vector3(a.to.x, 0.15, a.to.y) : () => at(a.target), e.weapon, a.flight, e.splash, () => sound.play(e.weapon === 'frost' ? 'freeze' : e.weapon === 'siege' ? 'blast-big' : 'blast-small', { gain: 0.7, pan: 0.3 }), e.aims.length > 1 ? (i - 1.5) * 0.9 : 0)
          if (e.weapon === 'sniper') end.x += 3
          for (const q of e.aims.length > 1 ? [p] : points) r.fx.tracer(q, end, e.weapon, r.as[0].heat)
        })
      } else if (e.t === 'hit') {
        const b = viewOf(e.target), p = at(e.target), aim = toward(e.to)
        if (!steady(e.weapon)) b.hit(e.from, r.clock, !e.bounced)
        if (e.weapon === 'drill') b.hold(r.clock)
        damage(p.clone().setY(p.y + 0.6), e.amount, e.bounced)
        p.x -= 0.25
        if (e.weapon === 'flame') continue
        if (e.bounced && !steady(e.weapon)) { r.fx.bounce(p, aim); sound.play('bounce') } else if (!explodes(e.weapon)) { r.fx.impact(p, aim, e.weapon); if (!steady(e.weapon)) sound.play('hit') }
      } else if (e.t === 'warn') r.fx.warn(new THREE.Vector3(e.pos.x, 0, e.pos.y), e.radius, e.time, 0x6fb0f2)
      else if (e.t === 'fire') { r.fx.burn(new THREE.Vector3(e.pos.x, 0.03, e.pos.y), e.radius, e.time); sound.play('burn') }
    }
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
    if (!dragging && !still) angle += dt * 0.45
    mech.rotation.y = angle
    for (const [i, m] of (mech.userData.twins as THREE.Object3D[] | undefined ?? [mech]).entries()) poseMech(m, build.leg, build.weapon, REST, still ? 0 : clock + i)
    renderer.render(scene, camera)
  }
  aimCamera()
  raf = requestAnimationFrame(frame)
  return {
    show(b) {
      const key = [b.leg, b.body, b.weapon, b.support, b.support2].join()
      if (key === shown) return
      stop()
      shown = key; build = { ...b }
      scene.remove(mech); mech = pose(b); scene.add(mech)
    },
    fire(b, onDone) {
      stop()
      const kind = createRange(b, 'ground') ? 'ground' : 'air', r = createRange(b, kind)
      if (!r) return
      const field = new THREE.Scene(), gap = r.targets[1].pos.x - r.shooters[0].pos.x, mid = new THREE.Vector3(r.shooters[0].pos.x + gap / 2, 0, r.shooters[0].pos.y)
      light(field, mid, gap / 2 + 3)
      for (const u of [r.shooters[0], ...r.targets]) {
        const o = platform(1)
        o.name = 'floor'; o.position.set(u.pos.x, -0.06, u.pos.y); o.receiveShadow = true; field.add(o)
      }
      const as = r.shooters.map(u => new UnitView(b, 0, u.pos)), bs = r.targets.map(t => new UnitView(RANGE_TARGET[kind], 1, t.pos))
      field.add(...as.map(a => a.root), ...bs.map(b => b.root))
      for (const [i, u] of r.shooters.entries()) u.cooldown = 0.5 + i * 0.15 // 표적을 알아볼 틈을 준다
      range = { ...r, as, bs, fx: new Effects(field), scene: field, clock: 0, acc: 0, quiet: 0, gap, onDone }
      aimCamera()
    },
    stop,
    dispose() {
      stop()
      cancelAnimationFrame(raf); fit.disconnect()
      removeEventListener('pointerup', up); removeEventListener('pointermove', drag)
      releaseUnits(); disc.geometry.dispose(); disc.material.dispose()
      scene.traverse(o => { if (o instanceof THREE.Light) o.dispose() })
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}
