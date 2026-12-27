import { expect, test } from 'vitest'
import { BODIES, LEGS, STARTING_PARTS, TRAITS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { applyResult, defaultSave } from '../src/progress.ts'
import { UnitView } from '../src/render/unitView.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, step, TICK, type Command, type Order, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, dist, put } from './helpers.ts'

const NEW = ['wheel', 'strider', 'centipede']
const DUMMY: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, first: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : first, []]); out.push(...w.events) } return out }
const mine = (w: World, leg: string, at: Vec, body = 'herald', weapon = 'twin'): Unit => put(w, 0, { leg, body, weapon }, at)
const foe = (w: World, at: Vec, b: Build = DUMMY): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const order = (u: Unit, o: Order): Command[] => [{ t: 'order', units: [u.id], order: o }]
const go = (u: Unit, x: number, y = 12.5): Command[] => order(u, { t: 'move', to: { x, y } })
/** 이번 틱의 빠르기를 기본 속도로 나눈 값 */
const pace = (w: World, u: Unit): number => { const p = { ...u.pos }; run(w, 1); return dist(p, u.pos) / ((u.stats.speed / 25) * TICK) }

test('외바퀴는 곧게 2초 달리면 1.8배까지 빨라지고, 꺾거나 멈추면 처음으로 돌아간다', () => {
  const w = field(), a = mine(w, 'wheel', { x: 12, y: 12.5 })
  run(w, 1, go(a, 38)); expect(pace(w, a)).toBeLessThan(1.1)
  run(w, 18); expect(pace(w, a)).toBeCloseTo(1.4, 1)
  run(w, 25); expect(pace(w, a)).toBeCloseTo(1.8)
  run(w, 1, go(a, a.pos.x + 6, a.pos.y + 0.8)); expect(pace(w, a)).toBeCloseTo(1.8) // 조금 트는 것은 괜찮다
  run(w, 1, go(a, 12)); expect(pace(w, a)).toBeLessThan(1.1)
  run(w, 40); run(w, 4, order(a, { t: 'hold' })); run(w, 1, go(a, 12)); expect(pace(w, a)).toBeLessThan(1.1)
})
test('외바퀴는 붙잡히면 속도를 잃고, 다른 다리는 달려도 빨라지지 않는다', () => {
  const w = field(), a = mine(w, 'wheel', { x: 12, y: 12.5 }), b = mine(w, 'biped', { x: 12, y: 14 })
  run(w, 45, [{ t: 'order', units: [a.id, b.id], order: { t: 'move', to: { x: 38, y: 12.5 } } }]); expect(pace(w, b)).toBeCloseTo(1)
  a.heldUntil = w.time + 0.3; run(w, 8); expect(pace(w, a)).toBeLessThan(1.2)
})
test('소금쟁이는 쏘는 동안 거리를 지키며 표적 둘레를 돈다', () => {
  const w = field(), a = mine(w, 'strider', { x: 16, y: 14 }), b = foe(w, { x: 20, y: 14 }), from = { ...a.pos }
  const ev = run(w, 20)
  expect(ev.some(e => e.t === 'shot' && e.by === a.id)).toBe(true)
  expect(dist(a.pos, from)).toBeGreaterThan(1); expect(dist(a.pos, b.pos)).toBeCloseTo(4, 1)
  expect(pace(w, a)).toBeCloseTo(TRAITS.orbit, 1)
})
test('소금쟁이는 정지 명령, 표적 없음, 붙잡힘에는 돌지 않는다', () => {
  const still = (change: (w: World, a: Unit) => Command[], near = true) => { const w = field(), a = mine(w, 'strider', { x: 17, y: 12.5 }); if (near) foe(w, { x: 21, y: 12.5 }); run(w, 20, change(w, a)); return dist(a.pos, { x: 17, y: 12.5 }) }
  expect(still((_, a) => order(a, { t: 'hold' }))).toBe(0)
  expect(still(() => [], false)).toBe(0)
  expect(still((_, a) => { a.rootedUntil = 99; return [] })).toBe(0)
})
test('소금쟁이는 바위에 막히면 반대로 돌고, 바위나 맵 밖으로 나가지 않는다', () => {
  const w = field(), a = mine(w, 'strider', { x: 22, y: 12.4 }), b = foe(w, { x: 26, y: 12.4 }); let turns = 0, dir = 0
  for (let i = 0; i < 400; i++) {
    const p = Math.atan2(a.pos.y - b.pos.y, a.pos.x - b.pos.x); run(w, 1)
    const d = Math.sign(Math.sin(Math.atan2(a.pos.y - b.pos.y, a.pos.x - b.pos.x) - p)); if (d && dir && d !== dir) turns++; if (d) dir = d
    expect(isBlocked(w.map, a.pos.x, a.pos.y)).toBe(false)
  }
  expect(turns).toBeGreaterThan(0); expect(turns).toBeLessThan(40)
})
test('소금쟁이는 공성포가 떨어지기 전에 자리를 벗어난다', () => {
  const hurt = (leg: string) => { const w = field(), a = mine(w, leg, { x: 16, y: 14 }); foe(w, { x: 20, y: 14 }); a.hp = 1e5; a.spin = -1; const s = put(w, 1, { leg: 'crab', body: 'granary', weapon: 'siege' }, { x: 25, y: 13 }); run(w, 2); s.cooldown = 1e6; run(w, 40); return 1e5 - a.hp }
  expect(hurt('strider')).toBeLessThan(hurt('biped') * 0.3)
})
test('지네는 붙잡기, 봉쇄, 얼리기, 기절, 밀치기에 걸리지 않지만 피해는 받는다', () => {
  const hit = (weapon: string, body: string, leg: string) => {
    const w = field(), a = mine(w, leg, { x: 20, y: 12.5 }, 'porter'), min = WEAPONS[weapon].minRange; a.cooldown = 1e6; a.hp = 1e5
    put(w, 1, { leg: 'crab', body, weapon }, { x: 21.5 + min, y: 12.5 }); run(w, 12)
    return { a, w }
  }
  for (const [weapon, body, key] of [['drill', 'sentry', 'heldUntil'], ['hammer', 'sentry', 'stunnedUntil'], ['frost', 'granary', 'chilledUntil']] as const) {
    expect(hit(weapon, body, 'biped').a[key]).toBeGreaterThan(0)
    const { a } = hit(weapon, body, 'centipede'); expect(a[key]).toBe(0); expect(a.hp).toBeLessThan(1e5)
  }
  const ram = (leg: string) => { const w = field(), a = mine(w, leg, { x: 20, y: 12.5 }, 'porter'); a.cooldown = 1e6; a.hp = 1e5; const t = put(w, 1, { leg: 'track', body: 'sentry', weapon: 'rapid' }, { x: 25, y: 12.5 }); t.order = { t: 'attack', target: a.id }; const ev = run(w, 40); expect(ev.some(e => e.t === 'leg' && e.act === 'ram')).toBe(true); return Math.abs(a.pos.x - 20) }
  expect(ram('biped')).toBeGreaterThan(1.3); expect(ram('centipede')).toBeLessThan(0.5)
  const w = field(), a = mine(w, 'centipede', { x: 20, y: 12.5 }, 'porter'), b = mine(w, 'biped', { x: 20, y: 13.5 }, 'porter'); foe(w, { x: 22, y: 12.5 }); w.players[1].watt = 1000
  step(w, [[], [{ t: 'skill', skill: 'root', at: a.pos }]]); expect(b.rootedUntil).toBeGreaterThan(4); expect(a.rootedUntil).toBe(0)
})
test('새 다리는 해금 순서 뒤에 이어지고, 다 모은 옛 저장도 이기면 열린다', () => {
  expect(UNLOCK_ORDER.filter(id => NEW.includes(id))).toEqual(NEW); expect(UNLOCK_ORDER.indexOf('wheel')).toBeGreaterThan(UNLOCK_ORDER.indexOf('candle'))
  const s = applyResult({ ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.filter(id => !NEW.includes(id))] }, { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, { winner: 0 } as World)
  expect(s.unlocked[0]).toBe('wheel')
})
test('새 다리마다 달 수 있는 몸통과 무기가 넉넉하다', () => {
  for (const leg of NEW) { expect(LEGS[leg].air).toBeFalsy(); expect(Object.keys(BODIES).flatMap(body => Object.keys(WEAPONS).filter(weapon => assemble({ leg, body, weapon }).ok)).length).toBeGreaterThan(20) }
})
test('화면: 외바퀴는 굴러가고, 소금쟁이는 도는 동안 표적을 바라보고, 지네는 발을 엇갈린다', () => {
  const show = (leg: string, sync: (u: Unit, i: number) => void) => { const w = field(), u = mine(w, leg, { x: 17, y: 12.5 }), v = new UnitView({ leg, body: 'herald', weapon: 'twin' }, 0, u.pos); for (let i = 0; i < 40; i++) { sync(u, i); v.sync(u, i * TICK); v.update(TICK, 1, i * TICK) } return v }
  const walk = (u: Unit) => { u.pos = { x: u.pos.x + 0.13, y: u.pos.y } }, get = (v: UnitView, n: string) => v.mech.getObjectByName(n)!
  expect(get(show('wheel', walk), 'legA').rotation.x).toBeGreaterThan(5)
  const c = show('centipede', walk); expect(get(c, 'legA').position.z).not.toBeCloseTo(get(c, 'legB').position.z, 3)
  const side = (u: Unit, i: number) => { u.pos = { x: 17, y: 12.5 + i * 0.1 }; u.orbit = { x: 21, y: 12.5, seen: i * TICK } }
  expect(Math.abs(show('strider', side).heading - Math.PI / 2)).toBeLessThan(0.2)
})
