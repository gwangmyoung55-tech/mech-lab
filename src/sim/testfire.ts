import type { Build } from './assembly.ts'
import { canHit } from './combat.ts'
import { createWorld, spawnUnit, step, TICK, type Unit, type World } from './world.ts'

export const FIRE_SECONDS = 5
export type RangeKind = 'ground' | 'air'
export const RANGE_TARGET: Record<RangeKind, Build> = {
  ground: { leg: 'biped', body: 'sentry', weapon: 'rapid' },
  air: { leg: 'dragonfly', body: 'herald', weapon: 'twin' },
}
export const TARGET_HP = 1e6

/** 쏘지도 쓰러지지도 않는 표적 하나를 세운 사격장. 공격할 수 없으면 null. */
export function createRange(build: Build, kind: RangeKind): { w: World; shooter: Unit; target: Unit } | null {
  const w = createWorld([[build], [RANGE_TARGET[kind]]], 1)
  const shooter = spawnUnit(w, 0, 0, build, { x: 17, y: 12.5 })
  if (!shooter) return null
  const target = spawnUnit(w, 1, 0, RANGE_TARGET[kind], { x: 17 + shooter.stats.minRange + 1.5, y: 12.5 })!
  if (!canHit(shooter.stats, target.stats.air)) return null
  target.hp = TARGET_HP
  target.cooldown = 1e6
  return { w, shooter, target }
}

/** 실제 전투 규칙으로 표적을 5초간 쏜 초당 피해. 공격할 수 없으면 null. */
export function testFire(build: Build): Record<RangeKind, number | null> {
  const shoot = (kind: RangeKind): number | null => {
    const r = createRange(build, kind)
    if (!r) return null
    for (let i = 0; i < FIRE_SECONDS / TICK; i++) step(r.w, [[], []])
    r.shooter.cooldown = 1e6
    while (r.w.shells.length) step(r.w, [[], []]) // 5초 안에 쏜 탄은 끝까지 센다.
    return Math.round((TARGET_HP - r.target.hp) / FIRE_SECONDS)
  }
  return { ground: shoot('ground'), air: shoot('air') }
}
