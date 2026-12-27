/** 지휘관의 색. main과 dark는 유닛과 기지에, ui는 막대와 미니맵에 쓴다. */
export const PAINTS: { main: number; dark: number; ui: string }[] = [
  { main: 0x2f6db5, dark: 0x1f4a80, ui: '#4b93e6' }, // 나
  { main: 0xc9472e, dark: 0x8f2d1c, ui: '#ec6245' },
  { main: 0x1f9e88, dark: 0x136657, ui: '#34cdb2' }, // 동료
  { main: 0x5fb0d8, dark: 0x3a7596, ui: '#8ad4f5' }, // 동료
  { main: 0xb23f8f, dark: 0x742659, ui: '#e873c3' },
  { main: 0xc8941f, dark: 0x855f10, ui: '#efbe45' },
  { main: 0x6f9a35, dark: 0x47641f, ui: '#a5d25c' },
  { main: 0x7a58c4, dark: 0x4d3485, ui: '#ab8df2' },
]
const MATES = [2, 3], FOES = [1, 4, 5, 6, 7]
/** 지휘관마다 쓸 색 번호. 0번(나)은 늘 파랑이고 동료는 푸른 계열, 상대는 나머지다. */
export function paintsOf(sides: number[]): number[] {
  let mate = 0, foe = 0
  return sides.map((s, i) => (i === 0 ? 0 : s === sides[0] ? MATES[mate++] : FOES[foe++]))
}
