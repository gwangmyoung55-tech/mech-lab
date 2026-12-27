import { describe, expect, test } from 'vitest'
import { ENEMIES, type EnemyId } from '../src/data/enemies.ts'
import { LEVEL_IDS, type LevelId, type Match } from '../src/data/modes.ts'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { assemble } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { step, type Command, type World } from '../src/sim/world.ts'
import { deck, dist, put, SCOUT } from './helpers.ts'

const siege = (enemy: EnemyId, level: LevelId): Match => ({ mode: 'siege', enemy, level, rule: 'rich' })
const play = (w: World, foe: (w: World) => Command[], seconds: number, each: (c: Command[]) => void = () => {}) => {
  for (let i = 0; i < seconds * 20; i++) { const c = foe(w); each(c); step(w, [[], c]) }
}
const IDS = Object.keys(ENEMIES) as EnemyId[]

test('난이도는 상대의 와트 속도만 바꾸고 내 와트는 그대로다', () => {
  const rate = (level: LevelId) => {
    const { w } = createMatch(siege('air', level), deck(SCOUT), 1)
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
    const { w, others } = createMatch(siege(id, 'easy'), deck(SCOUT), 3)
    play(w, w => others(w)[0], 89)
    for (const u of w.units) expect(dist(u.pos, w.map.bases[1])).toBeLessThan(12)
    play(w, w => others(w)[0], 120, c => expect(c.some(x => x.t === 'skill')).toBe(false))
    expect(w.units.some(u => dist(u.pos, w.map.bases[1]) > 14) || w.players[0].baseHp < 3000).toBe(true)
  })
  test('어려움도 보이지 않는 적에는 반응하지 않는다', () => {
    const log = (y: number) => {
      const { w, others } = createMatch(siege(id, 'hard'), deck(SCOUT), 5), out: Command[][] = []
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
      const { w, others } = createMatch(siege('swarm', 'hard'), deck(SCOUT), seed)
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
    const { w, others } = createMatch(siege('swarm', level), deck(SCOUT), 1)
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
  expect(s.stars).toEqual({ air: ['normal'], sniper: [], swarm: [] })
  expect(s.owned).toContain('drill')
})
test('이상한 기록은 버린다', () => {
  const s = loadSave(store({ ...defaultSave(), stars: { air: ['hard', 'x', 'hard'], ghost: ['easy'], swarm: 5 }, last: { mode: 'x', level: 9 } }))
  expect(s.stars).toEqual({ air: ['hard'], sniper: [], swarm: [] })
  expect(s.last).toEqual(defaultSave().last)
})
test('이기면 별이 남고, 어려움 이상은 부품이 하나 더 열린다', () => {
  const win = { winner: 0 as const }
  const a = applyResult(defaultSave(), siege('air', 'hard'), win)
  expect(a.earned).toEqual({ pay: 150, first: 100 })
  expect(a.save.stars.air).toEqual(['hard'])
  const b = applyResult(a.save, siege('air', 'easy'), win)
  expect(b.earned).toEqual({ pay: 60, first: 100 })
  expect(b.save.stars.air).toEqual(['easy', 'hard'])
  for (const winner of [1, 'draw'] as const) expect(applyResult(a.save, siege('swarm', 'hard'), { winner })).toEqual({ save: a.save, earned: { pay: 0, first: 0 }, record: false })
})
