import type { Build } from './assembly.ts'
import { canHit } from './combat.ts'
import { createWorld, spawnUnit, step } from './world.ts'

const SECONDS = 5
const TARGETS = {
  ground: { leg: 'biped', body: 'sentry', weapon: 'rapid' },
  air: { leg: 'dragonfly', body: 'herald', weapon: 'twin' },
}

/** 실제 전투 규칙으로 표적을 5초간 쏜 초당 피해. 공격할 수 없으면 null. */
export function testFire(build: Build): { ground: number | null; air: number | null } {
  const shoot = (target: Build): number | null => {
    const w = createWorld([[build], [target]], 1)
    const u = spawnUnit(w, 0, 0, build, { x: 17, y: 12.5 })
    if (!u) return null
    const t = spawnUnit(w, 1, 0, target, { x: 17 + u.stats.minRange + 1.5, y: 12.5 })!
    if (!canHit(u.stats, t.stats.air)) return null
    t.hp = 1e6
    t.cooldown = 1e6
    for (let i = 0; i < SECONDS * 20; i++) step(w, [[], []])
    return Math.round((1e6 - t.hp) / SECONDS)
  }
  return { ground: shoot(TARGETS.ground), air: shoot(TARGETS.air) }
}
