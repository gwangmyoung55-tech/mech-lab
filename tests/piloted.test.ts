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
test.each(['sentry', 'shield', 'brawler', 'turtle', 'urchin', 'marksman'])('%s: 망치 하나를 두 손으로 쥐고 치켜들었다가 땅까지 내려찍는다', body => {
  for (const leg of ['biped', 'track', 'spider']) {
    const mech = buildMech({ leg, body, weapon: 'hammer' }, 0), get = (n: string) => mech.getObjectByName(n)!, box = () => new THREE.Box3().setFromObject(get('gunA'), true)
    expect(mech.getObjectByName('gunB')).toBeUndefined()
    /** 주먹에서 자루까지의 거리 */
    const held = () => ['foreA', 'foreB'].map((n, i) => get(n).localToWorld(new THREE.Vector3(0, 0, 0.255)).distanceTo(get('gunA').localToWorld(new THREE.Vector3(0, i ? -0.1 : 0.1, 0))))
    const pose = (sinceShot: number) => { poseMech(mech, leg, 'hammer', { ...REST, sinceShot }, 0); mech.updateWorldMatrix(true, true); for (const d of held()) expect(d).toBeLessThan(0.02); return box() }
    mech.updateWorldMatrix(true, true); for (const d of held()) expect(d).toBeLessThan(0.02)
    const rest = pose(Infinity), up = pose(1.8), hit = pose(0.1)
    expect(up.max.y).toBeGreaterThan(rest.max.y + 0.2); expect(hit.min.y).toBeGreaterThan(-0.12); expect(hit.min.y).toBeLessThan(0.14)
    for (let t = 0; t < 3.2; t += 0.05) pose(t)
    const upper = get('upper'), [muzzle, more] = upper.userData.muzzles as THREE.Vector3[]; pose(0.1)
    expect(more).toBeUndefined(); const at = upper.localToWorld(muzzle.clone()); expect(at.z).toBeGreaterThan(hit.min.z); expect(at.z).toBeLessThan(hit.max.z)
  }
})
