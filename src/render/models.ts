import * as THREE from 'three'
import { basePart } from '../data/baseParts.ts'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { LEGS, partName, WEAPONS } from '../data/parts.ts'

/** 직접 만든 부품 모델. src/models/<부품 id>.glb 를 넣으면 코드로 그린 모양 대신 쓴다. */
type Chunk = { geometry: THREE.BufferGeometry; source: THREE.MeshStandardMaterial; team: boolean; piece: string }
const models = new Map<string, Chunk[]>(), pivots = new Map<string, Map<string, THREE.Vector3>>()

const TEAM = /^team/i
/** 이 이름의 그룹은 따로 움직인다. 그룹의 원점이 도는 축이 된다. */
const PIECE = /^((leg|wing)[AB]|tail)$/, GUN = /^(gun|arm|fore)$/, BASE = /^(door|turret|wing|jaw)[AB]$|^jet[AB][AB]$|^blade[AB][123]$|^skin[A-D]$|^(mine|med[AB])$|^(core|radar|tower|ramp|bow|stern|heart|keel)$/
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
  return moved(out, toRoot)
}

/** 도형을 옮긴다. 뒤집히면 면의 앞뒤도 바로잡는다. */
function moved(out: THREE.BufferGeometry, to: THREE.Matrix4): THREE.BufferGeometry {
  out.applyMatrix4(to)
  if (to.determinant() < 0) for (const a of Object.values(out.attributes) as THREE.BufferAttribute[])
    for (let i = 0; i + 2 < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
      const t = a.getComponent(i + 1, k); a.setComponent(i + 1, k, a.getComponent(i + 2, k)); a.setComponent(i + 2, k, t)
    }
  return out
}

/** 모델을 등록한다. 유닛이 많아도 가볍도록 재질이 같은 조각끼리 합친다. */
export function setPartModel(id: string, root: THREE.Object3D): void {
  const found = new Map<string, { source: THREE.MeshStandardMaterial; team: boolean; piece: string; parts: THREE.BufferGeometry[] }>(), axes = new Map<string, THREE.Vector3>()
  const moves = id in LEGS ? PIECE : id in WEAPONS ? GUN : id === 'base' || basePart(id) ? BASE : null
  const walk = (o: THREE.Object3D, inTeam: boolean, piece: string): void => {
    inTeam ||= TEAM.test(o.name)
    if (!piece && moves?.test(o.name)) { piece = o.name; axes.set(piece, new THREE.Vector3().setFromMatrixPosition(o.matrixWorld)) }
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
    return { geometry, source, team, piece }
  }))
  pivots.set(id, axes)
  forget()
}

/** 모델에서 따로 움직이는 조각의 이름과 축 */
export const modelPieces = (id: string): [string, THREE.Vector3][] => [...(pivots.get(id) ?? [])]

const materials = new Map<string, THREE.Material>(), groups = new Map<string, [THREE.BufferGeometry, THREE.Material][]>()
const colorFor = (c: Chunk, sideColor: number): THREE.Color => (c.team ? new THREE.Color(sideColor).multiply(c.source.color) : c.source.color.clone())
/** 그림이나 투명이 없으면 색을 정점에 칠해 다른 재질과 합칠 수 있다. */
const plain = (s: THREE.MeshStandardMaterial): boolean => !s.map && !s.emissiveMap && !s.transparent && !s.alphaTest

function material(c: Chunk, sideColor: number): THREE.Material {
  const s = c.source, glows = !!s.emissive && s.emissive.getHex() > 0, emissive = c.team && glows ? sideColor : s.emissive?.getHex() ?? 0
  const metal = s.metalness >= 0.5 && s.roughness < 0.9, shine = metal ? 1 - s.roughness : 0
  const key = plain(s) ? [emissive, emissive && s.emissiveIntensity, s.side, shine.toFixed(2)].join('/') : `${s.uuid}/${c.team ? sideColor : ''}`
  let m = materials.get(key)
  if (!m) {
    const look = {
      color: plain(s) ? 0xffffff : colorFor(c, sideColor), map: s.map ?? null, vertexColors: true, side: s.side,
      transparent: s.transparent, opacity: s.opacity, alphaTest: s.alphaTest,
      emissive, emissiveMap: s.emissiveMap ?? null, emissiveIntensity: s.emissiveIntensity ?? 1,
    }
    // 반사할 풍경이 없으니 금속은 햇빛의 반짝임만 흉내 낸다
    m = metal ? new THREE.MeshPhongMaterial({ ...look, specular: new THREE.Color().setScalar(shine * 0.3), shininess: 8 + shine * 60 }) : new THREE.MeshLambertMaterial(look)
    m.userData.glows = emissive > 0
    materials.set(key, m)
  }
  return m
}

/** 붙일 모델과 자리. flip이면 좌우를 뒤집고, piece를 주면 그 조각만 쓴다. */
export type Placed = { id: string; at: [number, number, number]; flip?: boolean; piece?: string }
/** 함께 움직이는 모델들을 재질마다 한 메시로 합쳐 parent에 붙인다. 같은 조합은 도형을 함께 쓴다. */
export function attachModels(parent: THREE.Object3D, items: Placed[], sideColor: number): void {
  const key = `${sideColor}/${JSON.stringify(items)}`
  let list = groups.get(key)
  if (!list) {
    const by = new Map<THREE.Material, THREE.BufferGeometry[]>()
    for (const { id, at, flip, piece = '' } of items) for (const c of models.get(id) ?? []) {
      if (c.piece !== piece) continue
      const m = material(c, sideColor), g = moved(c.geometry.clone(), new THREE.Matrix4().makeScale(flip ? -1 : 1, 1, 1).setPosition(...at))
      if (plain(c.source)) {
        const tint = colorFor(c, sideColor), a = g.attributes.color
        for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * tint.r, a.getY(i) * tint.g, a.getZ(i) * tint.b)
      }
      by.set(m, [...(by.get(m) ?? []), g])
    }
    list = [...by].map(([m, gs]) => [mergeGeometries(gs), m])
    groups.set(key, list)
  }
  for (const [g, m] of list) {
    const mesh = new THREE.Mesh(g, m)
    mesh.name = 'model'; mesh.castShadow = !m.userData.glows
    parent.add(mesh)
  }
}

/** 떠난 화면의 렌더러를 놓아준다. 모델은 남아 있어 다시 그리면 알아서 올라간다. */
export function releaseModels(): void {
  for (const list of groups.values()) for (const [g] of list) g.dispose()
  for (const m of materials.values()) m.dispose()
  for (const list of models.values()) for (const c of list) { c.source.map?.dispose(); c.source.emissiveMap?.dispose() }
}
/** 모델이 바뀌면 합쳐 둔 도형을 버린다. */
function forget(): void { releaseModels(); groups.clear(); materials.clear() }
export function clearPartModels(): void { forget(); models.clear(); pivots.clear() }

/** 파일 경로 → 주소 목록을 읽어 등록한다. 못 읽은 부품은 기본 모양을 쓰고 이름을 돌려준다. */
export async function loadPartModels(files: Record<string, string>): Promise<string[]> {
  const list = Object.entries(files)
  if (!list.length) return []
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const results = await Promise.all(list.map(async ([path, url]) => {
    const id = path.split('/').pop()!.replace(/\.glb$/i, '')
    try {
      if (id !== 'base' && !basePart(id) && partName(id) === id) throw new Error('이런 부품 id가 없어요. src/data/parts.ts를 확인하세요')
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
