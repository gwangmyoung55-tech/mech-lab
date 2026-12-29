import * as THREE from 'three'

/** 변신의 k(0 요새 → 1 비행) 가운데 a부터 b까지를 부드럽게 0→1로 */
const stage = (k: number, a: number, b: number): number => THREE.MathUtils.smoothstep(k, a, b)
export const FLY_HEIGHT = 1.9

/** 분사 불꽃. 밑면이 원점이고 아래(-y)로 뻗는다. */
function flame(r: number, color: number): THREE.Group {
  const g = new THREE.Group()
  for (const [w, h, c] of [[1, 1, color], [0.55, 0.62, 0xffffff]] as const) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r * w, h, 8, 1, true).rotateX(Math.PI).translate(0, -h / 2, 0), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending }))
    g.add(m)
  }
  g.name = 'fire'; g.visible = false
  return g
}

type Rest = { o: THREE.Object3D; at: THREE.Vector3 }
/** 기지 모델을 변신시킨다. 조각이 없는 기본 모양이면 위아래로만 움직인다. */
export class BaseMotion {
  private rest = new Map<string, Rest>()
  private under: THREE.Group[] = []
  private rear: THREE.Group[] = []
  constructor(readonly root: THREE.Object3D, color: number) {
    root.traverse(o => { if (o.name && o.name !== 'model') this.rest.set(o.name, { o, at: o.position.clone() }) })
    for (const n of ['jetAA', 'jetAB', 'jetBA', 'jetBB']) {
      const f = flame(0.27, color); f.position.y = -0.18; const j = this.rest.get(n)
      if (j) { j.o.add(f); this.under.push(f) }
    }
    const tower = this.rest.get('tower')?.o.parent
    if (tower) for (const [x, y, z] of [[0.3, 0.72, -1.95], [-0.3, 0.72, -1.95], [0.72, 1.4, -1.68], [-0.72, 1.4, -1.68]]) {
      const f = flame(0.15, color); f.position.set(x, y, z); f.rotation.x = Math.PI / 2; tower.add(f); this.rear.push(f)
    }
  }
  private put(name: string, move: [number, number, number], turn: [number, number, number] = [0, 0, 0], grow: [number, number, number] = [1, 1, 1]): void {
    const r = this.rest.get(name)
    if (!r) return
    r.o.position.set(r.at.x + move[0], r.at.y + move[1], r.at.z + move[2]); r.o.rotation.set(...turn); r.o.scale.set(...grow)
  }
  /** k: 0 요새, 1 비행. push: 앞으로 나는 세기 0–1 */
  pose(k: number, time: number, push = 0): void {
    const nose = stage(k, 0, 0.3), engine = stage(k, 0.12, 0.35), lift = stage(k, 0.3, 0.75), wing = stage(k, 0.4, 0.85), tip = stage(k, 0.7, 1), lean = stage(k, 0.45, 0.9)
    // 벽은 안으로 33도 기울어 있어서 날개 끝도 그만큼 눕혀야 한 장으로 이어진다
    // 활주로가 들려 올라가고 양쪽 받침이 가운데로 모여 뾰족한 뱃머리가 된다
    this.put('ramp', [0, 0.02 * nose, 0.3 * nose], [-0.3 * nose, 0, 0])
    for (const [s, m] of [[1, 'A'], [-1, 'B']] as const) {
      this.put('jaw' + m, [-s * 0.16 * nose, 0.1 * nose, 0.78 * nose], [0.04 * nose, -s * 0.56 * nose, 0], [1, 1, 1 + 0.45 * nose])
      this.put('wing' + m, [s * 0.3 * wing, 0.12 * wing, 0], [0, s * 0.16 * wing, -s * 1.86 * wing], [1, 1 + 0.2 * wing, 1 + 0.1 * wing])
      this.put('tip' + m, [-s * 0.42 * tip, 0.66 * tip, -0.12 * tip], [0, 0, s * 0.57 * tip], [1, 1 + 0.25 * tip, 1])
      this.put('turret' + m, [0, -0.1 * engine, 0])
      for (const e of ['A', 'B']) this.put('jet' + m + e, [0, -0.2 * engine, 0], [0.25 * push * k, 0, 0])
    }
    this.put('tower', [0, -0.2 * lean, 0.1 * lean], [-1.12 * lean, 0, 0])
    this.put('radar', [0, -0.1 * lean, 0], [0, k > 0.4 ? 0 : Math.sin(time * 0.8) * 1.1 * (1 - k / 0.4), 0])
    this.put('core', [0, Math.sin(time * 1.7) * 0.03, 0], [0, time * (0.4 + 1.6 * k), 0])
    this.root.position.y = FLY_HEIGHT * lift + Math.sin(time * 1.6) * 0.07 * lift
    const beat = 1 + Math.sin(time * 37) * 0.1 + Math.sin(time * 61) * 0.08
    for (const f of this.under) { f.visible = engine > 0.02; f.scale.set(1, (0.3 + 1.0 * lift) * engine * beat, 1) }
    for (const f of this.rear) { f.visible = lean > 0.02; f.scale.set(1, (0.45 + 1.1 * push) * lean * beat, 1) }
  }
}
