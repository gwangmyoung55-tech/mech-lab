import { expect, test } from 'vitest'
import { openStorage } from '../src/progress.ts'
import { buildMech, releaseMechs } from '../src/render/mech.ts'
import { resolveHits } from '../src/sim/combat.ts'
import { skillProblem, useSkill } from '../src/sim/skills.ts'
import type { Mesh, Object3D } from 'three'
import { put, SCOUT, world } from './helpers.ts'

const hit = (from: 0 | 1, amount: number) => ({ from, base: 1 - from, slot: 0, weapon: 'twin', air: false, target: null, amount, origin: { x: 0, y: 0 }, bounced: false })

test('두 기지가 같은 순간에 부서지면 비긴다', () => {
  for (const [a, b] of [[50, 50], [90, 20], [20, 90]]) {
    const w = world()
    w.players[0].baseHp = w.players[1].baseHp = 10
    resolveHits(w, [hit(0, a), hit(1, b)])
    expect(w.winner).toBe('draw')
  }
  const w = world()
  w.players[1].baseHp = 10
  resolveHits(w, [hit(0, 50), hit(1, 50)])
  expect(w.winner).toBe(0)
})

test('스킬을 못 쓰면 이유를 알려 주고, 이유가 없으면 반드시 쓸 수 있다', () => {
  const w = world(), at = { x: 20, y: 16 }
  w.players[0].watt = 1000
  expect(skillProblem(w, 0, { t: 'skill', skill: 'recall', at })).toMatch(/내 유닛이 없어요/)
  expect(skillProblem(w, 0, { t: 'skill', skill: 'root', at })).toMatch(/적이 없어요/)
  expect(skillProblem(w, 0, { t: 'skill', skill: 'refund', units: [] })).toMatch(/선택/)
  expect(skillProblem(w, 0, { t: 'skill', skill: 'charge' })).toMatch(/가득/)
  put(w, 1, SCOUT, at) // 안개 속의 적
  expect(skillProblem(w, 0, { t: 'skill', skill: 'root', at })).toMatch(/적이 없어요/)
  put(w, 0, SCOUT, { x: 18, y: 16 })
  for (const skill of ['root', 'recall'] as const) {
    expect(skillProblem(w, 0, { t: 'skill', skill, at })).toBeNull()
    expect(useSkill(w, 0, { t: 'skill', skill, at })).toBe(true)
  }
  w.players[0].watt = 0
  expect(skillProblem(w, 0, { t: 'skill', skill: 'root', at })).toMatch(/와트/)
  w.players[0].sp = 200
  expect(skillProblem(w, 0, { t: 'skill', skill: 'charge' })).toMatch(/SP/)
})

test('저장소가 막혔거나 쓸 수 없으면 알 수 있다', () => {
  const m = new Map<string, string>()
  const good = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) }, removeItem: (k: string) => { m.delete(k) } } as unknown as Storage
  expect(openStorage(() => good)).toEqual({ store: good, works: true })
  expect(m.size).toBe(0)
  const full = { ...good, setItem: () => { throw new Error('QuotaExceeded') } } as Storage
  expect(openStorage(() => full)).toEqual({ store: full, works: false })
  const none = openStorage(() => { throw new Error('SecurityError') })
  expect(none.works).toBe(false)
  none.store.setItem('a', '1')
  expect(none.store.getItem('a')).toBe('1')
})

const meshes = (root: Object3D): Mesh[] => { const out: Mesh[] = []; root.traverse(o => { if ((o as Mesh).isMesh) out.push(o as Mesh) }); return out }
test('화면을 떠날 때 공용 3D 자원을 모두 놓아준다', () => {
  let freed = 0
  const seen = new Set<unknown>()
  for (const o of [buildMech(SCOUT, 0), buildMech(SCOUT, 1)]) for (const m of meshes(o)) for (const r of [m.geometry, m.material as { addEventListener: (t: 'dispose', f: () => void) => void }]) {
    if (seen.has(r)) continue
    seen.add(r); (r as { addEventListener: (t: 'dispose', f: () => void) => void }).addEventListener('dispose', () => { freed++ })
  }
  releaseMechs()
  expect(freed).toBe(seen.size)
})
