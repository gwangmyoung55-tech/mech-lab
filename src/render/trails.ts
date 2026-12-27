import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRAITS } from '../data/parts.ts'
import type { Trail } from '../sim/trails.ts'
import type { Side, Vec } from '../sim/world.ts'

const MOST = 256
/** 여덟 줄과 두 겹의 고리로 된 거미줄 */
function web(): THREE.BufferGeometry {
  const r = TRAITS.webReach, parts: THREE.BufferGeometry[] = [], strand = (len: number, x: number, z: number, turn: number) => parts.push(new THREE.PlaneGeometry(len, 0.045).rotateX(-Math.PI / 2).rotateY(turn).translate(x, 0, z))
  for (let i = 0; i < 4; i++) strand(r * 2, 0, 0, (i * Math.PI) / 4)
  for (const k of [0.42, 0.78]) for (let i = 0; i < 8; i++) { const a = ((i + 0.5) * Math.PI) / 4, d = r * k * Math.cos(Math.PI / 8); strand(2 * r * k * Math.sin(Math.PI / 8), Math.cos(a) * d, Math.sin(a) * d, Math.PI / 2 - a) }
  return mergeGeometries(parts)
}
/** 땅에 남은 거미줄과 달팽이 길. 종류와 편마다 한 번에 그린다. */
export class Trails {
  private readonly sets: { kind: Trail['kind']; side: Side; mesh: THREE.InstancedMesh }[]
  private readonly at = new THREE.Matrix4()
  constructor(scene: THREE.Scene, private readonly me: Side, /** 그 지휘관이 우리 편인지 */ private readonly friend = (from: number): boolean => from === me) {
    const shapes = { web: web(), slime: new THREE.CircleGeometry(TRAITS.slimeReach * 0.72, 12).rotateX(-Math.PI / 2) }
    this.sets = (['slime', 'web'] as const).flatMap(kind => ([0, 1] as const).map(side => {
      const mesh = new THREE.InstancedMesh(shapes[kind], new THREE.MeshBasicMaterial({ color: side === me ? 0x8fd0ff : 0xff8f70, transparent: true, opacity: kind === 'web' ? 0.75 : 0.16, depthWrite: false }), MOST)
      mesh.name = `trail-${kind}-${side}`; mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 1; scene.add(mesh)
      return { kind, side, mesh }
    }))
  }
  /** 상대가 남긴 것은 보이는 자리만 그린다. 생길 때 펼쳐지고 사라질 때 오므라든다. */
  draw(trails: Trail[], time: number, see: (p: Vec) => boolean): void {
    for (const { kind, side, mesh } of this.sets) {
      const full = kind === 'web' ? TRAITS.webTime : TRAITS.slimeTime
      let n = 0
      for (const t of trails) {
        if (t.kind !== kind || this.friend(t.from) !== (side === this.me) || n >= MOST || (side !== this.me && !see(t.pos))) continue
        const left = t.until - time, k = Math.max(0.01, Math.min(1, left / 0.6, (full - left) / 0.2 + 0.2))
        mesh.setMatrixAt(n++, this.at.makeRotationY(t.pos.x * 7 + t.pos.y * 3).scale(new THREE.Vector3(k, 1, k)).setPosition(t.pos.x, kind === 'web' ? 0.06 : 0.045, t.pos.y))
      }
      mesh.count = n; mesh.instanceMatrix.needsUpdate = true
    }
  }
}
