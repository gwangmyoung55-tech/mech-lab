import { BODIES, LEGS, PARTS, TRAITS, UNLOCK_ORDER, WEAPONS, type PartKind } from '../data/parts.ts'
import { gradeOf, priceOf } from '../shop.ts'
import { assemble, type Build, type UnitStats } from '../sim/assembly.ts'
import { testFire, type Fired } from '../sim/testfire.ts'
import { bodyNote, compare, targetChange, weightOf } from './compare.ts'

type Draft = Partial<Build>
const n = (v: number): string => String(Math.round(v * 100) / 100)
export const KINDS: [PartKind, string][] = [['leg', '다리'], ['body', '몸통'], ['weapon', '무기'], ['support', '보조']]
export const COIN = '<i class="coin" aria-hidden="true"></i>'
export const coins = (v: number): string => `<span class="coins num" title="크레딧">${COIN}<span class="sr">크레딧 </span>${v}</span>`

/** 부품 하나의 수치. 맨 앞은 조합할 때 보는 하중이나 무게 */
export function facts(kind: PartKind, id: string): [string, string][] {
  if (kind === 'leg') { const p = LEGS[id]; return [['하중', `${p.load}`], ['속도', `${p.speed}`], ['체력', `${p.hp}`], ['방어', `${p.armor}`], ...(p.attackBonus ? [['공격', `+${Math.round(p.attackBonus * 100)}%`] as [string, string]] : []), ...(p.air ? [['이동', '공중'] as [string, string]] : []), ['와트', `${p.watt}`]] }
  if (kind === 'body') { const p = BODIES[id]; return [['무게', `${p.weight}`], ['체력', `${p.hp}`], ['시야', `${p.sight}`], ['방어', `${p.armor}`], ['와트', `${p.watt}`]] }
  if (kind === 'support') { const p = PARTS.support[id]; return [['무게', `${p.weight}`], ...(p.watt ? [['와트', `${p.watt}`] as [string, string]] : [])] }
  const p = WEAPONS[id], aim = p.hitsGround && p.hitsAir ? '지상·공중' : p.hitsAir ? '공중만' : '지상만'
  if (id === 'aegis') return [['무게', `${p.weight}`], ['보호막', `${TRAITS.ward} · ${TRAITS.wardTime}초`], ['간격', `${p.interval}초`], ['둘레', `${p.range}칸`], ['와트', `${p.watt}`]]
  return [['무게', `${p.weight}`], ['공격', `${p.attack}${p.salvo ? `×${p.salvo}` : ''}`], ['공격 간격', `${p.interval}${p.fastest ? `→${p.fastest}` : ''}초`], ['사거리', `${p.minRange ? `${p.minRange}–` : ''}${p.range} · ${aim}`], ['와트', `${p.watt}`]]
}
export const line = (name: string, value: string, cls = '', key = ''): string => `<div class="line"${key ? ` data-stat="${key}"` : ''}><span>${name}</span><b class="${cls}">${value}</b></div>`

/** 화면 왼쪽의 종류 고르기 */
export const rail = (kind: PartKind, pic: (k: PartKind) => string): string =>
  KINDS.map(([k, name]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}"><span class="pic">${pic(k)}</span>${name}</button>`).join('')
/** 부품 그림 카드. foot은 아래 띠에 적을 말 */
export const card = (id: string, name: string, pic: string, on: boolean, cls: string, foot: string): string =>
  `<button class="part g${gradeOf(id)}${cls}" data-part="${id}" aria-pressed="${on}"><b>${name}</b><span class="pic">${pic}</span><span class="foot">${foot}</span></button>`
export const priceTag = (id: string): string => (UNLOCK_ORDER.includes(id) ? `<span class="price num">${COIN}<span class="sr">크레딧 </span>${priceOf(id)}</span>` : '')

/** 화면 위쪽에 늘 보이는 하중과 와트 */
export function loadChip(d: Draft): string {
  const load = LEGS[d.leg ?? '']?.load ?? 0, weight = weightOf(d), r = d.leg && d.body && d.weapon ? assemble(d as Build) : null
  return `하중 <b class="${weight > load ? 'down' : 'up'}">${weight}</b> / ${load || '–'}${r?.ok ? ` <span>와트 <b>${r.stats.watt}</b></span>` : ''}`
}
const statsOf = (d: Draft): UnitStats | null => { const r = d.leg && d.body && d.weapon ? assemble(d as Build) : null; return r?.ok ? r.stats : null }
function value(key: string, s: UnitStats): string {
  if (key === 'hp') return s.shield ? `${n(s.hp * s.count)} + ${s.shield}` : n(s.hp * s.count)
  if (key === 'attack') return s.salvo > 1 && s.count === 1 ? `${n(s.attack)}×${s.salvo}` : n(s.attack * s.salvo * s.count)
  if (key === 'interval') return s.fastest < s.interval ? `${n(s.interval)}→${n(s.fastest)}초` : `${n(s.interval)}초`
  if (key === 'range') return s.minRange ? `${s.minRange}–${n(s.range)}` : n(s.range)
  return n(s[key as 'watt'])
}
/** 조합 d의 능력치 */
export function statLines(d: Draft): string {
  const s = statsOf(d)
  return s ? `<div class="lines two">${compare(d, d).map(x => line(x.label, value(x.key, s), '', x.key)).join('')}</div>` : ''
}
/** 지금 조합과 바꾼 조합에서 달라지는 능력치를 나란히 놓는다. */
export function versus(now: Draft, next: Draft, a: string, b: string): string {
  const s = statsOf(now), t = statsOf(next)
  if (!t) return ''
  if (!s) return statLines(next)
  const rows = compare(now, next).filter(x => x.good !== null || value(x.key, s) !== value(x.key, t))
  const side = (title: string, of: (x: (typeof rows)[number]) => string) => `<div><h3>${title}</h3><div class="lines">${rows.map(of).join('')}</div></div>`
  return rows.length ? `<div class="versus">${side(`지금 · ${a}`, x => line(x.label, value(x.key, s)))}${side(`바꾸면 · ${b}`, x => line(x.label, `${value(x.key, t)}<span class="sr">${x.good ? ' 좋아져요' : x.good === false ? ' 나빠져요' : ''}</span>`, x.good ? 'up' : x.good === false ? 'down' : '', x.key))}</div>` : '<p>숫자로 달라지는 능력치는 없어요.</p>'
}
/** 달라지는 능력치만 한 줄로 */
export const changes = (now: Draft, next: Draft): string => compare(now, next).filter(x => x.good !== null).map(x => `${x.label} <b class="${x.good ? 'up' : 'down'}">${x.delta > 0 ? '+' : '−'}${n(Math.abs(x.delta))}</b>`).join(' · ')
/** 조합의 쓰임새를 풀어 준 말 */
export function notes(d: Draft, now?: Draft): string {
  const s = statsOf(d)
  if (!s) return ''
  const change = now ? targetChange(now, d) : null, aim = !s.hitsGround && !s.hitsAir ? '공격하지 않아요. 적이 가까우면 둘레 아군에게 보호막을 씌우고, 부대를 뒤따라가요.' : s.hitsGround && s.hitsAir ? '지상과 공중을 모두 공격해요.' : s.hitsAir ? '공중만 공격할 수 있어요.' : '지상만 공격할 수 있어요.'
  const more = `${s.air ? '공중 유닛이에요. ' : ''}${aim}${s.range > s.sight ? ' 시야보다 멀리 쏘니 앞에서 비춰 줄 유닛이 필요해요.' : ''}${s.count > 1 ? ' 두 기가 함께 나와서 체력과 공격은 둘을 합친 값이에요.' : ''}${s.pierce ? ` 상대 방어를 ${s.pierce}까지 무시해요.` : ''}${s.regen ? ` 2초마다 체력을 ${n(s.hp * s.regen * 2)}씩 회복해요.` : ''}`, note = bodyNote(d.body!, s)
  return `<p${change ? ` class="${change.good ? 'up' : 'down'}"` : ''}>${change ? change.text : more}</p>${note ? `<p>${note}</p>` : ''}`
}
/** 시험 사격 결과를 풀어 준 말 */
export function firedText(b: Build): string {
  const r = testFire(b), say = (f: Fired | null) => (f === null ? '공격 불가' : `초당 ${f.one}</b> · 셋 합쳐 <b>초당 ${f.all}`)
  return `5초 동안 쏴 봤어요. 피해는 표적 하나일 때와 셋일 때예요.<br>지상 <b>${say(r.ground)}</b><br>공중 <b>${say(r.air)}</b>`
}
