import { describe, expect, test } from 'vitest'
import { ENEMIES, type EnemyId } from '../src/data/enemies.ts'
import { LEVEL_IDS, RULE_IDS, type Match, type RuleId } from '../src/data/modes.ts'
import { UNLOCK_ORDER } from '../src/data/parts.ts'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { skillProblem } from '../src/sim/skills.ts'
import { isVisible } from '../src/sim/vision.ts'
import { BASE_HP, step } from '../src/sim/world.ts'
import { matchProblem } from '../src/ui/labels.ts'
import { deck, put, SCOUT } from './helpers.ts'

const special = (rule: RuleId, enemy: EnemyId = 'swarm', level: Match['level'] = 'normal'): Match => ({ mode: 'special', enemy, level, rule })
const make = (rule: RuleId, d = deck(SCOUT)) => createMatch(special(rule), d, 1)
const FLY: Build = { leg: 'dragonfly', body: 'herald', weapon: 'twin' }
const FLAK: Build = { leg: 'hopper', body: 'herald', weapon: 'flak' }

test('와트 2배는 양쪽에 똑같이 적용된다', () => {
  const { w } = make('rich'), before = w.players.map(p => p.watt)
  for (let i = 0; i < 200; i++) step(w, [[], []])
  expect(w.players.map((p, i) => Math.round(p.watt - before[i]))).toEqual([400, 400])
})
test('좁은 시야는 유닛과 기지의 시야를 60%로 줄인다', () => {
  const { w } = make('fog'), u = put(w, 0, SCOUT, { x: 24, y: 17 }), foe = put(w, 1, SCOUT, { x: 24, y: 17 })
  for (const x of [u, foe]) expect(x.stats.sight).toBeCloseTo(13 * 0.6)
  w.units = []
  expect(isVisible(w, 0, { x: 4 + 7.1, y: 16 })).toBe(true)
  expect(isVisible(w, 0, { x: 4 + 7.4, y: 16 })).toBe(false)
})
test('유닛은 양쪽 모두 8기까지만 만든다', () => {
  const { w } = make('small')
  for (let i = 0; i < 12; i++) { for (const p of w.players) p.watt = 1000; step(w, [[{ t: 'produce', slot: 0 }], [{ t: 'produce', slot: 0 }]]) }
  for (const side of [0, 1]) expect(w.units.filter(u => u.side === side)).toHaveLength(8)
})
test('스킬 없음에서는 이유를 알려 주고, 상대도 쓰지 않는다', () => {
  const { w, foe } = make('noskill')
  expect(skillProblem(w, 0, { t: 'skill', skill: 'charge' })).toMatch(/규칙/)
  for (let i = 0; i < 4000 && w.winner === null; i++) { const c = foe(w); expect(c.some(x => x.t === 'skill')).toBe(false); step(w, [[], c]) }
})
describe.each(Object.keys(ENEMIES) as EnemyId[])('공중전: %s', id => {
  test.each(LEVEL_IDS)('%s에서도 상대는 공중 유닛만, 공중을 쏠 수 있는 것으로 싸운다', level => {
    const { w, foe } = createMatch(special('sky', id, level), deck(FLY), 2)
    for (const b of w.players[1].deck) if (b) { const r = assemble(b); expect(r.ok && r.stats.air && r.stats.hitsAir).toBe(true) }
    expect(w.players[1].deck.some(b => { const r = b && assemble(b); return r?.ok && r.stats.hitsGround })).toBe(true)
    let n = 0
    for (let i = 0; i < 1200; i++) { step(w, [[], foe(w)]); n = Math.max(n, w.units.length) }
    expect(n).toBeGreaterThan(1)
  })
})
test('공중전은 양쪽 기지 체력을 줄여 판이 늘어지지 않게 한다', () => {
  const { w } = make('sky', deck(FLY))
  expect(w.players[0].baseHp).toBeLessThan(BASE_HP)
  expect(w.players[1].baseHp).toBe(w.players[0].baseHp)
  expect(make('fog').w.players[0].baseHp).toBe(BASE_HP)
})
test('공중전에서는 지상 유닛을 만들 수 없다', () => {
  const { w } = make('sky', deck(SCOUT, FLY))
  step(w, [[{ t: 'produce', slot: 0 }], []])
  expect(w.units).toHaveLength(0)
  step(w, [[{ t: 'produce', slot: 1 }], []])
  expect(w.units).toHaveLength(1)
})
test('시작할 수 없는 전투는 이유를 알려 준다', () => {
  const siege: Match = { mode: 'siege', enemy: 'air', level: 'normal', rule: 'sky' }
  expect(matchProblem(deck(SCOUT), siege)).toBeNull()
  expect(matchProblem(deck(FLAK), siege)).toMatch(/지상/)
  expect(matchProblem(deck(FLAK), { ...siege, mode: 'survival' })).toBeNull()
  expect(matchProblem(deck(), { ...siege, mode: 'survival' })).toMatch(/하나 이상/)
  expect(matchProblem(deck(SCOUT), special('sky'))).toMatch(/공중 유닛/)
  expect(matchProblem(deck(FLAK, FLY), special('sky'))).toBeNull()
  expect(matchProblem(deck({ ...FLAK, leg: 'dragonfly' }), special('sky'))).toMatch(/지상/)
})
test('특별 규칙은 규칙별 이긴 표시를 남기고 별은 주지 않는다', () => {
  const a = applyResult(defaultSave(), special('fog'), { winner: 0 })
  expect(a).toMatchObject({ record: true, unlocked: UNLOCK_ORDER.slice(0, 1), save: { rules: ['fog'], stars: { swarm: [] } } })
  expect(applyResult(a.save, special('fog'), { winner: 0 }).record).toBe(false)
  expect(applyResult(a.save, special('rich', 'air', 'hard'), { winner: 0 })).toMatchObject({ record: true, save: { rules: RULE_IDS.filter(r => r === 'fog' || r === 'rich') } })
  const s = loadSave({ getItem: () => JSON.stringify({ ...a.save, rules: ['fog', 'cheat'], last: special('fog') }) } as unknown as Storage)
  expect(s.rules).toEqual(['fog'])
  expect(s.last).toEqual(special('fog'))
})
