import { DEFAULT_BASE, rollBase, type BaseBuild } from '../data/baseParts.ts'
import type { EnemyId } from '../data/enemies.ts'
import { MAPS } from '../data/map.ts'
import { DEFAULT_RULES, fieldOf, LEVELS, RULES, type Match, type Rules } from '../data/modes.ts'
import { createController } from './ai.ts'
import type { Build } from './assembly.ts'
import { pureArmy, rollArmy } from './persona.ts'
import { createSurvival, WAVE_POOL } from './survival.ts'
import { createWorld, mulberry32, type Command, type World } from './world.ts'

/** 고른 모드와 난이도로 전투와 나머지 지휘관의 조종자를 만든다. 화면과 자동 대전이 함께 쓴다.
 *  지휘관의 성격은 씨앗에서 뽑는다. kinds는 자동 대전과 테스트가 갈래를 정해 비교할 때만 쓴다. */
export function createMatch(m: Match, deck: (Build | null)[], seed: number, kinds?: EnemyId[], mine: BaseBuild = DEFAULT_BASE): { w: World; /** 1번부터 차례로, 지휘관마다의 명령 */ others: (w: World) => Command[][] } {
  const level = LEVELS[m.level], dice = mulberry32(seed ^ 0x2f6e2b1)
  /** 상대 기지의 부품. 갈래를 정해 비교할 때는 모두 기본 기지로 싸운다 */
  const base = (parts: number): BaseBuild => (kinds ? DEFAULT_BASE : rollBase(dice, parts))
  if (m.mode === 'survival') {
    const w = createWorld([deck, WAVE_POOL], seed, { ...DEFAULT_RULES, foeBase: false }, undefined, [mine])
    const siege = createSurvival(w, level.siege)
    return { w, others: w => [siege(w)] }
  }
  const field = fieldOf(m), roll = mulberry32(seed ^ 0x5bd1e995)
  const recruit = (i: number, smart: boolean, sky = false) => (kinds ? pureArmy(kinds[i], smart, sky, field) : rollArmy(roll, smart, sky, field))
  if (field) {
    // 난이도는 상대에게만 붙는다. 동료의 와트는 늘 나와 같고, 머리만 난이도를 따라간다.
    const seats = field.sides.slice(1).map((side, i) => {
      const ally = side === 0, brain = ally ? (level.smart ? LEVELS.hard : LEVELS.normal) : level, army = recruit(i, brain.smart)
      return { deck: army.deck, base: base(brain.baseParts), income: ally ? 1 : level.income, think: createController(army, i + 1, brain) }
    })
    const rules: Rules = { ...DEFAULT_RULES, unitCap: field.unitCap, baseHp: field.baseHp, ffa: field.mode === 'ffa', income: [1, ...seats.map(s => s.income)] }
    return { w: createWorld([deck, ...seats.map(s => s.deck)], seed, rules, { map: MAPS[field.map], sides: field.sides }, [mine, ...seats.map(s => s.base)]), others: w => seats.map(s => s.think(w)) }
  }
  const extra = m.mode === 'special' ? RULES[m.rule].rules : {}
  const army = recruit(0, level.smart, extra.airOnly)
  const rules: Rules = { ...DEFAULT_RULES, ...extra, income: [extra.income?.[0] ?? 1, (extra.income?.[1] ?? 1) * level.income] }
  const think = createController(army, 1, level)
  return { w: createWorld([deck, army.deck], seed, rules, undefined, [mine, base(level.baseParts)]), others: w => [think(w)] }
}
