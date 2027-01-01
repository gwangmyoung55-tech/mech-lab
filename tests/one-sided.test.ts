import { expect, test } from 'vitest'
import { ENEMIES } from '../src/data/enemies.ts'
import { LEVELS } from '../src/data/modes.ts'
import { createController, oneSided } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createWorld, step } from '../src/sim/world.ts'
import { put } from './helpers.ts'

const TWIN: Build = { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'saver' }
const SNIPER: Build = { leg: 'biped', body: 'watchtower', weapon: 'sniper' }, LANCE: Build = { leg: 'biped', body: 'sentry', weapon: 'lance' }, BEAM: Build = { leg: 'biped', body: 'porter', weapon: 'beam' }

test('본 적이 넷 이상이고 넷 중 셋 넘게 같은 무기면 한 가지로 몰린 부대다', () => {
  expect(oneSided([])).toBe(false); expect(oneSided(['twin', 'twin', 'twin'])).toBe(false)
  expect(oneSided(['twin', 'twin', 'twin', 'beam'])).toBe(true); expect(oneSided(['twin', 'twin', 'beam', 'beam'])).toBe(false)
})

/** 눈앞의 적을 보고 만드는 유닛 가운데 톱 깡통의 몫 */
const sawShare = (foes: Build[], smart = true): number => {
  let saws = 0, all = 0
  for (let seed = 1; seed <= 60; seed++) {
    const w = createWorld([[TWIN, null, null, null, null, null], ENEMIES.swarm.hard.deck], seed), think = createController({ ...ENEMIES.swarm, cycle: ENEMIES.swarm.hard.cycle }, 1, { ...LEVELS.hard, smart })
    foes.forEach((b, i) => { const u = put(w, 0, b, { x: w.map.bases[1].x + w.map.bases[1].face.x * 8, y: w.map.bases[1].y + i - 2 }); u.cooldown = 1e6 })
    step(w, [[], []]); w.players[1].watt = 1000
    for (const c of think(w)) if (c.t === 'produce') { all++; if (w.players[1].deck[c.slot]?.weapon === 'saw') saws++ }
  }
  return saws / all
}
test('어려움부터는 쌍발포만 모은 적에게 맞상대 유닛을 몰아서 만들고, 섞은 적에게는 골고루 만든다', () => {
  const crowd = sawShare([TWIN, TWIN, TWIN, TWIN]), mixed = sawShare([TWIN, SNIPER, LANCE, BEAM])
  expect(crowd).toBeGreaterThan(0.55); expect(crowd).toBeGreaterThan(mixed + 0.15)
  expect(sawShare([TWIN, TWIN, TWIN, TWIN], false)).toBeLessThan(0.4)
})
