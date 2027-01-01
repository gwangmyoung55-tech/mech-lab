/** 와트가 모자랄 때 누른 생산을 차례로 적어 두는 예약표. 값은 덱의 칸 번호다. */
export const BOOK_LIMIT = 5
/** 맨 뒤에 예약한다. 자리가 없으면 null */
export const book = (list: readonly number[], slot: number): number[] | null => (list.length >= BOOK_LIMIT ? null : [...list, slot])
/** 그 칸의 마지막 예약을 지운다. */
export const unbook = (list: readonly number[], slot: number): number[] => { const i = list.lastIndexOf(slot); return list.filter((_, k) => k !== i) }
/** 맨 앞 예약을 지금 만들 수 있는지. 뒤의 싼 유닛이 앞지르지 않는다. */
export const bookReady = (list: readonly number[], watt: number, costs: readonly number[], room: boolean): boolean => list.length > 0 && room && watt >= costs[list[0]]
