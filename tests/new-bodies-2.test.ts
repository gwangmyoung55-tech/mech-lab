import { expect, test } from 'vitest'
import { TRAITS, UNLOCK_ORDER } from '../src/data/parts.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { lossHints } from '../src/sim/combat.ts'
import { createWorld, step, type SimEvent, type Unit, type World } from '../src/sim/world.ts'
import { UnitView } from '../src/render/unitView.ts'
import { bodyNote, compare } from '../src/ui/compare.ts'
import { deck, put } from './helpers.ts'

const FOE: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const URCHIN: Build = { leg: 'biped', body: 'urchin', weapon: 'rapid' }, JAR: Build = { leg: 'biped', body: 'jar', weapon: 'mortar' }, DRUM: Build = { leg: 'biped', body: 'drummer', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [[], []]); out.push(...w.events) } return out }
const stats = (b: Build) => { const r = assemble(b); if (!r.ok) throw new Error(r.errors.join()); return r.stats }
const quiet = (w: World, side: 0 | 1, b: Build, x: number, y = 12.5): Unit => { const u = put(w, side, b, { x, y }); u.cooldown = 1e6; return u }
const acts = (ev: SimEvent[], act: string) => ev.filter(e => e.t === 'body' && e.act === act).length
/** 적 하나가 고슴도치를 한 번 쏘고 세 틱 뒤 */
const duel = (foe: Build, x: number, ticks = 3) => {
  const w = field(), u = quiet(w, 0, URCHIN, 17), t = put(w, 1, foe, { x, y: 12.5 }); u.hp = u.stats.hp = 1e5; t.hp = t.stats.hp = 1e5; t.cooldown = 0
  const ev = run(w, 1), at = t.hp; t.cooldown = 1e6; ev.push(...run(w, ticks))
  return { w, u, t, ev, got: 1e5 - u.hp, back: 1e5 - t.hp, at: 1e5 - at }
}

test('고슴도치는 4칸 안에서 쏜 적에게 받은 피해의 30%를 다음 틱에 돌려준다', () => {
  const near = duel(FOE, 20.5)
  expect(near.got).toBeGreaterThan(0); expect(near.at).toBe(0); expect(near.back).toBeCloseTo(near.got * 0.3); expect(acts(near.ev, 'thorn')).toBe(1)
  const far = duel(FOE, 21.5); expect(far.got).toBeGreaterThan(0); expect(far.back).toBe(0)
})
test('고슴도치끼리는 되갚은 피해를 다시 되갚지 않는다', () => {
  const r = duel(URCHIN, 19, 10); expect(r.back).toBeCloseTo(r.got * 0.3)
})
test('붙은 불과 떨어지는 포탄, 추락, 기지 포는 되갚지 않는다', () => {
  const w = field(), u = quiet(w, 0, URCHIN, 17), t = quiet(w, 1, FOE, 18); u.scorch = { until: 2, from: 1, slot: 0 }
  w.fires.push({ until: 3, from: 1, slot: 0, pos: { x: 17, y: 12.5 } })
  run(w, 20); expect(u.hp).toBeLessThan(u.stats.hp); expect(t.hp).toBe(t.stats.hp)
  for (const weapon of ['mortar', 'siege']) {
    const v = field(), a = quiet(v, 0, URCHIN, 17), b = quiet(v, 1, FOE, 18)
    v.shells.push({ id: 900, from: 1, slot: 0, weapon, stats: { ...stats(FOE), splash: 1 }, origin: { ...b.pos }, mark: false, by: b.id, at: 0.05, target: a.id, pos: { ...a.pos }, fixed: weapon === 'siege' } as World['shells'][number])
    run(v, 5); expect(a.hp, weapon).toBeLessThan(a.stats.hp); expect(b.hp).toBe(b.stats.hp)
  }
  const v = field(), a = quiet(v, 0, URCHIN, 17), b = quiet(v, 1, FOE, 18)
  v.wrecks.push({ id: b.id, at: 0.05, from: 1, slot: 0, pos: { ...a.pos } }); run(v, 5); expect(a.hp).toBeLessThan(a.stats.hp); expect(b.hp).toBe(b.stats.hp)
  a.pos = { x: v.map.bases[1].x - 3, y: v.map.bases[1].y }; const was = a.hp; run(v, 60); expect(a.hp).toBeLessThan(was); expect(acts(v.events, 'thorn')).toBe(0); expect(v.players[1].baseHp).toBe(field().players[1].baseHp)
})
test('되갚은 피해도 고슴도치의 기록에 남고, 많이 맞으면 도움말이 나온다', () => {
  const { w, back } = duel(FOE, 19)
  expect(w.players[0].tally.dealtBySlot[0]).toBeCloseTo(back)
  w.players[1].tally.takenFromWeapon = { urchin: 10 }; expect(lossHints(w, 1).join()).toContain('고슴도치')
})
test('항아리는 보호막 200이 먼저 닳고, 깨지는 한 방의 나머지는 체력으로 간다', () => {
  const s = stats(JAR); expect(s.shield).toBe(200); expect(stats(FOE).shield).toBe(0)
  const w = field(), u = quiet(w, 0, JAR, 17), t = put(w, 1, FOE, { x: 21, y: 12.5 }); expect(u.jar).toBe(200)
  t.cooldown = 0; run(w, 1); const one = 200 - u.jar; expect(one).toBeGreaterThan(0); expect(u.hp).toBe(s.hp); expect(w.players[1].tally.dealtBySlot[0]).toBeCloseTo(one)
  u.jar = 5; t.cooldown = 0; expect(acts(run(w, 1), 'crack')).toBe(1); expect(u.jar).toBe(0); expect(s.hp - u.hp).toBeCloseTo(one - 5)
})
test('항아리 보호막은 5초 동안 맞지 않으면 초당 25씩 차고, 회복 부품은 채우지 않는다', () => {
  const w = field(), u = quiet(w, 0, JAR, 17), t = put(w, 1, FOE, { x: 21, y: 12.5 }); t.cooldown = 0; run(w, 1); t.cooldown = 1e6
  u.jar = 0; run(w, 98); expect(u.jar).toBe(0); run(w, 22); expect(u.jar).toBeGreaterThan(20); expect(u.jar).toBeLessThan(30)
  run(w, 300); expect(u.jar).toBe(200)
  const v = field(), a = quiet(v, 0, JAR, 17); quiet(v, 0, { leg: 'crab', body: 'granary', weapon: 'mortar' }, 18); a.jar = 50; a.hurtAt = 0; run(v, 40); expect(a.jar).toBe(50)
})
test('방벽탑의 보호막은 항아리 보호막보다 먼저 닳는다', () => {
  const w = field(), u = quiet(w, 0, JAR, 17), t = put(w, 1, FOE, { x: 21, y: 12.5 }); u.ward = 60; u.wardUntil = 9; t.cooldown = 0
  run(w, 1); expect(u.jar).toBe(200); expect(u.ward).toBeLessThan(60); expect(u.hurtAt).toBeGreaterThan(0)
})
test('북잡이 4칸 안의 아군만 12% 빨리 쏘고, 여럿이어도 한 번만 센다', () => {
  const pace = (...drums: number[]) => {
    const w = field(), u = quiet(w, 0, FOE, 17); for (const x of drums) quiet(w, 0, DRUM, x)
    u.cooldown = 100; run(w, 20); return 100 - u.cooldown
  }
  expect(pace()).toBeCloseTo(1); expect(pace(20)).toBeCloseTo(1.12); expect(pace(20, 18)).toBeCloseTo(1.12); expect(pace(21.5)).toBeCloseTo(1)
  const w = field(), d = put(w, 0, DRUM, { x: 17, y: 12.5 }), foe = quiet(w, 1, FOE, 40); d.cooldown = 100; foe.cooldown = 100
  run(w, 20); expect(100 - d.cooldown).toBeCloseTo(1); expect(d.drummed).toBe(false)
})
test('북잡이가 떠나거나 부서지면 효과가 바로 꺼지고, 싸울 때만 북을 친다', () => {
  const w = field(), u = quiet(w, 0, FOE, 17), d = quiet(w, 0, DRUM, 18)
  expect(acts(run(w, 40), 'drum')).toBe(0); expect(u.drummed).toBe(true)
  u.firedAt = w.time; expect(acts(run(w, 20), 'drum')).toBe(1)
  d.pos = { x: 25, y: 12.5 }; run(w, 1); expect(u.drummed).toBe(false)
  d.pos = { x: 18, y: 12.5 }; run(w, 1); expect(u.drummed).toBe(true); d.hp = 0; run(w, 2); expect(u.drummed).toBe(false)
})
test('조립실: 보호막을 체력에 더해 견주고, 행동을 말로 풀어 준다', () => {
  expect(compare({}, JAR).find(r => r.key === 'hp')!.to).toBe(stats(JAR).hp + 200)
  expect(bodyNote('urchin', stats(URCHIN))).toContain('30%'); expect(bodyNote('jar', stats(JAR))).toContain('5초'); expect(bodyNote('drummer', stats(DRUM))).toContain('12%')
})
test('해금은 앞 묶음 뒤에 이어진다', () => {
  expect(UNLOCK_ORDER.slice(28, 34)).toEqual(['brawler', 'turtle', 'candle', 'urchin', 'jar', 'drummer'])
  expect(TRAITS.thorn).toBe(0.3)
})
test('화면: 가시가 솟고, 보호막이 보였다 깨지고, 북채가 움직인다', () => {
  const w = field(), u = quiet(w, 0, URCHIN, 17), v = new UnitView(URCHIN, 0, u.pos), size = () => v.mech.getObjectByName('spikes')!.scale.x
  v.sync(u, 0); v.update(0.05, 1, 1); const rest = size(); v.prick(1); v.update(0.05, 1, 1.05); expect(size()).toBeGreaterThan(rest)
  const j = quiet(w, 0, JAR, 18), p = new UnitView(JAR, 0, j.pos), pot = () => p.root.getObjectByName('pot')!
  p.sync(j, 0); p.update(0.05, 1, 1); expect(pot().visible).toBe(true); j.jar = 0; p.sync(j, 0); p.update(0.05, 1, 1.05); expect(pot().visible).toBe(false)
  const d = quiet(w, 0, DRUM, 19), q = new UnitView(DRUM, 0, d.pos), stick = () => q.mech.getObjectByName('sticks')!.rotation.x
  q.sync(d, 0); q.update(0.05, 1, 1); const up = stick(); q.beat(1); q.update(0.05, 1, 1.05); expect(stick()).not.toBeCloseTo(up)
})
