import { BODIES, LEGS, MOUNT_NAME, PARTS, TRAITS, WEAPONS, type PartKind } from '../data/parts.ts'
import { assemble, type Build, type UnitStats } from '../sim/assembly.ts'

type Draft = Partial<Build>
export const weightOf = (d: Draft): number =>
  (BODIES[d.body ?? '']?.weight ?? 0) + (WEAPONS[d.weapon ?? '']?.weight ?? 0) + (PARTS.support[d.support ?? '']?.weight ?? 0) + (PARTS.support[d.support2 ?? '']?.weight ?? 0)

/** 부품 하나를 골랐을 때의 조합. 단 보조 부품을 다시 고르면 떼고, 장사는 둘째 칸에 더 단다. */
export function swap(d: Draft, kind: PartKind, id: string): Draft {
  const { support, support2, ...rest } = d
  const wear = (...ids: (string | undefined)[]): Draft => { const [a, b] = ids.filter(x => x !== undefined); return { ...rest, ...(a && { support: a }), ...(b && { support2: b }) } }
  if (kind !== 'support') return { ...(kind === 'body' && id !== 'porter' ? wear(support) : d), [kind]: id }
  if (id === support) return wear(support2)
  if (id === support2) return wear(support)
  return d.body === 'porter' && support ? wear(support, id) : wear(id)
}

/** 이 조합을 만들 수 없는 이유. 만들 수 있으면 null */
export function problem(d: Draft): string | null {
  const missing = ([['leg', '다리'], ['body', '몸통'], ['weapon', '무기']] as const).filter(([k]) => !d[k]).map(([, n]) => n)
  if (missing.length) return `${missing.join(', ')} 부품을 골라 주세요.`
  const r = assemble(d as Build)
  if (r.ok) return null
  const body = BODIES[d.body!], weapon = WEAPONS[d.weapon!], out: string[] = []
  if (r.errors.includes('mount-mismatch')) out.push(`몸통은 ${MOUNT_NAME[body.mount]}, 무기는 ${MOUNT_NAME[weapon.mount]}이라 맞지 않아요.`)
  if (r.errors.includes('overweight')) out.push(`하중을 ${weightOf(d) - LEGS[d.leg!].load}만큼 넘었어요.`)
  return `${out.join(' ')} 덱에는 저장되지 않아요.`
}
const statsOf = (d: Draft): UnitStats | null => {
  if (problem(d) !== null) return null
  const r = assemble(d as Build)
  return r.ok ? r.stats : null
}

/** '로'와 '으로' 가운데 맞는 것을 붙인다. 받침이 없거나 ㄹ이면 '로' */
export const withRo = (name: string): string => { const tail = (name.charCodeAt(name.length - 1) - 0xac00) % 28; return name + (tail === 0 || tail === 8 ? '로' : '으로') }

/** 형태가 맞는 부품을 위로 올린다. 고른 짝이 없으면 순서 그대로 */
export function matching<T extends { mount?: string }>(parts: [string, T][], need: string | undefined): [string, T][] {
  return need ? [...parts].sort(([, a], [, b]) => Number(a.mount !== need) - Number(b.mount !== need)) : parts
}

/** 몸통의 행동을 이 조합의 숫자로 풀어 준 말 */
export function bodyNote(body: string, s: UnitStats): string {
  const n = (v: number) => String(Math.round(v * 10) / 10)
  if (body === 'brawler') return `체력이 ${n(s.hp * TRAITS.rageUnder)} 아래로 내려가면 공격이 ${n(s.attack)}에서 ${n(s.attack * TRAITS.rageAttack)}로 올라요.`
  if (body === 'turtle') return `체력이 ${n(s.hp * TRAITS.shutUnder)} 아래로 내려가면 한 번, ${TRAITS.shutTime}초 동안 피해를 ${Math.round((1 - TRAITS.shutPart) * 100)}% 덜 받아요. 그동안은 쏘지 못해요.`
  if (body === 'candle') return `1초에 체력이 ${n(s.hp * TRAITS.melt)}씩 닳고, ${n(s.hp * TRAITS.meltTo)}에서 멈춰요.`
  return ''
}

export type Row = { key: string; label: string; max: number; from: number | null; to: number; delta: number; good: boolean | null }
/** 이름, 막대의 끝 값, 낮을수록 좋은지 */
const STATS: [keyof UnitStats & string, string, number, boolean?][] = [
  ['watt', '와트', 600, true], ['hp', '체력', 900], ['armor', '방어', 25], ['attack', '공격', 140],
  ['interval', '공격 간격', 3, true], ['range', '사거리', 16], ['sight', '시야', 17], ['speed', '속도', 110],
]
/** 지금 조합에서 새 조합으로 바꾸면 달라지는 능력치. 새 조합을 만들 수 없으면 비어 있다. */
export function compare(now: Draft, next: Draft): Row[] {
  const a = statsOf(now), b = statsOf(next)
  if (!b) return []
  return STATS.map(([key, label, max, low]) => {
    const of = (s: UnitStats) => (s[key] as number) * (key === 'attack' ? s.salvo * s.count : key === 'hp' ? s.count : 1), to = of(b), from = a ? of(a) : null, delta = from === null ? 0 : Math.round((to - from) * 100) / 100
    return { key, label, max, from, to, delta, good: delta === 0 ? null : delta > 0 !== !!low }
  })
}
export function targetChange(now: Draft, next: Draft): { text: string; good: boolean } | null {
  const a = statsOf(now), b = statsOf(next)
  if (!a || !b) return null
  if (a.hitsGround && !b.hitsGround) return { text: '지상을 쏠 수 없게 돼요.', good: false }
  if (a.hitsAir && !b.hitsAir) return { text: '공중을 쏠 수 없게 돼요.', good: false }
  if (!a.hitsGround && b.hitsGround) return { text: '지상도 쏠 수 있게 돼요.', good: true }
  if (!a.hitsAir && b.hitsAir) return { text: '공중도 쏠 수 있게 돼요.', good: true }
  return null
}
