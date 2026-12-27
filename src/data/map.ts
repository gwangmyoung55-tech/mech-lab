type Spot = { x: number; y: number }
/** face는 기지가 바라보는 쪽(길이 1). 새 유닛이 그 앞마당에 나온다. */
export type Base = Spot & { face: Spot }
export type MapId = 'canyon' | 'pit'
/** [x0, y0, x1, y1) */
export type Box = [number, number, number, number]
export type GameMap = {
  id: MapId; name: string; desc: string; width: number; height: number
  /** 지상 유닛이 못 지나는 칸. 바위, 구멍, 기지 자리 */
  blocked: boolean[]
  /** 바위가 아니라 뚫린 구멍인 곳 */
  pits: Box[]
  bases: Base[]
}

const fill = (blocked: boolean[], width: number, [x0, y0, x1, y1]: Box, turn: (x: number, y: number) => number[][]): void => {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) for (const [a, b] of turn(x, y)) blocked[b * width + a] = true
}

/** 기지전의 맵. 각 장애물은 맵 중심을 기준으로 점대칭 복사된다. */
function canyon(): GameMap {
  const W = 48, H = 32, blocked = new Array<boolean>(W * H).fill(false)
  const rocks: Box[] = [
    [15, 8, 33, 11], // 위쪽 능선. 대칭 복사본과 함께 길을 세 갈래로 나눈다.
    [21, 14, 24, 16],
    [10, 4, 12, 7],
    [10, 24, 12, 27],
    [2, 14, 6, 18], // 기지
  ]
  for (const r of rocks) fill(blocked, W, r, (x, y) => [[x, y], [W - 1 - x, H - 1 - y]])
  return { id: 'canyon', name: '협곡', desc: '능선이 길을 셋으로 나눠요.', width: W, height: H, blocked, pits: [], bases: [{ x: 4, y: 16, face: { x: 1, y: 0 } }, { x: 44, y: 16, face: { x: -1, y: 0 } }] }
}

/** 네 구석의 기지와 가운데 구멍. 90도씩 돌려 복사해서 네 자리가 똑같다. */
function pit(): GameMap {
  const N = 72, blocked = new Array<boolean>(N * N).fill(false), hole: Box = [22, 22, 50, 50], k = Math.SQRT1_2
  const rocks: Box[] = [
    [27, 10, 45, 13], // 변마다 안쪽 고리 길과 바깥 길을 나눈다
    [17, 17, 20, 20], // 기지와 구멍 사이의 엄폐물
    [20, 4, 22, 7], [50, 4, 52, 7],
    [8, 8, 12, 12], // 기지
  ]
  for (const r of [...rocks, hole]) fill(blocked, N, r, (x, y) => [[x, y], [N - 1 - y, x], [N - 1 - x, N - 1 - y], [y, N - 1 - x]])
  return {
    id: 'pit', name: '큰 구멍', desc: '네 구석의 기지가 구멍을 두고 맞서요. 구멍은 공중 유닛만 건너요.', width: N, height: N, blocked, pits: [hole],
    bases: [{ x: 10, y: 10, face: { x: k, y: k } }, { x: 62, y: 62, face: { x: -k, y: -k } }, { x: 62, y: 10, face: { x: -k, y: k } }, { x: 10, y: 62, face: { x: k, y: -k } }],
  }
}
export const MAP: GameMap = canyon()
export const MAPS: Record<MapId, GameMap> = { canyon: MAP, pit: pit() }
