import { TICK } from '../sim/world.ts'

const MAX_TICKS = 5

export function advance(acc: number, dt: number): { ticks: number; acc: number } {
  const total = acc + dt, ticks = Math.floor(total / TICK + 1e-9)
  return ticks > MAX_TICKS ? { ticks: MAX_TICKS, acc: 0 } : { ticks, acc: Math.max(0, total - ticks * TICK) }
}
