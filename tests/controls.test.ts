import { expect, test } from 'vitest'
import { applyResult, defaultSave, loadSave } from '../src/progress.ts'
import { book, BOOK_LIMIT, bookReady, unbook } from '../src/ui/booking.ts'
import { COACH, coachStep, SQUAD, type CoachState } from '../src/ui/coach.ts'

const store = (x: unknown) => ({ getItem: () => JSON.stringify(x) }) as unknown as Storage

test('생산 예약은 누른 차례대로 다섯까지 쌓인다', () => {
  let list: number[] = []
  for (let i = 0; i < BOOK_LIMIT; i++) list = book(list, i % 2)!
  expect(list).toEqual([0, 1, 0, 1, 0]); expect(book(list, 2)).toBeNull()
  expect(unbook(list, 1)).toEqual([0, 1, 0, 0]); expect(unbook([0], 3)).toEqual([0])
})
test('예약은 맨 앞 유닛의 와트가 차고 자리가 있을 때만 나온다', () => {
  const costs = [170, 310]
  expect(bookReady([1, 0], 200, costs, true)).toBe(false) // 뒤의 싼 유닛이 앞지르지 않는다
  expect(bookReady([1, 0], 310, costs, true)).toBe(true)
  expect(bookReady([1], 1000, costs, false)).toBe(false); expect(bookReady([], 1000, costs, true)).toBe(false)
})
test('연습은 한 단계씩 나아가고 되돌아가지 않는다', () => {
  const idle = { order: { t: 'idle' as const } }, go = { order: { t: 'attackMove' as const, to: { x: 1, y: 1 } } }
  const s = (mine: CoachState['mine'], selected = 0): CoachState => ({ mine, selected })
  expect(coachStep(0, s([]))).toBe(0); expect(coachStep(0, s([idle]))).toBe(1)
  expect(coachStep(1, s([idle]))).toBe(1); expect(coachStep(1, s([idle], 1))).toBe(2)
  expect(coachStep(2, s([{ order: { t: 'move', to: { x: 1, y: 1 } } }]))).toBe(2); expect(coachStep(2, s([go]))).toBe(3)
  expect(coachStep(3, s([]))).toBe(3); expect(coachStep(3, s(Array(SQUAD).fill(idle)))).toBe(4)
  expect(coachStep(4, s([go]))).toBe(4); expect(coachStep(4, s(Array(SQUAD).fill(go)))).toBe(COACH.length)
  expect(coachStep(COACH.length, s([]))).toBe(COACH.length)
})
test('처음 하는 사람은 쉬움에서 연습과 함께 시작한다', () => {
  const s = defaultSave()
  expect(s.last).toMatchObject({ mode: 'siege', level: 'easy' }); expect(s.taught).toBe(false)
  expect(loadSave(store({ ...s, taught: true })).taught).toBe(true)
  const { taught: _, ...old } = s
  expect(loadSave(store(old)).taught).toBe(false)
  // 연습이 없던 때부터 하던 사람에게는 다시 가르치지 않고, 고른 난이도도 그대로 둔다
  const back = loadSave(store({ ...old, coins: 20, last: { mode: 'siege', level: 'normal', rule: 'rich' } }))
  expect(back.taught).toBe(true); expect(back.last.level).toBe('normal')
})
test('1분을 넘겨 싸우면 져도 크레딧을 받는다', () => {
  const pay = (time: number) => applyResult(defaultSave(), defaultSave().last, { winner: 1, time }).earned.pay
  expect(pay(59)).toBe(0); expect(pay(61)).toBe(20)
})
