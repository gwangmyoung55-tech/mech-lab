import { describe, expect, test } from 'vitest'
import { ENEMIES, type EnemyId } from '../src/data/enemies.ts'
import { LEVEL_IDS, type LevelId, type Match } from '../src/data/modes.ts'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { assemble } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { step, type Command, type World } from '../src/sim/world.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const siege = (level: LevelId): Match => ({ mode: 'siege', level, rule: 'rich' })
const play = (w: World, foe: (w: World) => Command[], seconds: number, each: (c: Command[]) => void = () => {}) => {
  for (let i = 0; i < seconds * 20; i++) { const c = foe(w); each(c); step(w, [[], c]) }
}
const IDS = Object.keys(ENEMIES) as EnemyId[]

test('난이도는 상대의 와트 속도만 바꾸고 내 와트는 그대로다', () => {
  const rate = (level: LevelId) => {
    const { w } = createMatch(siege(level), deck(SCOUT), 1, ['air'])
    const [a, b] = w.players.map(p => p.watt)
    for (let i = 0; i < 200; i++) step(w, [[], []])
    return [w.players[0].watt - a, w.players[1].watt - b].map(n => Math.round(n))
  }
  expect(LEVEL_IDS.map(rate)).toEqual([[200, 150], [200, 200], [200, 200], [200, 260]])
})
describe.each(IDS)('%s', id => {
  test('어려움 덱도 모두 조립 규칙을 지킨다', () => {
    for (const b of ENEMIES[id].hard.deck) if (b) expect(assemble(b).ok).toBe(true)
    for (const s of ENEMIES[id].hard.cycle) expect(ENEMIES[id].hard.deck[s]).toBeTruthy()
  })
  test('쉬움은 90초 전에 쳐들어오지 않고 스킬을 쓰지 않는다', () => {
    const { w, others } = createMatch(siege('easy'), deck(SCOUT), 3, [id])
    play(w, w => others(w)[0], 89)
    for (const u of w.units) expect(dist(u.pos, w.map.bases[1])).toBeLessThan(12)
    play(w, w => others(w)[0], 120, c => expect(c.some(x => x.t === 'skill')).toBe(false))
    expect(w.units.some(u => dist(u.pos, w.map.bases[1]) > 14) || w.players[0].baseHp < 3000).toBe(true)
  })
  test('어려움도 보이지 않는 적에는 반응하지 않는다', () => {
    const log = (y: number) => {
      const { w, others } = createMatch(siege('hard'), deck(SCOUT), 5, [id]), out: Command[][] = []
      put(w, 0, SCOUT, { x: 1, y })
      play(w, w => others(w)[0], 10, c => out.push(c))
      return JSON.stringify(out)
    }
    expect(log(2)).toBe(log(29))
  })
})
test('어려움은 공중 유닛을 보면 공중을 쏘는 유닛을 더 만든다', () => {
  const share = (leg: string) => {
    let air = 0, all = 0
    for (let seed = 1; seed <= 6; seed++) {
      const { w, others } = createMatch(siege('hard'), deck(SCOUT), seed, ['swarm'])
      const b = { leg, body: 'porter', weapon: 'twin' }
      for (let i = 0; i < 4; i++) { const u = put(w, 0, b, { x: 34, y: 14 + i }); u.hp = 1e6; u.cooldown = 1e6 }
      w.players[1].watt = 1000
      play(w, w => others(w)[0], 40, cs => { for (const c of cs) if (c.t === 'produce') { all++; const r = assemble(w.players[1].deck[c.slot]!); if (r.ok && r.stats.hitsAir) air++ } })
    }
    return air / all
  }
  expect(share('beetle')).toBeGreaterThan(share('biped') + 0.15)
})
test('어려움은 크게 다친 유닛을 물리고, 보통은 끝까지 싸운다', () => {
  const back = (level: LevelId) => {
    const { w, others } = createMatch(siege(level), deck(SCOUT), 1, ['swarm'])
    const u = put(w, 1, ENEMIES.swarm.deck[0]!, { x: 24, y: 17 }), e = put(w, 0, SCOUT, { x: 17, y: 17 })
    e.cooldown = 1e6; e.hp = 1e6; u.hp = u.stats.hp * 0.3
    w.players[1].watt = 0
    play(w, w => others(w)[0], 6)
    return u.pos.x
  }
  expect(back('hard')).toBeGreaterThan(27)
  expect(back('normal')).toBeLessThan(25)
})

const store = (v: unknown) => ({ getItem: () => JSON.stringify(v), setItem() {} }) as unknown as Storage
test('예전 저장에서 이긴 상대는 보통 별로 옮긴다', () => {
  const { deck: d, owned } = defaultSave()
  const s = loadSave(store({ v: 1, owned: [...owned, 'drill'], deck: d, beaten: ['air', 'ghost'] }))
  expect(s.won).toEqual(['normal'])
  expect(s.owned).toContain('drill')
})
test('상대가 셋이던 때의 별은 하나로 합친다', () => {
  const s = loadSave(store({ ...defaultSave(), won: undefined, stars: { air: ['hard'], sniper: [], swarm: ['easy', 'hard'] }, last: { mode: 'siege', level: 'hard', enemy: 'swarm', rule: 'fog', seats: ['air'] } }))
  expect(s.won).toEqual(['easy', 'hard']); expect(s.last).toEqual({ mode: 'siege', level: 'hard', rule: 'fog' })
  expect(applyResult(s, siege('hard'), { winner: 0 }).earned.first).toBe(0) // 이미 받은 첫 승리 보상은 다시 주지 않는다
})
test('이상한 기록은 버린다', () => {
  const s = loadSave(store({ ...defaultSave(), stars: { air: ['hard', 'x', 'hard'], ghost: ['easy'], swarm: 5 }, last: { mode: 'x', level: 9 } }))
  expect(s.won).toEqual(['hard'])
  expect(s.last).toEqual(defaultSave().last)
})
test('이기면 별이 남고, 어려움 이상은 부품이 하나 더 열린다', () => {
  const win = { winner: 0 as const }
  const a = applyResult(defaultSave(), siege('hard'), win)
  expect(a.earned).toEqual({ pay: 150, first: 100 })
  expect(a.save.won).toEqual(['hard'])
  const b = applyResult(a.save, siege('easy'), win)
  expect(b.earned).toEqual({ pay: 60, first: 100 })
  expect(b.save.won).toEqual(['easy', 'hard'])
  for (const winner of [1, 'draw'] as const) expect(applyResult(a.save, siege('hard'), { winner })).toEqual({ save: a.save, earned: { pay: 0, first: 0 }, record: false })
})
