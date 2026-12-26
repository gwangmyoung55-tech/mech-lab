import * as THREE from 'three'
import type { Build } from '../sim/assembly.ts'
import { buildMech, releaseMechs } from './mech.ts'

export type Preview = { show(b: Partial<Build>): void; dispose(): void }

/** 조립실 가운데에서 천천히 도는 로봇. 끌어서 돌릴 수 있다. WebGL을 못 쓰면 null. */
export function createPreview(host: HTMLElement): Preview | null {
  let renderer: THREE.WebGLRenderer
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return null }
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.shadowMap.enabled = true
  host.prepend(renderer.domElement)
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50)
  camera.position.set(0, 2.1, 5.4)
  camera.lookAt(0, 0.62, 0)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d9a7b, 2.2))
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.4)
  sun.position.set(2.5, 5, 3); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 })
  scene.add(sun)
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.42, 0.12, 48), new THREE.MeshLambertMaterial({ color: 0xb4ba9f }))
  disc.position.y = -0.06; disc.receiveShadow = true
  scene.add(disc)
  let mech = new THREE.Group(), angle = 0.5, dragging = false, raf = 0, last = performance.now()
  scene.add(mech)
  const down = () => { dragging = true }, up = () => { dragging = false }
  const drag = (e: PointerEvent) => { if (dragging) angle += e.movementX * 0.012 }
  renderer.domElement.addEventListener('pointerdown', down)
  addEventListener('pointerup', up); addEventListener('pointermove', drag)
  const fit = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix()
  })
  fit.observe(host)
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame)
    if (!dragging && !still) angle += Math.min(0.1, (t - last) / 1000) * 0.45
    last = t; mech.rotation.y = angle
    renderer.render(scene, camera)
  }
  raf = requestAnimationFrame(frame)
  return {
    show(b) { scene.remove(mech); mech = buildMech(b, 0); scene.add(mech) },
    dispose() {
      cancelAnimationFrame(raf); fit.disconnect()
      removeEventListener('pointerup', up); removeEventListener('pointermove', drag)
      releaseMechs(); disc.geometry.dispose(); disc.material.dispose(); sun.dispose()
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}
