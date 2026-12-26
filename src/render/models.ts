import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { LEGS, partName } from '../data/parts.ts'

/** 직접 만든 부품 모델. src/models/<부품 id>.glb 를 넣으면 코드로 그린 모양 대신 쓴다. */
type Chunk = { geometry: THREE.BufferGeometry; source: THREE.MeshStandardMaterial; team: boolean; piece: string; made: Map<number, THREE.Material> }
const models = new Map<string, Chunk[]>(), pivots = new Map<string, Map<string, THREE.Vector3>>()

const TEAM = /^team/i
/** 이 이름의 그룹은 따로 움직인다. 그룹의 원점이 도는 축이 된다. */
const PIECE = /^(leg|wing)[AB]$/
export const hasModel = (id: string | undefined): boolean => !!id && models.has(id)

/** 파일마다 정점 형식이 달라서, 합칠 수 있게 같은 형식으로 옮겨 적는다. */
function bake(mesh: THREE.Mesh, toRoot: THREE.Matrix4, group?: { start: number; count: number }): THREE.BufferGeometry {
  const src = mesh.geometry, out = new THREE.BufferGeometry(), index = src.index
  const total = index ? index.count : src.attributes.position.count
  const start = group?.start ?? 0, n = Math.max(0, Math.min(total, start + (group?.count ?? total)) - start)
  for (const [name, size, blank] of [['position', 3, 0], ['normal', 3, 0], ['uv', 2, 0], ['color', 3, 1]] as const) {
    const from = src.attributes[name]
    if (!from && name === 'normal') continue
    const to = new Float32Array(n * size).fill(blank)
    if (from) for (let i = 0; i < n; i++) {
      const v = index ? index.getX(start + i) : start + i
      for (let k = 0; k < size; k++) to[i * size + k] = from.getComponent(v, k)
    }
    out.setAttribute(name, new THREE.BufferAttribute(to, size))
  }
  if (!out.attributes.normal) out.computeVertexNormals()
  out.applyMatrix4(toRoot)
  // 뒤집힌 조각은 면의 앞뒤도 바로잡는다
  if (toRoot.determinant() < 0) for (const a of Object.values(out.attributes) as THREE.BufferAttribute[])
    for (let i = 0; i + 2 < n; i += 3) for (let k = 0; k < a.itemSize; k++) {
      const t = a.getComponent(i + 1, k); a.setComponent(i + 1, k, a.getComponent(i + 2, k)); a.setComponent(i + 2, k, t)
    }
  return out
}

/** 모델을 등록한다. 유닛이 많아도 가볍도록 재질이 같은 조각끼리 합친다. */
export function setPartModel(id: string, root: THREE.Object3D): void {
  const found = new Map<string, { source: THREE.MeshStandardMaterial; team: boolean; piece: string; parts: THREE.BufferGeometry[] }>(), axes = new Map<string, THREE.Vector3>()
  const walk = (o: THREE.Object3D, inTeam: boolean, piece: string): void => {
    inTeam ||= TEAM.test(o.name)
    if (!piece && id in LEGS && PIECE.test(o.name)) { piece = o.name; axes.set(piece, new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)) }
    if (o instanceof THREE.Mesh) {
      const list: THREE.MeshStandardMaterial[] = Array.isArray(o.material) ? o.material : [o.material]
      const groups = Array.isArray(o.material) ? o.geometry.groups : [undefined]
      for (const g of groups) {
        const source = list[g?.materialIndex ?? 0], team = inTeam || TEAM.test(source.name), key = `${source.uuid}/${team}/${piece}`
        if (!found.has(key)) found.set(key, { source, team, piece, parts: [] })
        found.get(key)!.parts.push(bake(o, o.matrixWorld, g))
      }
    }
    for (const c of o.children) walk(c, inTeam, piece)
  }
  root.updateMatrixWorld(true)
  walk(root, false, '')
  if (!found.size) throw new Error('모델 안에 도형이 없어요')
  models.set(id, [...found.values()].map(({ source, team, piece, parts }) => {
    const geometry = mergeGeometries(parts), axis = axes.get(piece)
    if (axis) geometry.translate(-axis.x, -axis.y, -axis.z)
    return { geometry, source, team, piece, made: new Map() }
  }))
  pivots.set(id, axes)
}

/** 모델에서 따로 움직이는 조각의 이름과 축 */
export const modelPieces = (id: string): [string, THREE.Vector3][] => [...(pivots.get(id) ?? [])]

function material(c: Chunk, sideColor: number): THREE.Material {
  const key = c.team ? sideColor : -1
  let m = c.made.get(key)
  if (!m) {
    const s = c.source
    const glows = !!s.emissive && s.emissive.getHex() > 0, look = {
      color: c.team ? sideColor : s.color, map: s.map ?? null, vertexColors: true, side: s.side,
      transparent: s.transparent, opacity: s.opacity, alphaTest: s.alphaTest,
      emissive: c.team && glows ? sideColor : s.emissive ?? 0, emissiveMap: s.emissiveMap ?? null, emissiveIntensity: s.emissiveIntensity ?? 1,
    }
    // 반사할 풍경이 없으니 금속은 햇빛의 반짝임만 흉내 낸다
    m = s.metalness >= 0.5 && s.roughness < 0.9
      ? new THREE.MeshPhongMaterial({ ...look, specular: new THREE.Color().setScalar((1 - s.roughness) * 0.45), shininess: 8 + (1 - s.roughness) * 60 })
      : new THREE.MeshLambertMaterial(look)
    c.made.set(key, m)
  }
  return m
}

/** 등록된 모델을 parent의 (x, y, z)에 붙인다. flip이면 좌우를 뒤집고, piece를 주면 그 조각만 붙인다. */
export function attachModel(parent: THREE.Object3D, id: string, sideColor: number, x: number, y: number, z: number, flip = false, piece = ''): void {
  for (const c of models.get(id) ?? []) {
    if (c.piece !== piece) continue
    const m = new THREE.Mesh(c.geometry, material(c, sideColor))
    m.name = 'model'; m.castShadow = true
    m.position.set(x, y, z)
    if (flip) m.scale.x = -1
    parent.add(m)
  }
}

/** 떠난 화면의 렌더러를 놓아준다. 모델은 남아 있어 다시 그리면 알아서 올라간다. */
export function releaseModels(): void {
  for (const list of models.values()) for (const c of list) {
    c.geometry.dispose()
    c.source.map?.dispose(); c.source.emissiveMap?.dispose()
    for (const m of c.made.values()) m.dispose()
  }
}
export function clearPartModels(): void { releaseModels(); models.clear(); pivots.clear() }

/** 파일 경로 → 주소 목록을 읽어 등록한다. 못 읽은 부품은 기본 모양을 쓰고 이름을 돌려준다. */
export async function loadPartModels(files: Record<string, string>): Promise<string[]> {
  const list = Object.entries(files)
  if (!list.length) return []
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const results = await Promise.all(list.map(async ([path, url]) => {
    const id = path.split('/').pop()!.replace(/\.glb$/i, '')
    try {
      if (partName(id) === id) throw new Error('이런 부품 id가 없어요. src/data/parts.ts를 확인하세요')
      const res = await fetch(url)
      if (!res.ok) throw new Error(`파일을 받지 못했어요 (${res.status})`)
      setPartModel(id, (await new GLTFLoader().parseAsync(await res.arrayBuffer(), '')).scene)
      return ''
    } catch (e) {
      console.warn(`부품 모델 ${path}을(를) 쓰지 못해 기본 모양으로 보여 줍니다.`, e)
      return id
    }
  }))
  return results.filter(Boolean)
}
