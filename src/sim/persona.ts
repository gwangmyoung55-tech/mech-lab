import { ENEMIES, GROUND_SLOT, type EnemyId, type Style } from '../data/enemies.ts'
import type { Field } from '../data/modes.ts'
import type { Build } from './assembly.ts'

export type Army = Style & { deck: (Build | null)[] }
const IDS = Object.keys(ENEMIES) as EnemyId[]

/** 큰 맵에서 쓰는 한 갈래의 덱과 버릇. smart는 넓은 덱을 쓰는 난이도인지 */
export function bigArmy(f: Field, id: EnemyId, smart: boolean): Army {
  const enemy = ENEMIES[id], swap = enemy.bigHard, { ground, ...tune } = f.tune?.[id] ?? {}
  const army = !smart ? enemy : swap ? { ...enemy.hard, deck: enemy.hard.deck.map((b, i) => swap[i] ?? b) } : enemy.hard
  const style = { ...enemy, ...enemy.big, ...tune }, cycle = smart ? army.cycle : style.cycle
  if (!ground) return { ...style, cycle, deck: army.deck }
  return { ...style, cycle: [...cycle, ...Array<number>(Math.max(1, Math.round(cycle.length / 3))).fill(GROUND_SLOT)], deck: army.deck.map((b, i) => (i === GROUND_SLOT ? ground : b)) }
}

/** 한 갈래만 쓰는 부대 */
export function pureArmy(id: EnemyId, smart: boolean, sky: boolean, field: Field | null): Army {
  if (field) return bigArmy(field, id, smart)
  const enemy = ENEMIES[id]
  return { ...enemy, ...(sky ? enemy.sky : smart ? enemy.hard : { deck: enemy.deck, cycle: enemy.cycle }) }
}

/** 지휘관의 성격을 새로 뽑는다. 주력 부대에 다른 갈래의 유닛을 섞고, 작전 버릇도 저마다 다르다. */
export function rollArmy(rng: () => number, smart: boolean, sky: boolean, field: Field | null): Army {
  const any = <T>(list: T[]): T => list[Math.floor(rng() * list.length)]
  const main = any(IDS), other = any(IDS.filter(id => id !== main)), base = pureArmy(main, smart, sky, field)
  const pool = (sky ? ENEMIES[other].sky : ENEMIES[other]).deck.filter(b => b !== null), first = any(pool), rest = pool.filter(b => b !== first)
  const guests = rest.length && rng() < 0.5 ? [first, any(rest)] : [first]
  const deck = [...base.deck], slots = guests.map(g => { const at = deck.findIndex(b => JSON.stringify(b) === JSON.stringify(g)); return at < 0 ? deck.push(g) - 1 : at })
  // 섞은 유닛은 만드는 것의 20–40%
  const share = 0.2 + rng() * 0.2, cycle = [...base.cycle, ...base.cycle, ...base.cycle], n = Math.max(1, Math.round((cycle.length * share) / (1 - share)))
  for (let i = 0; i < n; i++) cycle.push(slots[i % slots.length])
  return { deck, cycle, wave: Math.max(3, base.wave + Math.floor(rng() * 3) - 1), via: base.via, habit: { split: rng() * 0.6, raid: rng() * 0.8, nerve: 0.3 + rng() * 0.15 } }
}
