import { BODIES, LEGS, SUPPORTS, TRAITS, WEAPONS } from '../data/parts.ts'

export type Build = { leg: string; body: string; weapon: string; support?: string; /** 장사만 다는 둘째 보조 부품 */ support2?: string }
export type UnitStats = {
  weight: number; load: number; watt: number; hp: number; armor: number; speed: number; sight: number
  attack: number; interval: number; minRange: number; range: number; splash: number; pierce: number; regen: number
  fastest: number; salvo: number; /** 항아리의 보호막 */ shield: number
  hitsGround: boolean; hitsAir: boolean; air: boolean
  /** 한 번에 나오는 수. 체력과 공격은 한 기의 값, 와트는 모두 합친 값이다. */
  count: number
}
export type AssemblyError = 'overweight' | 'mount-mismatch' | 'unknown-part' | 'extra-support'
export type AssemblyResult = { ok: true; stats: UnitStats } | { ok: false; errors: AssemblyError[] }

const get = <T>(table: Record<string, T>, id: string): T | undefined => Object.hasOwn(table, id) ? table[id] : undefined

export function assemble(b: Build): AssemblyResult {
  const leg = get(LEGS, b.leg), body = get(BODIES, b.body), weapon = get(WEAPONS, b.weapon)
  const ids = [b.support, b.support2].filter(id => id !== undefined), extras = ids.map(id => get(SUPPORTS, id)).filter(s => s !== undefined)
  if (!leg || !body || !weapon || extras.length < ids.length) return { ok: false, errors: ['unknown-part'] }

  const sum = (key: 'weight' | 'watt' | 'hp' | 'sight' | 'attackBonus' | 'armor' | 'speed' | 'range' | 'intervalBonus' | 'regen') => extras.reduce((n, s) => n + (s[key] ?? 0), 0)
  const weight = body.weight + weapon.weight + sum('weight')
  const errors: AssemblyError[] = []
  if (weight > leg.load) errors.push('overweight')
  if (body.mount !== weapon.mount) errors.push('mount-mismatch')
  if (b.support2 !== undefined && (b.body !== 'porter' || b.support === undefined || b.support === b.support2)) errors.push('extra-support')
  if (errors.length) return { ok: false, errors }

  const { interval, minRange, range, splash, pierce, hitsGround, hitsAir, fastest = weapon.interval, salvo = 1 } = weapon
  const twins = b.body === 'sentry', part = twins ? TRAITS.twinPart : 1, pace = 1 + sum('intervalBonus')
  return {
    ok: true,
    stats: {
      weight, load: leg.load,
      watt: leg.watt + body.watt + weapon.watt + sum('watt'),
      hp: (leg.hp + body.hp + sum('hp')) * part,
      armor: leg.armor + body.armor + sum('armor'),
      speed: leg.speed + sum('speed'),
      shield: body.shield ?? 0,
      sight: body.sight + sum('sight'),
      attack: weapon.attack * (1 + (leg.attackBonus ?? 0) + (body.attackBonus ?? 0) + sum('attackBonus')) * part,
      interval: interval * pace, fastest: fastest * pace, salvo, minRange, range: range + (body.range ?? 0) + sum('range'), regen: sum('regen'), splash, pierce, hitsGround, hitsAir, air: leg.air ?? false, count: twins ? 2 : 1,
    },
  }
}
