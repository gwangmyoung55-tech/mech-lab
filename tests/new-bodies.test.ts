import { expect, test } from 'vitest'
import { BODIES, LEGS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS } from '../src/data/parts.ts'
import { applyResult, defaultSave } from '../src/progress.ts'
import { assemble, type Build } from '../src/sim/assembly.ts'
import { createWorld, step, type SimEvent, type Unit, type World } from '../src/sim/world.ts'
import { UnitView } from '../src/render/unitView.ts'
import { bodyNote, matching } from '../src/ui/compare.ts'
import { deck, put } from './helpers.ts'

const FOE: Build = { leg: 'biped', body: 'porter', weapon: 'twin' }
const BRAWLER: Build = { leg: 'biped', body: 'brawler', weapon: 'rapid' }, TURTLE: Build = { leg: 'biped', body: 'turtle', weapon: 'rapid' }, CANDLE: Build = { leg: 'biped', body: 'candle', weapon: 'twin' }
const field = (): World => createWorld([deck(), deck()], 1)
const run = (w: World, n: number): SimEvent[] => { const out: SimEvent[] = []; for (let i = 0; i < n; i++) { step(w, [[], []]); out.push(...w.events) } return out }
const stats = (b: Build) => { const r = assemble(b); if (!r.ok) throw new Error(r.errors.join()); return r.stats }
const quiet = (w: World, side: 0 | 1, b: Build, x: number): Unit => { const u = put(w, side, b, { x, y: 12.5 }); u.cooldown = 1e6; return u }
const acts = (ev: SimEvent[], act: string) => ev.filter(e => e.t === 'body' && e.act === act).length

test('싸움꾼은 체력이 절반 아래일 때만 50% 세게 때린다', () => {
  const shot = (part: number) => {
    const w = field(), u = put(w, 0, BRAWLER, { x: 17, y: 12.5 }), t = quiet(w, 1, FOE, 20); u.hp = u.stats.hp * part
    t.stats = { ...t.stats, armor: 0 }; const hp = t.hp; run(w, 1); return hp - t.hp
  }
  expect(shot(1)).toBeCloseTo(14); expect(shot(0.5)).toBeCloseTo(14); expect(shot(0.49)).toBeCloseTo(21)
})
test('싸움꾼은 절반 아래로 내려갈 때 한 번 알리고, 회복하면 꺼진다', () => {
  const w = field(), u = quiet(w, 0, BRAWLER, 17)
  u.hp = u.stats.hp * 0.4
  expect(acts(run(w, 20), 'rage')).toBe(1); expect(u.raging).toBe(true)
  u.hp = u.stats.hp; expect(acts(run(w, 5), 'rage')).toBe(0); expect(u.raging).toBe(false)
})
test('이미 쏜 탄은 싸움꾼의 상태가 바뀌어도 그대로다', () => {
  // 팔형에는 날아가는 탄이 없어 쏜 순간의 능력치가 복사되는지 본다
  const w = field(), u = put(w, 0, BRAWLER, { x: 17, y: 12.5 }); quiet(w, 1, FOE, 20); u.hp = u.stats.hp * 0.3
  run(w, 1); expect(u.stats.attack).toBe(14)
})
test('자라는 35% 아래로 내려가면 4초 동안 피해를 80% 덜 받고 쏘지 못한다', () => {
  const w = field(), u = put(w, 0, TURTLE, { x: 17, y: 12.5 }), t = quiet(w, 1, FOE, 21); u.cooldown = 1e6
  u.hp = u.stats.hp * 0.3; expect(acts(run(w, 1), 'shut')).toBe(1)
  u.cooldown = 0; t.cooldown = 0; const hp = u.hp, one = 26 - Math.max(0, u.stats.armor - 5)
  const ev = run(w, 1); expect(hp - u.hp).toBeCloseTo(one * 0.2); expect(ev.some(e => e.t === 'shot' && e.by === u.id)).toBe(false)
  t.cooldown = 1e6
  const later = run(w, 85); expect(acts(later, 'open')).toBe(1); expect(later.some(e => e.t === 'shot' && e.by === u.id)).toBe(true)
})
test('자라는 닫힌 채로 움직일 수 있고, 한 기에 한 번만 닫는다', () => {
  const w = field(), u = quiet(w, 0, TURTLE, 17); u.hp = u.stats.hp * 0.3; run(w, 1)
  step(w, [[{ t: 'order', units: [u.id], order: { t: 'move', to: { x: 12, y: 12.5 } } }], []]); run(w, 20)
  expect(u.pos.x).toBeLessThan(16)
  run(w, 80); u.hp = u.stats.hp; run(w, 5); u.hp = u.stats.hp * 0.2; expect(acts(run(w, 5), 'shut')).toBe(0)
})
test('자라를 닫게 만든 한 방은 줄지 않아 큰 한 방에는 부서진다', () => {
  const w = field(), u = quiet(w, 0, TURTLE, 17), t = put(w, 1, { leg: 'biped', body: 'watchtower', weapon: 'sniper' }, { x: 22, y: 12.5 })
  u.hp = 60; u.shutUntil = 0; u.hp = u.stats.hp * 0.36; u.stats = { ...u.stats, hp: 200 }; u.hp = 72; t.cooldown = 0
  const ev = run(w, 1); expect(ev.some(e => e.t === 'death' && e.id === u.id)).toBe(true); expect(acts(ev, 'shut')).toBe(0)
})
test('촛불은 사거리와 공격이 높고, 체력이 10%까지만 닳는다', () => {
  const s = stats(CANDLE), p = stats({ ...CANDLE, body: 'herald' })
  expect(s.range).toBe(p.range + 2); expect(s.attack).toBeCloseTo(p.attack * 1.15); expect(s.minRange).toBe(p.minRange)
  const w = field(), u = quiet(w, 0, CANDLE, 17); run(w, 20); expect(u.hp).toBeCloseTo(s.hp * 0.995)
  u.hp = s.hp * 0.101; run(w, 40); expect(u.hp).toBeCloseTo(s.hp * 0.1)
  u.hp = 5; run(w, 20); expect(u.hp).toBe(5)
})
test('새 몸통은 해금 순서 뒤에 이어지고, 다 모은 옛 저장도 이기면 열린다', () => {
  expect(UNLOCK_ORDER.slice(16)).toEqual(['brawler', 'turtle', 'candle'])
  const s = applyResult({ ...defaultSave(), owned: [...STARTING_PARTS, ...UNLOCK_ORDER.slice(0, 16)] }, { mode: 'siege', level: 'normal', enemy: 'air', rule: 'rich' }, { winner: 0 } as World)
  expect(s.unlocked[0]).toBe('brawler')
})
test('모든 몸통은 달 수 있는 다리와 무기가 있다', () => {
  for (const body in BODIES) expect(Object.keys(LEGS).flatMap(leg => Object.keys(WEAPONS).filter(weapon => assemble({ leg, body, weapon }).ok)).length).toBeGreaterThan(4)
})
test('화면: 화난 눈, 닫힌 등딱지, 체력만큼 큰 불꽃이 보인다', () => {
  const look = (b: Build, name: string, change: (u: Unit) => void) => {
    const w = field(), u = quiet(w, 0, b, 17), v = new UnitView(b, 0, u.pos); change(u)
    for (let i = 0; i < 20; i++) { v.sync(u, w.time); v.update(0.05, 1, 1 + i * 0.05) }
    return v.mech.getObjectByName(name)!
  }
  expect(look(BRAWLER, 'rage', () => {}).visible).toBe(false); expect(look(BRAWLER, 'rage', u => { u.raging = true }).visible).toBe(true)
  expect(look(TURTLE, 'shell', () => {}).visible).toBe(false); expect(look(TURTLE, 'shell', u => { u.shutUntil = 4 }).visible).toBe(true)
  const big = look(CANDLE, 'flame', () => {}).scale.x, small = look(CANDLE, 'flame', u => { u.hp *= 0.1 }).scale.x
  expect(small).toBeLessThan(big * 0.6); expect(small).toBeGreaterThan(0.2)
})
test('조립실: 형태가 맞는 부품이 위로 오고, 몸통의 행동을 숫자로 풀어 준다', () => {
  const ids = matching(Object.entries(BODIES), 'arm').map(([id]) => id)
  expect(ids.slice(0, 4)).toEqual(['sentry', 'shield', 'brawler', 'turtle']); expect(ids).toHaveLength(Object.keys(BODIES).length)
  expect(matching(Object.entries(BODIES), undefined).map(([id]) => id)).toEqual(Object.keys(BODIES))
  expect(bodyNote('brawler', stats(BRAWLER))).toContain('14에서 21로'); expect(bodyNote('porter', stats(FOE))).toBe('')
  expect(bodyNote('turtle', stats(TURTLE))).toContain('80%'); expect(bodyNote('candle', stats(CANDLE))).toContain('닳고')
})
