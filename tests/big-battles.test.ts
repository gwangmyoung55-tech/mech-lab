import { expect, test } from 'vitest'
import type { Match } from '../src/data/modes.ts'
import { applyResult, defaultSave, loadSave, writeSave, type Save } from '../src/progress.ts'
import type { World } from '../src/sim/world.ts'

const team: Match = { mode: 'team', level: 'normal', enemy: 'air', rule: 'rich', map: 'pit', seats: ['air', 'air', 'sniper'] }, ffa: Match = { ...team, mode: 'ffa' }
const end = (winner: World['winner'], place = 0, time = 400) => ({ winner, time, players: Array.from({ length: 4 }, () => ({ place })) }) as unknown as World
const store = (x?: unknown) => { const m = new Map<string, string>(x ? [['mech-lab', JSON.stringify(x)]] : []); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage }

test('팀전을 이기면 기지전의 1.5배를 받고, 처음 이긴 난이도마다 100을 더 받는다', () => {
  const a = applyResult(defaultSave(), team, end(0))
  expect(a.earned).toEqual({ pay: 150, first: 100 }); expect(a.record).toBe(true)
  const b = applyResult(a.save, team, end(0))
  expect(b.earned).toEqual({ pay: 150, first: 0 }); expect(b.record).toBe(false)
  expect(applyResult(a.save, { ...team, level: 'hard' }, end(0)).earned).toEqual({ pay: 225, first: 100 })
  // 각개전투의 첫 승리는 따로 센다. 기지전의 별은 그대로다.
  expect(applyResult(a.save, ffa, end(0, 1)).earned).toEqual({ pay: 150, first: 100 })
  expect(a.save.stars).toEqual(defaultSave().stars)
})
test('팀전에서 지면 기지전에서 졌을 때와 같다', () => {
  expect(applyResult(defaultSave(), team, end(1)).earned).toEqual({ pay: 20, first: 0 })
  expect(applyResult(defaultSave(), team, end(1, 0, 60)).earned).toEqual({ pay: 0, first: 0 })
})
test('각개전투 2등은 1등 몫의 절반을 받고, 첫 승리 몫은 없다', () => {
  const r = applyResult(defaultSave(), ffa, end(2, 2))
  expect(r.earned).toEqual({ pay: 75, first: 0 }); expect(r.record).toBe(false)
  expect(applyResult(defaultSave(), ffa, end(null, 3)).earned).toEqual({ pay: 20, first: 0 }) // 먼저 탈락하고 나와도 순위는 정해져 있다
  expect(applyResult(defaultSave(), ffa, end('draw', 1)).earned).toEqual({ pay: 75, first: 0 }) // 함께 1등이면 비긴 것
})
test('이긴 난이도와 고른 맵·자리가 저장되고, 예전 저장도 그대로 읽는다', () => {
  const s = store(), save: Save = { ...applyResult(defaultSave(), team, end(0)).save, last: ffa }
  writeSave(s, save); expect(loadSave(s)).toEqual(save)
  const { big: _, ...old } = defaultSave(), back = loadSave(store({ ...old, coins: 70 }))
  expect(back.big).toEqual({}); expect(back.coins).toBe(70); expect(back.last).toEqual(defaultSave().last)
  const odd = loadSave(store({ ...old, big: { 'team:pit': ['hard', 'x'], 'team:moon': ['hard'] }, last: { ...team, map: 'moon', seats: ['x', 'swarm'] } }))
  expect(odd.big).toEqual({ 'team:pit': ['hard'] }); expect(odd.last.map).toBeUndefined(); expect(odd.last.seats).toBeUndefined()
})
test('여섯이 싸우는 각개전투는 2등이 절반, 3등이 4분의 1을 받는다', () => {
  const six = { ...ffa, map: 'factory' as const }, over = (place: number) => ({ winner: 5, time: 400, players: Array.from({ length: 6 }, () => ({ place })) }) as unknown as World
  expect([2, 3, 4].map(p => applyResult(defaultSave(), six, over(p)).earned.pay)).toEqual([75, 38, 20])
  expect(applyResult(defaultSave(), { ...team, map: 'front' }, end(0)).save.big).toEqual({ 'team:front': ['normal'] })
})
