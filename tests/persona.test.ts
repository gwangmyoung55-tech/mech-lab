import { expect, test } from 'vitest'
import { FIELDS, LEVEL_IDS } from '../src/data/modes.ts'
import { assemble } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { rollArmy } from '../src/sim/persona.ts'
import { mulberry32 } from '../src/sim/world.ts'
import { deck, SCOUT } from './helpers.ts'

const siege = (seed: number, level: (typeof LEVEL_IDS)[number] = 'normal') => createMatch({ mode: 'siege', level, rule: 'rich' }, deck(SCOUT), seed).w.players[1].deck
test('싸울 때마다 부대가 달라지고, 같은 씨앗이면 같다', () => {
  const seen = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(siege(i))))
  expect(seen.size).toBeGreaterThan(8); expect(siege(7)).toEqual(siege(7))
})
test('뽑힌 부대는 언제나 만들 수 있고, 기지를 부술 수 있다', () => {
  for (const field of [null, ...FIELDS]) for (const smart of [false, true]) for (const sky of field ? [false] : [false, true]) for (let i = 0; i < 40; i++) {
    const a = rollArmy(mulberry32(i), smart, sky, field), made = [...new Set(a.cycle)].map(n => { const r = a.deck[n] && assemble(a.deck[n]); if (!r || !r.ok) throw new Error(`빈 칸 ${n}`); return r.stats })
    expect(made.length).toBeGreaterThan(1); expect(made.some(s => s.hitsGround)).toBe(true); expect(made.some(s => s.hitsAir)).toBe(true)
    if (sky) expect(made.every(s => s.air)).toBe(true)
    expect(a.wave).toBeGreaterThanOrEqual(3); expect(a.wave).toBeLessThan(12)
  }
})
test('작전 버릇도 저마다 다르다', () => {
  const habits = Array.from({ length: 20 }, (_, i) => rollArmy(mulberry32(i), true, false, null).habit!)
  for (const k of ['split', 'raid', 'nerve'] as const) expect(Math.max(...habits.map(h => h[k])) - Math.min(...habits.map(h => h[k]))).toBeGreaterThan(0.1)
})
test('여럿이 싸우면 지휘관마다 따로 뽑는다', () => {
  const { w } = createMatch({ mode: 'ffa', level: 'normal', rule: 'rich', map: 'factory' }, deck(SCOUT), 3)
  expect(new Set(w.players.slice(1).map(p => JSON.stringify(p.deck))).size).toBeGreaterThan(2)
})
