import { describe, expect, test } from 'vitest'
import { ENEMIES, type EnemyId } from '../src/data/enemies.ts'
import { createAi } from '../src/sim/ai.ts'
import { assemble } from '../src/sim/assembly.ts'
import { step, type Command } from '../src/sim/world.ts'
import { deck, put, SCOUT, world } from './helpers.ts'

describe.each(['swarm', 'sniper', 'air'] as EnemyId[])('%s', id => {
  test('덱이 모두 조립 규칙을 지킨다', () => {
    const builds = ENEMIES[id].deck.filter(b => b !== null)
    expect(builds.length).toBeGreaterThan(1)
    for (const b of builds) expect(assemble(b).ok).toBe(true)
  })
  test('60초 안에 3기 이상 만들고 와트를 넘겨 쓰지 않는다', () => {
    const w = world(deck(SCOUT), ENEMIES[id].deck), ai = createAi(id, 1)
    let made = 0
    for (let i = 0; i < 1200; i++) {
      const cmds = ai(w)
      const cost = cmds.reduce((n, c) => {
        if (c.t !== 'produce') return n
        const r = assemble(w.players[1].deck[c.slot]!)
        return n + (r.ok ? r.stats.watt : Infinity)
      }, 0)
      expect(cost).toBeLessThanOrEqual(w.players[1].watt + 1)
      const before = w.nextId
      step(w, [[], cmds]); made += w.nextId - before
    }
    expect(made).toBeGreaterThanOrEqual(3)
  })
  test('보이지 않는 적의 위치에는 반응하지 않는다', () => {
    const play = (y: number) => {
      const w = world(deck(SCOUT), ENEMIES[id].deck), ai = createAi(id, 1), log: Command[][] = []
      const hidden = put(w, 0, SCOUT, { x: 1, y })
      for (let i = 0; i < 200; i++) { const c = ai(w); log.push(c); step(w, [[], c]); expect(hidden.hp).toBe(200) }
      return JSON.stringify(log)
    }
    expect(play(2)).toBe(play(29))
  })
})
