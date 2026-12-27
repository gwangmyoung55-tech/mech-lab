import { expect, test } from 'vitest'
import { MAPS } from '../src/data/map.ts'
import { LEVELS, type Match } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import { createMatch } from '../src/sim/match.ts'
import { signalProblem } from '../src/sim/signals.ts'
import { BASE_HP, step, type Command, type World } from '../src/sim/world.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const TEAM: Match = { mode: 'team', level: 'normal', enemy: 'air', rule: 'rich', map: 'pit', seats: ['swarm', 'air', 'sniper'] }
const FFA: Match = { ...TEAM, mode: 'ffa' }
const TWIN = { leg: 'biped', body: 'porter', weapon: 'twin' }
const style = { cycle: [0], wave: 4 }, { bases } = MAPS.pit
const go = (w: World, n: number, ...all: ((w: World) => Command[])[]) => { for (let i = 0; i < n; i++) step(w, all.map(f => f(w))) }
const none = () => []
/** 조종자 하나만 바꿔 끼울 수 있게 덱을 비운 판 */
const bare = (m: Match) => { const { w } = createMatch(m, deck(SCOUT), 3); for (const p of w.players) p.deck = deck(); return w }

test('팀전은 둘씩, 각개전투는 모두 따로 편을 가른다', () => {
  const t = createMatch(TEAM, deck(SCOUT), 1), f = createMatch(FFA, deck(SCOUT), 1)
  expect(t.w.players.map(p => p.side)).toEqual([0, 0, 1, 1]); expect(f.w.players.map(p => p.side)).toEqual([0, 1, 2, 3])
  expect(t.w.rules).toMatchObject({ unitCap: 15, ffa: false }); expect(f.w.rules.ffa).toBe(true); expect(t.others(t.w)).toHaveLength(3)
})
test('난이도는 상대에게만 붙고 동료의 와트는 늘 그대로다', () => {
  expect(createMatch({ ...TEAM, level: 'nightmare' }, deck(SCOUT), 1).w.rules.income).toEqual([1, 1, 1.3, 1.3])
  expect(createMatch({ ...FFA, level: 'easy' }, deck(SCOUT), 1).w.rules.income).toEqual([1, 0.75, 0.75, 0.75])
})
test('적 기지 하나가 무너지면 남은 기지로 간다', () => {
  const w = bare(TEAM), ai = createController(style, 1), us = [0, 1, 2, 3, 4].map(i => put(w, 1, TWIN, { x: 58, y: 54 + i }))
  go(w, 200, none, ai); const near = (i: number) => dist(us[0].order.t === 'attackMove' ? us[0].order.to : us[0].pos, bases[i])
  const first = near(2) < near(3) ? 2 : 3; expect(near(first)).toBeLessThan(5)
  w.players[first].baseHp = 0; go(w, 20, none, ai); expect(near(5 - first)).toBeLessThan(5)
})
test('약해진 기지를 더 자주 노린다', () => {
  let weak = 0
  for (let n = 0; n < 20; n++) {
    const w = bare({ ...TEAM }); w.players[3].baseHp = BASE_HP * 0.2; for (let i = 0; i < n; i++) w.rng()
    const ai = createController(style, 1), us = [0, 1, 2, 3, 4, 5].map(i => put(w, 1, TWIN, { x: 58, y: 54 + i })); go(w, 15, none, ai)
    const o = us[0].order; if (o.t === 'attackMove' && dist(o.to, bases[3]) < 6) weak++
  }
  expect(weak).toBeGreaterThan(16)
})
test('여기 공격: 동료가 답하고 그곳으로 간다', () => {
  const w = bare(TEAM), ai = createController(style, 1), at = { x: 60, y: 36 }, us = [0, 1, 2].map(i => put(w, 1, TWIN, { x: 58, y: 54 + i }))
  go(w, 1, none, ai); expect(us[0].order.t).toBe('idle') // 셋으로는 아직 떠나지 않는다
  step(w, [[{ t: 'signal', kind: 'attack', at }], ai(w)]); expect(w.events).toContainEqual({ t: 'signal', who: 0, side: 0, kind: 'attack', at })
  expect(signalProblem(w, 0)).toMatch(/10초/)
  const said: string[] = []; for (let i = 0; i < 12; i++) { step(w, [[], ai(w)]); for (const e of w.events) if (e.t === 'reply') said.push(e.say) }
  expect(said).toEqual(['go']); for (const u of us) expect(u.order.t === 'attackMove' && dist(u.order.to, at) < 3).toBe(true)
})
test('지켜 줘: 와서 지키다가 돌아가고, 자기 기지가 급하면 오지 않는다', () => {
  const w = bare(TEAM), ai = createController(style, 1), at = { x: 50, y: 60 }, u = put(w, 1, TWIN, { x: 58, y: 58 })
  step(w, [[{ t: 'signal', kind: 'guard', at }], []]); go(w, 200, none, ai); expect(dist(u.pos, at)).toBeLessThan(3)
  go(w, 20 * 20, none, ai); expect(dist(u.pos, bases[1])).toBeLessThan(9)
  put(w, 2, TWIN, { x: 62, y: 50 }); step(w, [[{ t: 'signal', kind: 'guard', at: { x: 30, y: 62 } }], []])
  let say = ''; for (let i = 0; i < 12; i++) { step(w, [[], ai(w)]); for (const e of w.events) if (e.t === 'reply') say = e.say }
  expect(say).toBe('busy')
})
test('보낼 유닛이 없으면 없다고 답한다', () => {
  const w = bare(TEAM), ai = createController(style, 1); step(w, [[{ t: 'signal', kind: 'guard', at: { x: 30, y: 6 } }], []])
  let say = ''; for (let i = 0; i < 12; i++) { step(w, [[], ai(w)]); for (const e of w.events) if (e.t === 'reply') say = e.say }
  expect(say).toBe('none')
})
test('상대는 신호를 듣지 못하고, 각개전투에서는 보낼 수 없다', () => {
  const f = bare(FFA); expect(signalProblem(f, 0)).toMatch(/동료/); step(f, [[{ t: 'signal', kind: 'attack', at: { x: 1, y: 1 } }]]); expect(f.signals).toEqual([])
  const w = bare(TEAM), foe = createController(style, 2); step(w, [[{ t: 'signal', kind: 'attack', at: { x: 30, y: 6 } }], [], []])
  for (let i = 0; i < 12; i++) { step(w, [[], [], foe(w)]); expect(w.events.some(e => e.t === 'reply')).toBe(false) }
})
test('팀전과 각개전투가 끝까지 진행되고 같은 씨앗이면 같다', () => {
  for (const m of [TEAM, FFA]) {
    const play = () => { const { w, others } = createMatch(m, deck(TWIN, SCOUT), 5), me = createController({ cycle: [0, 0, 1], wave: 4 }, 0, LEVELS.normal); while (w.winner === null && w.time < 1500) step(w, [me(w), ...others(w)]); return [w.winner, w.time, w.players.map(p => p.place), w.units.length] }
    const a = play(); expect(a[0]).not.toBeNull(); expect(play()).toEqual(a)
  }
}, 60000)
