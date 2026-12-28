import { ENEMIES, GROUND_SLOT, type EnemyId, type Style } from '../data/enemies.ts'
import { MAPS } from '../data/map.ts'
import { DEFAULT_RULES, fieldOf, LEVELS, RULES, seatsOf, type Field, type Match, type Rules } from '../data/modes.ts'
import { createController } from './ai.ts'
import type { Build } from './assembly.ts'
import { createSurvival, WAVE_POOL } from './survival.ts'
import { createWorld, type Command, type World } from './world.ts'

/** 큰 맵에서 싸우는 지휘관의 덱과 버릇. smart는 넓은 덱을 쓰는 난이도인지 */
export function bigArmy(f: Field, id: EnemyId, smart: boolean): Style & { deck: (Build | null)[] } {
  const enemy = ENEMIES[id], army = smart ? enemy.hard : enemy, { ground, ...tune } = f.tune?.[id] ?? {}
  const style = { ...enemy, ...enemy.big, ...tune }, cycle = smart ? army.cycle : style.cycle
  if (!ground) return { ...style, cycle, deck: army.deck }
  return { ...style, cycle: [...cycle, ...Array<number>(Math.max(1, Math.round(cycle.length / 3))).fill(GROUND_SLOT)], deck: army.deck.map((b, i) => (i === GROUND_SLOT ? ground : b)) }
}

/** 고른 모드와 난이도로 전투와 나머지 지휘관의 조종자를 만든다. 화면과 자동 대전이 함께 쓴다. */
export function createMatch(m: Match, deck: (Build | null)[], seed: number): { w: World; /** 1번부터 차례로, 지휘관마다의 명령 */ others: (w: World) => Command[][] } {
  const level = LEVELS[m.level]
  if (m.mode === 'survival') {
    const w = createWorld([deck, WAVE_POOL], seed, { ...DEFAULT_RULES, foeBase: false })
    const siege = createSurvival(w, level.siege)
    return { w, others: w => [siege(w)] }
  }
  const field = fieldOf(m)
  if (field) {
    // 난이도는 상대에게만 붙는다. 동료의 와트는 늘 나와 같고, 머리만 난이도를 따라간다.
    const seats = seatsOf(m).map((id, i) => {
      const ally = field.sides[i + 1] === 0, brain = ally ? (level.smart ? LEVELS.hard : LEVELS.normal) : level, army = bigArmy(field, id, brain.smart)
      return { deck: army.deck, income: ally ? 1 : level.income, think: createController(army, i + 1, brain) }
    })
    const rules: Rules = { ...DEFAULT_RULES, unitCap: field.unitCap, baseHp: field.baseHp, ffa: field.mode === 'ffa', income: [1, ...seats.map(s => s.income)] }
    return { w: createWorld([deck, ...seats.map(s => s.deck)], seed, rules, { map: MAPS[field.map], sides: field.sides }), others: w => seats.map(s => s.think(w)) }
  }
  const enemy = ENEMIES[m.enemy], extra = m.mode === 'special' ? RULES[m.rule].rules : {}
  const army = extra.airOnly ? enemy.sky : level.smart ? enemy.hard : enemy
  const rules: Rules = { ...DEFAULT_RULES, ...extra, income: [extra.income?.[0] ?? 1, (extra.income?.[1] ?? 1) * level.income] }
  const think = createController({ ...enemy, cycle: army.cycle }, 1, level)
  return { w: createWorld([deck, army.deck], seed, rules), others: w => [think(w)] }
}
