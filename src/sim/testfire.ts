import type { Build } from './assembly.ts'
import { canHit } from './combat.ts'
import { createWorld, spawnBuild, spawnUnit, step, TICK, type Unit, type Vec, type World } from './world.ts'

export const FIRE_SECONDS = 5
export type RangeKind = 'ground' | 'air'
export const RANGE_TARGET: Record<RangeKind, Build> = {
  ground: { leg: 'biped', body: 'sentry', weapon: 'rapid' },
  air: { leg: 'dragonfly', body: 'herald', weapon: 'twin' },
}
export const TARGET_HP = 1e6

/** 가운데 표적에서 본 자리: 가운데, 바로 뒤, 옆. 꿰뚫기와 나눠 쏘기와 불이 모두 보인다. */
const PLACES: Vec[] = [{ x: 0, y: 0 }, { x: 1.2, y: 0 }, { x: 0.2, y: 1.3 }]
export type Firing = { w: World; shooters: Unit[]; targets: Unit[] }

/** 쏘지도 쓰러지지도 않는 표적을 세운 사격장. 공격할 수 없으면 null. */
export function createRange(build: Build, kind: RangeKind, count = PLACES.length, away = 1.5): Firing | null {
  const w = createWorld([[build], [RANGE_TARGET[kind]]], 1)
  const shooters = spawnBuild(w, 0, 0, build, { x: 17, y: 12.5 }), shooter = shooters[0]
  if (!shooter) return null
  const x = 17 + shooter.stats.minRange + away
  const targets = PLACES.slice(0, count).map(p => spawnUnit(w, 1, 0, RANGE_TARGET[kind], { x: x + p.x, y: 12.5 + p.y })!)
  if (!canHit(shooter.stats, targets[0].stats.air)) return null
  for (const t of targets) { t.hp = TARGET_HP; t.cooldown = 1e6 }
  return { w, shooters, targets }
}

/** 표적이 하나일 때와, 셋을 합친 초당 피해 */
export type Fired = { one: number; all: number }
/** 실제 전투 규칙으로 표적을 5초간 쏜 초당 피해. 공격할 수 없으면 null. */
export function testFire(build: Build): Record<RangeKind, Fired | null> {
  const shoot = (kind: RangeKind, count: number): number | null => {
    const r = createRange(build, kind, count)
    if (!r) return null
    for (let i = 0; i < FIRE_SECONDS / TICK; i++) step(r.w, [[], []])
    for (const u of r.w.units) u.cooldown = 1e6
    while (r.w.shells.length || r.w.fires.length) step(r.w, [[], []]) // 5초 안에 쏜 탄과 붙은 불은 끝까지 센다.
    return Math.round(r.targets.reduce((n, t) => n + TARGET_HP - t.hp, 0) / FIRE_SECONDS)
  }
  const both = (kind: RangeKind): Fired | null => { const one = shoot(kind, 1), all = shoot(kind, PLACES.length); return one === null || all === null ? null : { one, all } }
  return { ground: both('ground'), air: both('air') }
}
