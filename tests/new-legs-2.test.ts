import { expect, test } from 'vitest'
import { BODIES, LEGS, STARTING_PARTS, TRAITS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { applyResult, defaultSave } from '../src/progress.ts'
import { UnitView } from '../src/render/unitView.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { isTurret } from '../src/sim/bodies.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, step, TICK, unitsUsed, type Command, type Order, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, dist, put } from './helpers.ts'

const NEW = ['spider', 'snail', 'lizard']
const DUMMY: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, first: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : first, []]); out.push(...w.events) } return out }
const mine = (w: World, leg: string, at: Vec, body = 'porter', weapon = 'twin'): Unit => put(w, 0, { leg, body, weapon }, at)
const foe = (w: World, at: Vec, b: Build = DUMMY): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const order = (u: Unit, o: Order): Command[] => [{ t: 'order', units: [u.id], order: o }]
const go = (u: Unit, x: number, y = 13): Command[] => order(u, { t: 'move', to: { x, y } })
/** 한 틱 움직여 본 빠르기를 기본 속도로 나눈 값 */
const pace = (w: World, u: Unit): number => { const p = { ...u.pos }; run(w, 1); return dist(p, u.pos) / ((u.stats.speed / 25) * TICK) }
const webs = (w: World) => w.trails.filter(t => t.kind === 'web'), slimes = (w: World) => w.trails.filter(t => t.kind === 'slime')

test('거미는 움직인 3칸마다 거미줄을 치고, 한 기에 셋까지 10초 남는다', () => {
  const w = field(), a = mine(w, 'spider', { x: 12, y: 13 })
  run(w, 40); expect(webs(w)).toHaveLength(0) // 서 있으면 치지 않는다
  const ev = run(w, 24, go(a, 38)); expect(webs(w)).toHaveLength(1); expect(ev.filter(e => e.t === 'leg' && e.act === 'web')).toHaveLength(1)
  run(w, 100); expect(webs(w)).toHaveLength(3); expect(webs(w)[0].pos.x).toBeGreaterThan(16)
  run(w, 1, order(a, { t: 'hold' })); run(w, 201); expect(webs(w)).toHaveLength(0)
})
test('거미줄은 적 지상 유닛만 느리게 하고, 겹쳐도 한 번만 느려진다', () => {
  const slow = (leg: string, side: 0 | 1, n = 1, boss = false) => {
    const w = field(); for (let i = 0; i < n; i++) w.trails.push({ kind: 'web', from: 0, by: 1, pos: { x: 17, y: 13 }, until: 99 })
    const u = put(w, side, { leg, body: 'herald', weapon: 'twin' }, { x: 17, y: 13 }); u.boss = boss; u.order = { t: 'move', to: { x: 30, y: 13 } }; u.path = [{ x: 30, y: 13 }]
    return pace(w, u)
  }
  expect(slow('biped', 1)).toBeCloseTo(1 - TRAITS.web); expect(slow('biped', 1, 3)).toBeCloseTo(1 - TRAITS.web)
  expect(slow('biped', 0)).toBeCloseTo(1); expect(slow('dragonfly', 1)).toBeCloseTo(1); expect(slow('centipede', 1)).toBeCloseTo(1); expect(slow('biped', 1, 1, true)).toBeCloseTo(1)
})
test('거미줄과 냉각이 겹치면 더 센 쪽만 듣고, 밟지 않으면 느려지지 않는다', () => {
  const w = field(), u = put(w, 1, DUMMY, { x: 17, y: 13 }); u.path = [{ x: 30, y: 13 }]; u.order = { t: 'move', to: { x: 30, y: 13 } }; u.chilledUntil = 9
  w.trails.push({ kind: 'web', from: 0, by: 1, pos: { x: 17, y: 13 }, until: 99 }); expect(pace(w, u)).toBeCloseTo(1 - TRAITS.chill)
  u.chilledUntil = 0; u.pos = { x: 20, y: 13 }; expect(pace(w, u)).toBeCloseTo(1)
})
test('달팽이가 지나간 길에서 아군 지상 유닛이 빨라지고, 적과 공중과 달팽이는 그대로다', () => {
  const w = field(), a = mine(w, 'snail', { x: 12, y: 13 }); run(w, 80, go(a, 38)); expect(slimes(w).length).toBeGreaterThan(3)
  const on = (leg: string, side: 0 | 1) => { const u = put(w, side, { leg, body: 'herald', weapon: 'twin' }, { x: 13, y: 13 }); u.path = [{ x: 16, y: 13 }]; u.order = { t: 'move', to: { x: 16, y: 13 } }; const v = pace(w, u); w.units = w.units.filter(x => x !== u); return v }
  expect(on('biped', 0)).toBeCloseTo(1 + TRAITS.slime); expect(on('track', 1)).toBeCloseTo(1); expect(on('dragonfly', 0)).toBeCloseTo(1); expect(on('snail', 0)).toBeCloseTo(1)
  run(w, 1, order(a, { t: 'hold' })); run(w, 161); expect(slimes(w)).toHaveLength(0)
})
test('소환으로 옮겨진 자리까지 길이나 거미줄이 이어지지 않는다', () => {
  for (const leg of ['spider', 'snail']) { const w = field(), a = mine(w, leg, { x: 24, y: 13 }); w.players[0].watt = 1000; run(w, 2); run(w, 3, [{ t: 'skill', skill: 'recall', at: a.pos }]); expect(a.pos.x).toBeLessThan(13); expect(w.trails).toHaveLength(0) }
})

/** 도마뱀과 그것을 쏘는 적 */
const duel = (gap = 4, weapon = 'twin') => { const w = field(), a = mine(w, 'lizard', { x: 20, y: 13 }), b = put(w, 1, { ...DUMMY, weapon, body: weapon === 'drill' ? 'sentry' : 'porter' }, { x: 20 + gap, y: 13 }); a.cooldown = 1e6; b.hp = 1e5; run(w, 3); return { w, a, b } }
const tailOf = (w: World) => w.units.find(u => u.tail)
test('도마뱀은 위급하면 한 번 꼬리를 두고 3칸 물러나고, 노리던 적은 꼬리를 쏜다', () => {
  const { w, a, b } = duel(); expect(tailOf(w)).toBeUndefined()
  a.hp = a.stats.hp * 0.3; const ev = run(w, 1), t = tailOf(w)!
  expect(ev.some(e => e.t === 'leg' && e.act === 'shed')).toBe(true); expect(t.hp).toBe(TRAITS.shedHp); expect(t.pos).toEqual(a.pos)
  run(w, 10); expect(Math.abs(dist(a.pos, t.pos) - TRAITS.shedFar)).toBeLessThan(0.3); expect(a.pos.x).toBeLessThan(t.pos.x)
  const hp = a.hp; b.cooldown = 0; run(w, 2); expect(t.hp).toBeLessThan(TRAITS.shedHp); expect(a.hp).toBe(hp)
})
test('꼬리가 사라지면 적은 다시 도마뱀을 노리고, 꼬리는 두 번 생기지 않는다', () => {
  const { w, a, b } = duel(); a.hp = a.stats.hp * 0.3; run(w, 1); const id = tailOf(w)!.id
  b.cooldown = 1e6; run(w, 82); expect(w.units.some(u => u.id === id)).toBe(false)
  a.hp = a.stats.hp; run(w, 1); a.hp = a.stats.hp * 0.2; run(w, 2); expect(tailOf(w)).toBeUndefined()
  b.cooldown = 0; b.order = { t: 'attack', target: a.id }; const hp = a.hp; run(w, 40); expect(a.hp).toBeLessThan(hp)
})
test('꼬리는 명령, 유닛 수, 소환, 회복에서 빠지고 쏘지 않는다', () => {
  const { w, a } = duel(); a.hp = a.stats.hp * 0.3; run(w, 1); const t = tailOf(w)!
  expect(isTurret(t)).toBe(true); expect(unitsUsed(w, 0)).toBe(1); expect(run(w, 40).some(e => e.t === 'shot' && e.by === t.id)).toBe(false)
  const at = { ...t.pos }; w.players[0].watt = 1000; run(w, 3, [{ t: 'order', units: [t.id], order: { t: 'move', to: { x: 5, y: 13 } } }, { t: 'skill', skill: 'recall', at }]); expect(dist(t.pos, at)).toBeLessThan(0.01)
})
test('붙잡힌 도마뱀은 풀려나지만 봉쇄되면 물러나지 못하고, 큰 도마뱀은 꼬리를 끊지 않는다', () => {
  const p = duel(1.8, 'drill'); run(p.w, 20); p.b.cooldown = 1e6; p.a.heldUntil = p.w.time + 1; p.a.hp = p.a.stats.hp * 0.2; const x = p.a.pos.x; run(p.w, 10); expect(x - p.a.pos.x).toBeGreaterThan(2)
  const q = duel(); q.b.cooldown = 1e6; q.a.rootedUntil = 99; q.a.hp = q.a.stats.hp * 0.2; run(q.w, 10); expect(tailOf(q.w)).toBeDefined(); expect(dist(q.a.pos, { x: 20, y: 13 })).toBeLessThan(0.4)
  const r = duel(); r.b.cooldown = 1e6; r.a.boss = true; r.a.hp = r.a.stats.hp * 0.2; run(r.w, 5); expect(tailOf(r.w)).toBeUndefined()
})
test('도마뱀은 바위 속으로 물러나지 않는다', () => {
  for (const [x, y, fx, fy] of [[21, 11.4, 21, 15], [19.9, 14.7, 16, 14.7], [16, 11.4, 16, 15]]) {
    const w = field(), a = mine(w, 'lizard', { x, y }), b = put(w, 1, DUMMY, { x: fx, y: fy }); b.hp = 1e5; run(w, 2); b.cooldown = 1e6; a.hp = a.stats.hp * 0.2
    run(w, 12); expect(isBlocked(w.map, a.pos.x, a.pos.y)).toBe(false); expect(dist(a.pos, { x, y })).toBeGreaterThan(1.5)
  }
})
test('망루를 얹은 도마뱀의 꼬리는 포탑이 되지 않는다', () => {
  const w = field(), a = mine(w, 'lizard', { x: 20, y: 13 }, 'watchtower', 'mortar'); foe(w, { x: 25, y: 13 }); a.hp = a.stats.hp * 0.3; run(w, 1); const t = tailOf(w)!; t.hp = 0; run(w, 1)
  expect(w.units.some(u => u.id === t.id)).toBe(false)
})
test('새 다리는 앞 묶음 뒤에 이어 열리고, 달 수 있는 조합이 넉넉하다', () => {
  expect(UNLOCK_ORDER.filter(id => NEW.includes(id))).toEqual(NEW); expect(UNLOCK_ORDER.indexOf('spider')).toBeGreaterThan(UNLOCK_ORDER.indexOf('centipede'))
  const s = applyResult({ ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.filter(id => !NEW.includes(id))] }, { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, { winner: 0 } as World)
  expect(s.unlocked[0]).toBe('spider')
  for (const leg of NEW) expect(Object.keys(BODIES).flatMap(body => Object.keys(WEAPONS).filter(weapon => assemble({ leg, body, weapon }).ok)).length, LEGS[leg].name).toBeGreaterThan(20)
})
test('화면: 도마뱀은 끊긴 뒤 꼬리가 없고, 남은 꼬리만 따로 보인다', () => {
  const { w, a } = duel(), b = { leg: 'lizard', body: 'porter', weapon: 'twin' }, v = new UnitView(b, 0, a.pos), get = (x: UnitView, n: string) => x.mech.getObjectByName(n)
  const draw = (x: UnitView, u: Unit) => { for (let i = 0; i < 5; i++) { x.sync(u, w.time); x.update(TICK, 1, i * TICK) } }
  draw(v, a); expect(get(v, 'tail')!.visible).toBe(true)
  a.hp = a.stats.hp * 0.3; run(w, 1); draw(v, a); expect(get(v, 'tail')!.visible).toBe(false)
  const t = tailOf(w)!, tv = new UnitView(b, 0, t.pos, { tail: true }); draw(tv, t)
  expect(get(tv, 'upper')).toBeUndefined(); expect(get(tv, 'tail')!.visible).toBe(true); expect(get(tv, 'legA')!.visible).toBe(false); expect(get(tv, 'lower')!.visible).toBe(true)
})
test('숨은 도깨비가 거미줄을 치면 드러나고, 벌통의 꼬리는 드론을 띄우지 않는다', () => {
  const w = field(), g = mine(w, 'spider', { x: 12, y: 13 }, 'goblin', Object.keys(WEAPONS).find(x => assemble({ leg: 'spider', body: 'goblin', weapon: x }).ok)!)
  run(w, 5); expect(g.veil).toBe(true); run(w, 45, go(g, 30)); expect(webs(w).length).toBeGreaterThan(0); expect(g.veil).toBe(false)
  const v = field(), h = put(v, 0, Object.keys(WEAPONS).map(weapon => ({ leg: 'lizard', body: 'hive', weapon })).find(b => assemble(b).ok) ?? { leg: 'lizard', body: 'hive', weapon: '' }, { x: 20, y: 13 })
  h.hp = h.stats.hp * 0.3; run(v, 1); expect(tailOf(v)!.nest).toHaveLength(0)
})
