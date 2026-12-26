import { BODIES, LEGS, SUPPORTS, WEAPONS } from '../data/parts.ts'

export type Build = { leg: string; body: string; weapon: string; support?: string }
export type UnitStats = {
  weight: number; load: number; watt: number; hp: number; armor: number; speed: number; sight: number
  attack: number; interval: number; minRange: number; range: number; splash: number; pierce: number; regen: number
  hitsGround: boolean; hitsAir: boolean; air: boolean
}
export type AssemblyError = 'overweight' | 'mount-mismatch' | 'unknown-part'
export type AssemblyResult = { ok: true; stats: UnitStats } | { ok: false; errors: AssemblyError[] }

const get = <T>(table: Record<string, T>, id: string): T | undefined => Object.hasOwn(table, id) ? table[id] : undefined

export function assemble(b: Build): AssemblyResult {
  const leg = get(LEGS, b.leg), body = get(BODIES, b.body), weapon = get(WEAPONS, b.weapon)
  const support = b.support === undefined ? undefined : get(SUPPORTS, b.support)
  if (!leg || !body || !weapon || (b.support !== undefined && !support)) return { ok: false, errors: ['unknown-part'] }

  const weight = body.weight + weapon.weight + (support?.weight ?? 0)
  const errors: AssemblyError[] = []
  if (weight > leg.load) errors.push('overweight')
  if (body.mount !== weapon.mount) errors.push('mount-mismatch')
  if (errors.length) return { ok: false, errors }

  const { interval, minRange, range, splash, pierce, hitsGround, hitsAir } = weapon
  return {
    ok: true,
    stats: {
      weight, load: leg.load,
      watt: leg.watt + body.watt + weapon.watt + (support?.watt ?? 0),
      hp: leg.hp + body.hp + (support?.hp ?? 0),
      armor: leg.armor + body.armor + (support?.armor ?? 0),
      speed: leg.speed + (support?.speed ?? 0),
      sight: body.sight + (support?.sight ?? 0),
      attack: weapon.attack * (1 + (leg.attackBonus ?? 0) + (support?.attackBonus ?? 0)),
      interval: interval * (1 + (support?.intervalBonus ?? 0)), minRange, range: range + (support?.range ?? 0), regen: support?.regen ?? 0, splash, pierce, hitsGround, hitsAir, air: leg.air ?? false,
    },
  }
}
