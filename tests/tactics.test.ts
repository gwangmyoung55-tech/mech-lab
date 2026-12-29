import { describe, expect, test } from 'vitest'
import { LEVEL_IDS, LEVELS, type LevelId } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import { BASE_HP, step, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, dist, put, world } from './helpers.ts'

const TWIN = { leg: 'biped', body: 'porter', weapon: 'twin' }, SNIPER = { leg: 'hopper', body: 'watchtower', weapon: 'sniper' }
const STYLE = { cycle: [0], wave: 4 }
const bare = (): World => world(deck(), deck())
const group = (w: World, side: number, n: number, at: Vec, build = TWIN): Unit[] => Array.from({ length: n }, (_, i) => put(w, side, build, { x: at.x, y: at.y + (i - n / 2) * 0.8 }))
/** 1번 지휘관을 이 난이도로 움직인다. */
const lead = (w: World, level: LevelId, style = STYLE) => { const ai = createController(style, 1, LEVELS[level]); return (sec: number, until = () => false) => { for (let i = 0; i < sec * 20 && !until(); i++) step(w, [[], ai(w)]) } }
const heading = (u: Unit): Vec => (u.order.t === 'move' || u.order.t === 'attackMove' ? u.order.to : u.pos)
/** 출발 시각이 지난 판에서 부대를 적 기지 앞까지 보낸다. */
const attack = (level: LevelId, n = 5) => {
  const w = bare(), home = w.map.bases[1], goal = w.map.bases[0]
  w.time = 100
  const us = group(w, 1, n, { x: home.x - 5, y: home.y }), go = lead(w, level)
  go(60, () => us.some(u => dist(u.pos, goal) < 18))
  expect(us.some(u => dist(u.pos, goal) < 18)).toBe(true)
  return { w, us, go, home, goal }
}

describe.each(LEVEL_IDS)('기지 방어 [%s]', level => {
  test('기지가 공격받으면 나가 있던 부대가 돌아와 지킨다', () => {
    const { w, us, go, home } = attack(level)
    group(w, 0, 3, { x: home.x - 7, y: home.y })
    go(2)
    const back = us.filter(u => !w.units.includes(u) || dist(heading(u), home) < 16)
    expect(back.length).toBeGreaterThanOrEqual(3)
  })
  test('기지가 급한 동안에는 새 부대를 내보내지 않는다', () => {
    const w = bare(), home = w.map.bases[1]
    w.time = 100
    group(w, 0, 3, { x: home.x - 7, y: home.y })
    const us = group(w, 1, 6, { x: home.x - 1, y: home.y + 3 })
    lead(w, level)(3)
    for (const u of us.filter(u => w.units.includes(u))) expect(dist(heading(u), home)).toBeLessThan(17)
  })
})
test('지나가는 정찰병 하나 때문에 부대를 모두 물리지 않는다', () => {
  const { w, us, go, home } = attack('normal', 6)
  put(w, 0, { leg: 'hopper', body: 'herald', weapon: 'twin' }, { x: home.x - 8, y: home.y })
  go(1.5)
  expect(us.filter(u => dist(heading(u), home) < 16).length).toBeLessThanOrEqual(2)
})
test('곧 무너질 기지는 마저 부순다', () => {
  const { w, us, go, home, goal } = attack('normal')
  for (const [i, u] of us.entries()) u.pos = { x: goal.x + 6, y: goal.y - 2 + i }
  w.players[0].baseHp = BASE_HP * 0.08
  group(w, 0, 3, { x: home.x - 7, y: home.y })
  go(10, () => w.winner !== null)
  expect(w.winner).toBe(1)
})
test('보통부터는 크게 불리하면 부대째 물러나고, 쉬움은 그대로 싸운다', () => {
  const flee = (level: LevelId) => {
    const w = bare(), home = w.map.bases[1]
    w.time = 100
    const us = group(w, 1, 5, { x: home.x - 5, y: home.y }), go = lead(w, level)
    go(30, () => us.some(u => u.pos.x < 30))
    const at = us.reduce((a, b) => (b.pos.x < a.pos.x ? b : a)).pos
    group(w, 0, 14, { x: at.x - 7, y: at.y })
    go(1)
    return us.some(u => u.order.t === 'move' && dist(heading(u), home) < 12)
  }
  expect(flee('normal')).toBe(true); expect(flee('hard')).toBe(true); expect(flee('easy')).toBe(false)
})
test('어려움은 사거리 안의 약해진 적을 함께 노린다', () => {
  const aim = (level: LevelId) => {
    const w = bare(), home = w.map.bases[1], us = group(w, 1, 4, { x: home.x - 5, y: home.y })
    const foes = group(w, 0, 3, { x: home.x - 9, y: home.y })
    foes[2].hp *= 0.4
    lead(w, level)(0.1)
    return us.filter(u => u.order.t === 'attack' && u.order.target === foes[2].id).length
  }
  expect(aim('hard')).toBeGreaterThanOrEqual(3); expect(aim('normal')).toBe(0)
})
test('어려움의 원거리 유닛은 달라붙는 적에게서 떨어졌다가 다시 싸운다', () => {
  const w = bare(), home = w.map.bases[1], go = lead(w, 'hard'), u = put(w, 1, SNIPER, { x: home.x - 9, y: home.y })
  const foe = put(w, 0, { leg: 'track', body: 'shield', weapon: 'drill' }, { x: home.x - 12, y: home.y })
  u.cooldown = 3; go(0.1)
  expect(u.order.t).toBe('move'); expect(dist(heading(u), foe.pos)).toBeGreaterThan(4)
  w.units = w.units.filter(x => x !== foe); go(1)
  expect(u.order.t).not.toBe('move')
})
test('어려움은 큰 부대를 두 갈래로 나누어 보낼 줄 안다', () => {
  const w = bare(), home = w.map.bases[1]
  w.time = 100
  const us = group(w, 1, 14, { x: home.x - 5, y: home.y })
  lead(w, 'hard', { ...STYLE, habit: { split: 1, raid: 0, nerve: 0.6 } } as typeof STYLE)(1)
  const ys = us.map(u => heading(u).y)
  expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(12)
})
test('어려움은 상대 부대가 멀리 나온 틈에 적은 수로 빈 기지를 노린다', () => {
  const sent = (raid: number) => {
    const w = bare(), home = w.map.bases[1]
    w.time = 100
    const us = group(w, 1, 3, { x: home.x - 5, y: home.y })
    // 기지에서는 멀고(20 이상) 눈에는 보이는 상대 부대
    const eye = put(w, 1, { leg: 'hopper', body: 'herald', weapon: 'twin' }, { x: 24, y: 28 })
    for (const f of group(w, 0, 5, { x: 26, y: 20 })) f.cooldown = 99
    lead(w, 'hard', { cycle: [0], wave: 9, habit: { split: 0, raid, nerve: 0.6 } } as typeof STYLE)(0.1)
    expect(eye.id).toBeGreaterThan(0)
    return us.filter(u => u.order.t !== 'idle').length
  }
  expect(sent(1)).toBe(3); expect(sent(0)).toBe(0)
})
