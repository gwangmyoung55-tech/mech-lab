import { expect, test } from 'vitest'
import { BODIES, LEGS, STARTING_PARTS, TRAITS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { applyResult, defaultSave } from '../src/progress.ts'
import { UnitView } from '../src/render/unitView.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { isTurret } from '../src/sim/bodies.ts'
import { lossHints } from '../src/sim/combat.ts'
import { isBlocked } from '../src/sim/path.ts'
import { createWorld, step, TICK, type Command, type Order, type SimEvent, type Unit, type Vec, type World } from '../src/sim/world.ts'
import { deck, dist, put } from './helpers.ts'

const NEW = ['moth', 'cicada']
const DUMMY: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }, FLAK: Build = { leg: 'biped', body: 'herald', weapon: 'flak' }, DRILL: Build = { leg: 'biped', body: 'sentry', weapon: 'drill' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number, first: Command[] = []): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [i ? [] : first, []]); out.push(...w.events) } return out }
const mine = (w: World, leg: string, at: Vec, body = 'herald', weapon = 'twin'): Unit => put(w, 0, { leg, body, weapon }, at)
const foe = (w: World, at: Vec, b: Build = DUMMY): Unit => { const u = put(w, 1, b, at); u.cooldown = 1e6; u.hp = 1e5; return u }
const order = (u: Unit, o: Order): Command[] => [{ t: 'order', units: [u.id], order: o }]
const go = (u: Unit, x: number, y = 13): Command[] => order(u, { t: 'move', to: { x, y } })
const count = (ev: SimEvent[], act: string) => ev.filter(e => e.t === 'leg' && e.act === act).length
const mute = (u: Unit): Unit => { u.cooldown = 1e6; return u }

test('나방은 적 지상 유닛 위를 지나면 1.2초에 하나씩 폭탄을 떨어뜨린다', () => {
  const w = field(), a = mute(mine(w, 'moth', { x: 14, y: 13 })), b = foe(w, { x: 18, y: 13 }), hp = b.hp
  const ev = run(w, 60, go(a, 26)); expect(count(ev, 'bomb')).toBe(1); expect(count(ev, 'boom')).toBe(1); expect(b.hp).toBeLessThan(hp); expect(hp - b.hp).toBeLessThanOrEqual(TRAITS.bombDamage)
  const v = field(), m = mute(mine(v, 'moth', { x: 12, y: 13 })); for (let x = 15; x < 26; x++) foe(v, { x, y: 13 })
  const at: number[] = []; for (let i = 0; i < 90; i++) { step(v, [i ? [] : go(m, 27), []]); if (count(v.events, 'bomb')) at.push(v.time) }
  expect(at.length).toBeGreaterThan(1); for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeGreaterThanOrEqual(TRAITS.bombEvery - 1e-6)
})
test('나방은 멈춰 있거나, 적이 공중이거나, 아군 위이면 떨어뜨리지 않는다', () => {
  const w = field(), a = mute(mine(w, 'moth', { x: 18, y: 13 })); foe(w, { x: 18, y: 13.2 }); expect(count(run(w, 60, order(a, { t: 'hold' })), 'bomb')).toBe(0)
  const v = field(), m = mute(mine(v, 'moth', { x: 14, y: 13 })); foe(v, { x: 18, y: 13 }, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }); mute(mine(v, 'biped', { x: 20, y: 13 })); expect(count(run(v, 60, go(m, 26)), 'bomb')).toBe(0)
})
test('폭탄은 둘레의 적 지상 유닛만 다치게 하고, 진 뒤 까닭을 알려 준다', () => {
  const w = field(), a = mute(mine(w, 'moth', { x: 14, y: 13 })), near = foe(w, { x: 18, y: 13.7 }), under = foe(w, { x: 18, y: 13 }), far = foe(w, { x: 18, y: 15.5 }), up = foe(w, { x: 18, y: 12.4 }, { leg: 'dragonfly', body: 'herald', weapon: 'twin' }), pal = mute(mine(w, 'biped', { x: 17.6, y: 12.2 })), hp = pal.hp
  run(w, 60, go(a, 26)); expect(under.hp).toBeLessThan(1e5); expect(near.hp).toBeLessThan(1e5); expect(far.hp).toBe(1e5); expect(up.hp).toBe(1e5); expect(pal.hp).toBe(hp)
  const v = field(); v.players[1].tally.takenFromWeapon = { moth: 500 }; expect(lossHints(v, 1).join()).toMatch(/나방/)
})

const perched = (at: Vec = { x: 20, y: 13 }, body = 'herald', weapon = 'twin') => { const w = field(), a = mute(mine(w, 'cicada', at, body, weapon)); run(w, 32); return { w, a } }
test('매미는 1.5초 멈추면 앉아 지상 유닛이 되고 방어가 오른다', () => {
  const w = field(), a = mute(mine(w, 'cicada', { x: 20, y: 13 })), armor = a.stats.armor
  run(w, 28); expect(a.stats.air).toBe(true); const ev = run(w, 4); expect(a.stats.air).toBe(false); expect(a.stats.armor).toBe(armor + TRAITS.perchArmor); expect(count(ev, 'perch')).toBe(1)
  expect(count(run(w, 60), 'perch')).toBe(0); expect(a.stats.armor).toBe(armor + TRAITS.perchArmor)
})
test('앉은 매미는 0.5초 뒤에 떠서 바위를 넘어 곧게 가고, 방어가 돌아온다', () => {
  const { w, a } = perched({ x: 20, y: 13 }), armor = a.stats.armor, at = { ...a.pos }
  run(w, 9, go(a, 20, 4)); expect(a.stats.air).toBe(false); expect(dist(a.pos, at)).toBeLessThan(0.01); expect(a.path).toHaveLength(1)
  run(w, 3); expect(a.stats.air).toBe(true); expect(a.stats.armor).toBe(armor - TRAITS.perchArmor)
  let over = false; for (let i = 0; i < 90; i++) { run(w, 1); over ||= isBlocked(w.map, a.pos.x, a.pos.y) } expect(over).toBe(true); expect(dist(a.pos, { x: 20, y: 4 })).toBeLessThan(0.3)
})
test('매미는 바위 위와 공중전에서는 앉지 않는다', () => {
  const w = field(), a = mute(mine(w, 'cicada', { x: 20, y: 9 })); expect(isBlocked(w.map, 20, 9)).toBe(true); run(w, 80); expect(a.stats.air).toBe(true)
  const v = field(); v.rules = { ...v.rules, airOnly: true }; const b = mute(mine(v, 'cicada', { x: 20, y: 13 })); run(v, 80); expect(b.stats.air).toBe(true)
})
test('앉은 매미는 대공 무기에 맞지 않고 지상 무기에 맞는다', () => {
  const { w, a } = perched(), f = put(w, 1, FLAK, { x: 24, y: 13 }), hp = a.hp; f.hp = 1e5; run(w, 80); expect(a.hp).toBe(hp)
  const q = perched(), d = put(q.w, 1, DRILL, { x: 20.8, y: 13 }); d.hp = 1e5; run(q.w, 40); expect(q.a.hp).toBeLessThan(hp)
})
test('노리던 매미가 앉으면 대공 무기는 헛쏘지 않고, 뜨면 다시 쏜다', () => {
  const { w, a } = perched(), f = put(w, 1, FLAK, { x: 24, y: 13 }); f.hp = 1e5; f.order = { t: 'attack', target: a.id }
  expect(run(w, 60).some(e => e.t === 'shot' && e.by === f.id)).toBe(false)
  a.hp = 1e5; expect(run(w, 60, go(a, 20, 14)).some(e => e.t === 'shot' && e.by === f.id)).toBe(true)
})
test('붙잡히거나 봉쇄된 매미는 뜨지 못하고, 돌진은 떠오른 매미를 들이받지 못한다', () => {
  const { w, a } = perched(); a.rootedUntil = w.time + 1; run(w, 19, go(a, 30)); expect(a.stats.air).toBe(false); run(w, 14); expect(a.stats.air).toBe(true)
  const q = perched(), t = mine(q.w, 'track', { x: 16, y: 13 }); t.side = 1; q.a.stats = { ...q.a.stats, air: true }; t.dash = { target: q.a.id, go: 0, until: 99 }; run(q.w, 1); expect(t.dash).toBeNull()
})
test('앉은 매미 망루는 떨어지지 않고 그 자리에서 제 방어의 포탑이 된다', () => {
  const { w, a } = perched({ x: 20, y: 13 }, 'watchtower', 'sniper'), armor = a.stats.armor; a.hp = 0; run(w, 1)
  expect(isTurret(a)).toBe(true); expect(a.stats.armor).toBe(armor - TRAITS.perchArmor); expect(a.quietUntil).toBe(0); expect(dist(a.pos, { x: 20, y: 13 })).toBeLessThan(0.01)
})
test('소환된 매미는 앉은 채로 돌아와 다시 뜰 수 있다', () => {
  const { w, a } = perched(); w.players[0].watt = 1000; run(w, 2, [{ t: 'skill', skill: 'recall', at: a.pos }]); expect(isBlocked(w.map, a.pos.x, a.pos.y)).toBe(false)
  run(w, 40, go(a, 12)); expect(a.stats.air).toBe(true)
})
test('같은 틱에 서로 앉고 쏘아도 유닛 순서와 상관없다', () => {
  const play = (flip: boolean) => { const w = field(), put2 = [() => put(w, 0, { leg: 'cicada', body: 'herald', weapon: 'twin' }, { x: 18, y: 13 }), () => put(w, 1, { leg: 'cicada', body: 'herald', weapon: 'twin' }, { x: 22, y: 13 })]; const us = (flip ? put2.reverse() : put2).map(f => f()); run(w, 100); return us.map(u => u.hp).sort() }
  expect(play(false)).toEqual(play(true)); const [x, y] = play(false); expect(x).toBeCloseTo(y)
})
test('새 다리는 앞 묶음 뒤에 이어 열리고, 달 수 있는 조합이 넉넉하다', () => {
  expect(UNLOCK_ORDER.slice(-2)).toEqual(NEW)
  const s = applyResult({ ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.filter(id => !NEW.includes(id))] }, { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, { winner: 0 } as World)
  expect(s.unlocked[0]).toBe('moth')
  for (const leg of NEW) { expect(LEGS[leg].air).toBe(true); expect(Object.keys(BODIES).flatMap(body => Object.keys(WEAPONS).filter(weapon => assemble({ leg, body, weapon }).ok)).length, LEGS[leg].name).toBeGreaterThan(20) }
})
test('화면: 매미는 앉으면 땅으로 내려오고, 뜨기 시작하면 올라간다', () => {
  const { w, a } = perched(), v = new UnitView({ leg: 'cicada', body: 'shield', weapon: 'twin' }, 0, a.pos), draw = (n: number) => { for (let i = 0; i < n; i++) { v.sync(a, w.time); v.update(TICK, 1, i * TICK) } return v.mech.position.y }
  expect(draw(40)).toBeLessThan(0.05); expect(v.level(false)).toBeLessThan(0.05); run(w, 2, go(a, 30)); expect(draw(4)).toBeGreaterThan(0.1); run(w, 10); expect(draw(40)).toBeGreaterThan(1.2)
})
