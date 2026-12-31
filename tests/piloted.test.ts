import * as THREE from 'three'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { poseMech, REST } from '../src/render/motion.ts'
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

test.each(SAMPLES.filter(([, weapon]) => weapon !== 'hammer'))('%s + %s: 총알은 총 모델의 끝에서 나간다', (body, weapon) => {
  const mech = buildMech({ leg: 'biped', body, weapon }, 0); mech.updateWorldMatrix(true, true)
  const upper = mech.getObjectByName('upper')!, [muzzle] = upper.userData.muzzles as THREE.Vector3[]
  const gun = new THREE.Box3().setFromObject(mech.getObjectByName('gunA')!), at = upper.localToWorld(muzzle.clone())
  expect(Math.abs(at.z - gun.max.z)).toBeLessThan(0.09) // 위로 든 포는 포구의 아래 입술이 더 나온다
  expect(at.y).toBeGreaterThan(gun.min.y); expect(at.y).toBeLessThan(gun.max.y)
  expect(at.x).toBeGreaterThan(gun.min.x); expect(at.x).toBeLessThan(gun.max.x)
})
test('충격망치는 땅까지 내려치고, 충격파는 망치가 때린 자리에서 시작한다', () => {
  const mech = buildMech({ leg: 'biped', body: 'brawler', weapon: 'hammer' }, 0), upper = mech.getObjectByName('upper')!
  mech.updateWorldMatrix(true, true)
  const [muzzle] = upper.userData.muzzles as THREE.Vector3[], at = upper.localToWorld(muzzle.clone()), top = new THREE.Box3().setFromObject(mech.getObjectByName('gunA')!, true).max.y
  poseMech(mech, 'biped', 'hammer', { ...REST, sinceShot: 1.75 }, 0); mech.updateWorldMatrix(true, true)
  expect(new THREE.Box3().setFromObject(mech.getObjectByName('gunA')!, true).max.y).toBeGreaterThan(top)
  poseMech(mech, 'biped', 'hammer', { ...REST, sinceShot: 0.1 }, 0); mech.updateWorldMatrix(true, true)
  const gun = new THREE.Box3().setFromObject(mech.getObjectByName('gunA')!, true)
  expect(Math.abs(gun.min.y)).toBeLessThan(0.15); expect(Math.abs(at.z - gun.max.z)).toBeLessThan(0.25)
  expect(at.x).toBeGreaterThan(gun.min.x); expect(at.x).toBeLessThan(gun.max.x)
})
