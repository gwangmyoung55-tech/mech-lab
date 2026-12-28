type Spot = { x: number; y: number }
/** face는 기지가 바라보는 쪽(길이 1). 새 유닛이 그 앞마당에 나온다. */
export type Base = Spot & { face: Spot }
export type MapId = 'canyon' | 'pit' | 'front' | 'factory'
/** [x0, y0, x1, y1) */
export type Box = [number, number, number, number]
export type GameMap = {
  id: MapId; name: string; desc: string; width: number; height: number
  /** 지상 유닛이 못 지나는 칸. 바위, 구멍, 기지 자리 */
  blocked: boolean[]
  /** 바위가 아니라 뚫린 구멍인 곳 */
  pits: Box[]
  bases: Base[]
  /** 발전소 자리 */
  plants: Spot[]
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
  return { id: 'canyon', name: '협곡', desc: '능선이 길을 셋으로 나눠요.', width: W, height: H, blocked, pits: [], plants: [], bases: [{ x: 4, y: 16, face: { x: 1, y: 0 } }, { x: 44, y: 16, face: { x: -1, y: 0 } }] }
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
    id: 'pit', name: '큰 구멍', desc: '네 구석의 기지가 구멍을 두고 맞서요. 구멍은 공중 유닛만 건너요.', width: N, height: N, blocked, pits: [hole], plants: [],
    bases: [{ x: 10, y: 10, face: { x: k, y: k } }, { x: 62, y: 62, face: { x: -k, y: -k } }, { x: 62, y: 10, face: { x: -k, y: k } }, { x: 10, y: 62, face: { x: k, y: -k } }],
  }
}
/** 길쭉한 3 대 3 맵. 능선이 길을 셋으로 나누고, 길마다 가운데에 발전소가 있다. 반 바퀴 돌리면 겹친다. */
function front(): GameMap {
  const W = 104, H = 56, blocked = new Array<boolean>(W * H).fill(false), c = Math.cos(0.5), s = Math.sin(0.5)
  const rocks: Box[] = [
    [32, 17, 42, 20], [47, 17, 57, 20], [62, 17, 72, 20], // 위쪽 능선. 틈이 둘
    [43, 2, 45, 6], [59, 10, 61, 14], // 위쪽 발전소의 엄폐물
    [44, 23, 46, 26], [44, 30, 46, 33], // 가운데 발전소의 엄폐물
    [15, 25, 17, 31], // 앞 기지 뒤의 담
    [22, 26, 26, 30], [7, 10, 11, 14], [7, 42, 11, 46], // 기지
  ]
  for (const r of rocks) fill(blocked, W, r, (x, y) => [[x, y], [W - 1 - x, H - 1 - y]])
  const left: Base[] = [{ x: 24, y: 28, face: { x: 1, y: 0 } }, { x: 9, y: 12, face: { x: c, y: s } }, { x: 9, y: 44, face: { x: c, y: -s } }]
  return {
    id: 'front', name: '긴 전선', desc: '내가 앞 기지예요. 길 셋의 발전소를 차지하면 우리 팀 와트가 빨리 차요.', width: W, height: H, blocked, pits: [],
    plants: [{ x: 52, y: 8 }, { x: 52, y: 28 }, { x: 52, y: 48 }],
    bases: [...left, ...left.map(b => ({ x: W - b.x, y: H - b.y, face: { x: -b.face.x, y: -b.face.y } }))],
  }
}

/** 여섯 기지가 정육각형으로 놓이고 이웃은 모두 다른 편이다. 이웃 사이는 벽, 가운데는 발전소가 있는 광장. */
function factory(): GameMap {
  const W = 88, H = 72, cx = W / 2, cy = H / 2, blocked = new Array<boolean>(W * H).fill(false)
  const flip = (x: number, y: number) => [[x, y], [W - 1 - x, y], [x, H - 1 - y], [W - 1 - x, H - 1 - y]]
  const rocks: Box[] = [
    [43, 0, 44, 15], // 위아래 이웃 사이의 벽
    [35, 26, 38, 28], [32, 34, 34, 36], // 광장의 엄폐물
    [24, 3, 28, 7], [6, 34, 10, 38], // 기지
  ]
  for (const r of rocks) fill(blocked, W, r, flip)
  // 비스듬한 벽: 왼쪽 위와 왼쪽 기지의 한가운데를 가운데 쪽으로 가른다.
  for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
    const dx = cx - x - 0.5, dy = cy - y - 0.5, along = dx * Math.cos(Math.PI / 6) + dy * Math.sin(Math.PI / 6), off = Math.abs(dx * Math.sin(Math.PI / 6) - dy * Math.cos(Math.PI / 6))
    if (along > 21 && off < 1.1) for (const [a, b] of flip(x, y)) blocked[b * W + a] = true
  }
  const base = (x: number, y: number): Base => { const d = Math.hypot(cx - x, cy - y); return { x, y, face: { x: (cx - x) / d, y: (cy - y) / d } } }
  return {
    id: 'factory', name: '뒤섞인 공장', desc: '바로 옆 이웃이 모두 적이에요. 가운데 발전소로 가면 어디로든 가까워요.', width: W, height: H, blocked, pits: [], plants: [{ x: cx, y: cy }],
    bases: [base(26, 5), base(26, 67), base(80, 36), base(62, 5), base(62, 67), base(8, 36)],
  }
}
export const MAP: GameMap = canyon()
export const MAPS: Record<MapId, GameMap> = { canyon: MAP, pit: pit(), front: front(), factory: factory() }
