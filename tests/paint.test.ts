import { expect, test } from 'vitest'
import { MAPS } from '../src/data/map.ts'
import type { Match } from '../src/data/modes.ts'
import { PAINTS, paintsOf } from '../src/render/paint.ts'
import { callNames } from '../src/ui/labels.ts'
import { createMatch } from '../src/sim/match.ts'
import { hollow } from '../src/render/scenery.ts'

const m: Match = { mode: 'team', level: 'normal', enemy: 'air', rule: 'rich', map: 'pit', seats: ['air', 'swarm', 'swarm'] }
test('나는 늘 파랑이고, 지휘관마다 색이 다르다', () => {
  const team = paintsOf([0, 0, 1, 1]), ffa = paintsOf([0, 1, 2, 3, 4, 5])
  expect(paintsOf([0, 1])).toEqual([0, 1]) // 1:1은 예전 그대로 파랑과 빨강
  for (const p of [team, ffa]) { expect(p[0]).toBe(0); expect(new Set(p).size).toBe(p.length); for (const i of p) expect(PAINTS[i]).toBeDefined() }
  expect(team[1]).not.toBe(ffa[1]) // 동료는 적의 색을 쓰지 않는다
  expect(paintsOf([0, 0, 0, 1, 1, 1]).slice(3)).not.toContain(team[1])
})
test('같은 성격이 둘이면 번호로 가른다', () => {
  expect(callNames(m)).toEqual(['나', '말벌', '개미떼 1', '개미떼 2'])
  expect(callNames({ ...m, mode: 'siege' })).toEqual(['나', '말벌'])
})
test('여러 자리 전투에는 자리마다 색과 이름이 있다', () => {
  const { w } = createMatch(m, [], 1)
  expect(paintsOf(w.players.map(p => p.side)).length).toBe(callNames(m).length)
})
test('구멍 칸만 비워 그린다', () => {
  expect(hollow(MAPS.pit, 36, 36)).toBe(true); expect(hollow(MAPS.pit, 30, 11)).toBe(false); expect(hollow(MAPS.canyon, 24, 9)).toBe(false)
})
