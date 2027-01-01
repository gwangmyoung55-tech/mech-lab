import type { Unit } from '../sim/world.ts'

/** 첫 전투에서 한 단계씩 따라 하는 연습. 끝낸 단계로는 돌아가지 않는다. */
export type CoachState = { mine: Pick<Unit, 'order'>[]; selected: number }
/** 한꺼번에 보내 볼 유닛 수 */
export const SQUAD = 5
const marching = (s: CoachState): number => s.mine.filter(u => u.order.t === 'attackMove' || u.order.t === 'attack').length

export const COACH: { text: string; done: (s: CoachState) => boolean }[] = [
  { text: '<kbd>1</kbd>을 눌러 첫 유닛을 만드세요.', done: s => s.mine.length > 0 },
  { text: '<kbd>Space</kbd>를 눌러 유닛을 모두 선택하세요.', done: s => s.selected > 0 },
  { text: '<kbd>A</kbd>를 누르고 길 앞쪽을 클릭하세요. 적을 만나면 싸우면서 가요.', done: s => marching(s) > 0 },
  { text: `<kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd>으로 유닛을 ${SQUAD}기까지 모으세요. 와트가 모자라면 예약돼요.`, done: s => s.mine.length >= SQUAD },
  { text: '<kbd>Space</kbd>, <kbd>A</kbd>를 차례로 누르고 미니맵의 빨간 기지를 클릭해 모두 보내세요.', done: s => marching(s) >= SQUAD },
]
/** 지금 상태에서 서 있을 단계. COACH.length면 연습이 끝났다. */
export const coachStep = (at: number, s: CoachState): number => (at < COACH.length && COACH[at].done(s) ? at + 1 : at)
