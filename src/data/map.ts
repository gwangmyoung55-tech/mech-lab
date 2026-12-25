export type GameMap = { width: number; height: number; blocked: boolean[]; bases: [{ x: number; y: number }, { x: number; y: number }] }

const W = 48, H = 32
/** [x0, y0, x1, y1). 각 장애물은 맵 중심을 기준으로 점대칭 복사된다. */
const ROCKS = [
  [15, 8, 33, 11], // 위쪽 능선. 대칭 복사본과 함께 길을 세 갈래로 나눈다.
  [21, 14, 24, 16],
  [10, 4, 12, 7],
  [10, 24, 12, 27],
]
const BASE_BLOCK = [2, 14, 6, 18]

function build(): GameMap {
  const blocked = new Array<boolean>(W * H).fill(false)
  for (const [x0, y0, x1, y1] of [...ROCKS, BASE_BLOCK])
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      blocked[y * W + x] = true
      blocked[(H - 1 - y) * W + (W - 1 - x)] = true
    }
  return { width: W, height: H, blocked, bases: [{ x: 4, y: 16 }, { x: 44, y: 16 }] }
}
export const MAP: GameMap = build()
