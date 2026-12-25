import type { Build } from '../src/sim/assembly.ts'
import { createWorld, spawnUnit, step, type Command, type Side, type Unit, type Vec, type World } from '../src/sim/world.ts'

export const SCOUT: Build = { leg: 'hopper', body: 'herald', weapon: 'twin' }
export const deck = (...b: (Build | null)[]): (Build | null)[] => Array.from({ length: 6 }, (_, i) => b[i] ?? null)
export const world = (a = deck(SCOUT), b = deck(SCOUT), seed = 1): World => createWorld([a, b], seed)
export const run = (w: World, ticks: number, a: Command[] = [], b: Command[] = []): World => {
  for (let i = 0; i < ticks; i++) step(w, i === 0 ? [a, b] : [[], []])
  return w
}
/** 와트를 쓰지 않고 원하는 위치에 유닛을 놓는다. */
export const put = (w: World, side: Side, build: Build, pos: Vec, slot = 0): Unit => {
  const u = spawnUnit(w, side, slot, build, pos)
  if (!u) throw new Error('invalid build')
  return u
}
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
