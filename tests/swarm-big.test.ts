import { expect, test } from 'vitest'
import { ENEMIES } from '../src/data/enemies.ts'
import { FIELDS } from '../src/data/modes.ts'
import { assemble } from '../src/sim/assembly.ts'
import { bigArmy, pureArmy } from '../src/sim/persona.ts'

const shields = (deck: { body: string }[] | unknown[]) => (deck as ({ body: string } | null)[]).filter(b => b?.body === 'shield').length

test('여럿이 싸우는 어려움에서는 방패가 올빼미가 아니라 개미떼에 있고, 둘이 싸울 때는 그대로다', () => {
  for (const f of FIELDS) {
    expect(shields(bigArmy(f, 'swarm', true).deck)).toBe(1); expect(shields(bigArmy(f, 'sniper', true).deck)).toBe(0)
    for (const id of ['swarm', 'sniper', 'air'] as const) for (const b of bigArmy(f, id, true).deck) if (b) expect(assemble(b).ok).toBe(true)
  }
  expect(pureArmy('swarm', true, false, null).deck).toBe(ENEMIES.swarm.hard.deck); expect(shields(ENEMIES.swarm.hard.deck)).toBe(0); expect(shields(ENEMIES.sniper.hard.deck)).toBe(1)
})
test('큰 맵의 개미떼는 드릴보다 속사포를 많이 만들고 더 모아서 나간다', () => {
  const a = bigArmy(FIELDS[0], 'swarm', false), share = (w: string) => a.cycle.filter(s => a.deck[s]?.weapon === w).length
  expect(share('rapid')).toBeGreaterThan(share('drill')); expect(a.wave).toBeGreaterThan(ENEMIES.swarm.wave)
})
