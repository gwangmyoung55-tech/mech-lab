import { describe, expect, test } from 'vitest'
import { useSkill } from '../src/sim/skills.ts'
import type { Command, Vec } from '../src/sim/world.ts'
import type { Match } from '../src/data/modes.ts'
import { matchProblem } from '../src/ui/labels.ts'
import { deck, dist, put, run, SCOUT, world } from './helpers.ts'

const DRILL = { leg: 'hopper', body: 'sentry', weapon: 'drill', support: 'saver' }
const FLAK = { leg: 'hopper', body: 'herald', weapon: 'flak' }
const MIX = [SCOUT, { leg: 'biped', body: 'porter', weapon: 'twin' }, { leg: 'biped', body: 'watchtower', weapon: 'mortar' }]
const group = (n: number, to: Vec, t: 'move' | 'attackMove', seed: number) => {
  const w = world(deck(SCOUT), deck(SCOUT), seed)
  const us = Array.from({ length: n }, (_, i) => put(w, 0, MIX[i % 3], { x: 7.5 + w.rng() * 2, y: 13 + w.rng() * 6 }))
  const cmd: Command[] = [{ t: 'order', units: us.map(u => u.id), order: { t, to } }]
  run(w, 900, cmd)
  return { w, us }
}

describe('여러 기가 길모퉁이를 돌아도 끼지 않는다', () => {
  test.each([[5, 'move'], [8, 'move'], [12, 'attackMove'], [20, 'move']] as const)('%d기 %s', (n, t) => {
    for (const to of [{ x: 24, y: 5 }, { x: 24, y: 27 }]) for (let seed = 1; seed <= 6; seed++) {
      const { us } = group(n, to, t, seed)
      for (const u of us) { expect(dist(u.pos, to)).toBeLessThan(4.5); expect(u.order.t).toBe('idle') }
    }
  })
})
test('갈 수 없는 곳으로 보낸 부대도 결국 멈춘다', () => {
  for (const to of [{ x: 24, y: 9.5 }, { x: 44, y: 16 }]) {
    const { w, us } = group(12, to, 'move', 3)
    for (const u of us) { expect(u.order.t).toBe('idle'); expect(w.map.blocked[Math.floor(u.pos.y) * 48 + Math.floor(u.pos.x)]).toBe(false) }
  }
})
test('충전이 멈춘 동안에는 즉시 충전을 다시 쓸 수 없다', () => {
  const w = world(), p = w.players[0]
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(true)
  p.watt = 0
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(false)
  expect(p).toMatchObject({ watt: 0, sp: 20 })
  w.time = 79
  expect(useSkill(w, 0, { t: 'skill', skill: 'charge' })).toBe(true)
})
test('능선 너머로 본 적을 놓쳐도 제자리를 맴돌지 않는다', () => {
  const stuck: string[] = []
  for (const foeAt of [{ x: 22, y: 7 }, { x: 24, y: 7 }, { x: 20, y: 6 }, { x: 26, y: 7 }]) for (const x of [14, 20, 24, 28]) {
    const w = world(), u = put(w, 0, DRILL, { x, y: 12 }), foe = put(w, 1, DRILL, foeAt)
    u.hp = 1e6; foe.cooldown = 1e6
    w.players[1].baseHp = 1e9
    run(w, 1800, [{ t: 'order', units: [u.id], order: { t: 'attackMove', to: { x: 44, y: 16 } } }])
    if (foe.hp === foe.stats.hp && u.pos.x < 36) stuck.push(`${JSON.stringify(foeAt)} from ${x}: ${u.pos.x.toFixed(1)},${u.pos.y.toFixed(1)}`)
  }
  expect(stuck).toEqual([])
})
test('이길 수 없는 덱은 이유를 알려 준다', () => {
  const m: Match = { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }
  expect(matchProblem(deck(), m)).toMatch(/하나 이상/)
  expect(matchProblem(deck(FLAK, FLAK), m)).toMatch(/지상/)
  expect(matchProblem(deck(FLAK, SCOUT), m)).toBeNull()
})
