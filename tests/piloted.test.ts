import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { buildMech } from '../src/render/mech.ts'
import { clearPartModels, loadPartModels } from '../src/render/models.ts'

/** 새로 만든 기체. 총구가 모델과 어긋나면 총알이 허공에서 나간다 */
const SAMPLES = [
  ['sentry', 'rapid'], ['shield', 'shotgun'], ['brawler', 'hammer'], ['turtle', 'flame'], ['urchin', 'lance'], ['sentry', 'drill'],
  ['porter', 'twin'], ['herald', 'jammer'], ['candle', 'beam'], ['drummer', 'rockets'], ['goblin', 'leech'], ['porter', 'flak'],
  ['watchtower', 'sniper'], ['granary', 'siege'], ['jar', 'frost'], ['junker', 'mortar'], ['hive', 'burst'],
  ['sentry', 'harpoon'], ['brawler', 'fist'], ['raccoon', 'tracker'], ['can', 'popgun'], ['bull', 'wave'],
]
const url = (id: string) => `data:model/gltf-binary;base64,${readFileSync(new URL(`../src/models/${id}.glb`, import.meta.url)).toString('base64')}`

beforeAll(async () => { expect(await loadPartModels(Object.fromEntries(['biped', ...SAMPLES.flat()].map(id => [`./models/${id}.glb`, url(id)])))).toEqual([]) })
afterAll(clearPartModels)

test.each(SAMPLES)('%s + %s: 총알은 총 모델의 끝에서 나간다', (body, weapon) => {
  const mech = buildMech({ leg: 'biped', body, weapon }, 0); mech.updateWorldMatrix(true, true)
  const upper = mech.getObjectByName('upper')!, [muzzle] = upper.userData.muzzles as THREE.Vector3[]
  const gun = new THREE.Box3().setFromObject(mech.getObjectByName('gunA')!), at = upper.localToWorld(muzzle.clone())
  expect(Math.abs(at.z - gun.max.z)).toBeLessThan(0.09) // 위로 든 포는 포구의 아래 입술이 더 나온다
  expect(at.y).toBeGreaterThan(gun.min.y); expect(at.y).toBeLessThan(gun.max.y)
  expect(at.x).toBeGreaterThan(gun.min.x); expect(at.x).toBeLessThan(gun.max.x)
})
