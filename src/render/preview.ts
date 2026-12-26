import * as THREE from 'three'
import type { Build } from '../sim/assembly.ts'
import { createRange, FIRE_SECONDS, RANGE_TARGET } from '../sim/testfire.ts'
import { step, TICK, type Unit, type World } from '../sim/world.ts'
import type { Sound } from '../sound.ts'
import { Effects } from './effects.ts'
import { buildMech } from './mech.ts'
import { poseMech, REST } from './motion.ts'
import { AIR_Y, releaseUnits, UnitView } from './unitView.ts'

export type Preview = {
  show(b: Partial<Build>): void
  /** 표적을 세워 5초 동안 쏜다. 끝까지 쏘면 onDone을 부르고, 도중에 멈추면 부르지 않는다. */
  fire(b: Build, onDone: () => void): void
  stop(): void
  dispose(): void
}
type Range = { w: World; shooter: Unit; target: Unit; a: UnitView; b: UnitView; fx: Effects; scene: THREE.Scene; clock: number; acc: number; quiet: number; gap: number; onDone: () => void }

function light(scene: THREE.Scene, at: THREE.Vector3, size: number): void {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d9a7b, 2.2))
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.4)
  sun.position.copy(at).add(new THREE.Vector3(2.5, 5, 3)); sun.target.position.copy(at)
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -size, right: size, top: size, bottom: -size })
  scene.add(sun, sun.target)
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
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.42, 0.12, 48), new THREE.MeshLambertMaterial({ color: 0xb4ba9f }))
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
    const x = range.shooter.pos.x + range.gap / 2, z = range.shooter.pos.y, y = range.b.air ? 1.5 : 1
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
    if (r.w.time > FIRE_SECONDS) r.shooter.cooldown = 1e6
    step(r.w, [[], []]); r.a.tick(r.shooter.pos); r.b.tick(r.target.pos)
    for (const e of r.w.events) {
      const aim = Math.PI / 2, at = () => new THREE.Vector3(r.b.root.position.x, r.b.air ? AIR_Y + 0.45 : 0.75, r.b.root.position.z)
      if (e.t === 'shot') {
        r.a.fire(aim, r.clock)
        const points = r.a.muzzles()
        r.fx.muzzle(points, aim, e.weapon); sound.play(`shot-${e.weapon}`)
        if (e.flight) r.fx.shell(points[0], at, e.weapon, e.flight, e.splash, () => sound.play('blast-small', { gain: 0.7, pan: 0.3 }))
        else for (const p of points) r.fx.tracer(p, at(), e.weapon)
      } else if (e.t === 'hit') {
        r.b.hit(e.from, r.clock, !e.bounced)
        damage(at().setY(at().y + 0.6), e.amount, e.bounced)
        const p = at(); p.x -= 0.25
        if (e.bounced) { r.fx.bounce(p, aim); sound.play('bounce') } else if (!['mortar', 'flak'].includes(e.weapon)) { r.fx.impact(p, aim, e.weapon); sound.play('hit') }
      }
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
      r.a.update(dt, r.acc / TICK, r.clock); r.b.update(dt, r.acc / TICK, r.clock); r.fx.update(dt)
      renderer.render(r.scene, camera)
      if (r.w.time > FIRE_SECONDS && !r.w.shells.length && (r.quiet += dt) > 0.9) { stop(); r.onDone() }
      return
    }
    if (!dragging && !still) angle += dt * 0.45
    mech.rotation.y = angle
    poseMech(mech, build.leg, build.weapon, REST, still ? 0 : clock)
    renderer.render(scene, camera)
  }
  aimCamera()
  raf = requestAnimationFrame(frame)
  return {
    show(b) {
      const key = [b.leg, b.body, b.weapon, b.support].join()
      if (key === shown) return
      stop()
      shown = key; build = { ...b }
      scene.remove(mech); mech = buildMech(b, 0); scene.add(mech)
    },
    fire(b, onDone) {
      stop()
      const kind = createRange(b, 'ground') ? 'ground' : 'air', r = createRange(b, kind)
      if (!r) return
      const field = new THREE.Scene(), gap = r.target.pos.x - r.shooter.pos.x, mid = new THREE.Vector3(r.shooter.pos.x + gap / 2, 0, r.shooter.pos.y)
      light(field, mid, gap / 2 + 3)
      for (const u of [r.shooter, r.target]) {
        const o = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.06, 0.12, 40), new THREE.MeshLambertMaterial({ color: 0xb4ba9f }))
        o.name = 'floor'; o.position.set(u.pos.x, -0.06, u.pos.y); o.receiveShadow = true; field.add(o)
      }
      const a = new UnitView(b, 0, r.shooter.pos), t = new UnitView(RANGE_TARGET[kind], 1, r.target.pos)
      field.add(a.root, t.root)
      r.shooter.cooldown = 0.5 // 표적을 알아볼 틈을 준다
      range = { ...r, a, b: t, fx: new Effects(field), scene: field, clock: 0, acc: 0, quiet: 0, gap, onDone }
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
