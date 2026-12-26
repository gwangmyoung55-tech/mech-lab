import { ENEMIES } from '../data/enemies.ts'
import { DEFAULT_RULES, LEVELS, RULES, type Match, type Rules } from '../data/modes.ts'
import { createController } from './ai.ts'
import type { Build } from './assembly.ts'
import { createSurvival, WAVE_POOL } from './survival.ts'
import { createWorld, type Command, type World } from './world.ts'

/** 고른 모드와 난이도로 전투와 상대 조종자를 만든다. 화면과 자동 대전이 함께 쓴다. */
export function createMatch(m: Match, deck: (Build | null)[], seed: number): { w: World; foe: (w: World) => Command[] } {
  const level = LEVELS[m.level]
  if (m.mode === 'survival') {
    const w = createWorld([deck, WAVE_POOL], seed, { ...DEFAULT_RULES, foeBase: false })
    return { w, foe: createSurvival(w, level.siege) }
  }
  const enemy = ENEMIES[m.enemy], extra = m.mode === 'special' ? RULES[m.rule].rules : {}
  const army = extra.airOnly ? enemy.sky : level.smart ? enemy.hard : enemy
  const rules: Rules = { ...DEFAULT_RULES, ...extra, income: [extra.income?.[0] ?? 1, (extra.income?.[1] ?? 1) * level.income] }
  return { w: createWorld([deck, army.deck], seed, rules), foe: createController({ ...enemy, cycle: army.cycle }, 1, level) }
}
