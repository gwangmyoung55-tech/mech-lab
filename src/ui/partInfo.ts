import { BODIES, LEGS, PARTS, TRAITS, WEAPONS, type PartKind } from '../data/parts.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { testFire, type Fired } from '../sim/testfire.ts'
import { bodyNote, compare, targetChange, weightOf } from './compare.ts'

const n = (v: number): string => String(Math.round(v * 100) / 100), pct = (v: number, max: number): number => Math.min(100, (v / max) * 100)

/** 부품 하나의 수치 한 줄 */
export function facts(kind: PartKind, id: string): string {
  if (kind === 'leg') { const p = LEGS[id]; return `하중 ${p.load} · 속도 ${p.speed} · 체력 ${p.hp} · 방어 ${p.armor}${p.attackBonus ? ` · 공격 +${Math.round(p.attackBonus * 100)}%` : ''}${p.air ? ' · 공중' : ''}` }
  if (kind === 'body') { const p = BODIES[id]; return `무게 ${p.weight} · 체력 ${p.hp} · 시야 ${p.sight} · 방어 ${p.armor}` }
  if (kind === 'support') return `무게 ${PARTS.support[id].weight}`
  const p = WEAPONS[id], aim = p.hitsGround && p.hitsAir ? '지상·공중' : p.hitsAir ? '공중만' : '지상만'
  if (id === 'aegis') return `무게 ${p.weight} · 보호막 ${TRAITS.ward} · ${TRAITS.wardTime}초 · 간격 ${p.interval}초 · 둘레 ${p.range}칸`
  return `무게 ${p.weight} · 공격 ${p.attack}${p.salvo ? `×${p.salvo}` : ''} · 간격 ${p.interval}${p.fastest ? `→${p.fastest}` : ''}초 · 사거리 ${p.minRange ? `${p.minRange}–` : ''}${p.range} · ${aim}`
}

/** 하중 막대 */
export function loadRow(d: Partial<Build>): string {
  const load = LEGS[d.leg ?? '']?.load ?? 0, weight = weightOf(d)
  return `<div class="row load"><span>하중</span><div class="bar${weight > load ? ' over' : ''}"><i style="width:${load ? pct(weight, load) : 0}%"></i></div><span>${weight}/${load || '–'}</span></div>`
}
/** 조합 d의 능력치. next면 draft에서 바꿨을 때의 차이도 보여 준다. 조립할 수 없으면 비어 있다. */
export function statRows(draft: Partial<Build>, d: Partial<Build>, next: boolean): string {
  const r = d.leg && d.body && d.weapon ? assemble(d as Build) : null
  if (!r?.ok) return ''
  let html = ''
  const s = r.stats, aim = !s.hitsGround && !s.hitsAir ? '공격하지 않아요. 적이 가까우면 둘레 아군에게 보호막을 씌우고, 부대를 뒤따라가요.' : s.hitsGround && s.hitsAir ? '지상과 공중을 모두 공격해요.' : s.hitsAir ? '공중만 공격할 수 있어요.' : '지상만 공격할 수 있어요.'
  for (const x of compare(draft, d)) {
    const value = x.key === 'hp' && s.shield && (x.good === null || x.from === null) ? `${n(s.hp)} + ${s.shield}` : x.good !== null && x.from !== null ? `${n(x.from)} → ${n(x.to)}` : x.key === 'interval' ? (s.fastest < s.interval ? `${n(s.interval)} → ${n(s.fastest)}초` : `${n(x.to)}초`) : x.key === 'attack' && s.salvo > 1 && s.count === 1 ? `${n(s.attack)}×${s.salvo}` : x.key === 'range' && s.minRange ? `${s.minRange}–${s.range}` : n(x.to)
    const mark = x.good === null ? '' : `<em class="${x.good ? 'up' : 'down'}" title="${x.good ? '좋아져요' : '나빠져요'}">${x.delta > 0 ? '+' : '−'}${n(Math.abs(x.delta))} ${x.delta > 0 ? '▲' : '▼'}</em>`
    html += `<div class="row" data-stat="${x.key}"><span>${x.label}</span><div class="bar">${x.good !== null && x.from !== null ? `<i class="was" style="width:${pct(Math.max(x.from, x.to), x.max)}%"></i>` : ''}<i style="width:${pct(x.good === null ? x.to : Math.min(x.from!, x.to), x.max)}%"></i></div><span>${value}</span>${next ? `<span>${mark || '–'}</span>` : ''}</div>`
  }
  const change = targetChange(draft, d)
  html += change ? `<p class="${change.good ? 'up' : 'down'}">${change.text}</p>`
    : `<p>${s.air ? '공중 유닛이에요. ' : ''}${aim}${s.range > s.sight ? ' 시야보다 멀리 쏘니 앞에서 비춰 줄 유닛이 필요해요.' : ''}${s.count > 1 ? ' 두 기가 함께 나와서 체력과 공격은 둘을 합친 값이에요.' : ''}${s.pierce ? ` 상대 방어를 ${s.pierce}까지 무시해요.` : ''}${s.regen ? ` 2초마다 체력을 ${n(s.hp * s.regen * 2)}씩 회복해요.` : ''}</p>`
  const note = bodyNote(d.body!, s)
  if (note) html += `<p>${note}</p>`
  return html
}
/** 시험 사격 결과를 풀어 준 말 */
export function firedText(b: Build): string {
  const r = testFire(b), say = (f: Fired | null) => (f === null ? '공격 불가' : `초당 ${f.one}</b> · 셋 합쳐 <b>초당 ${f.all}`)
  return `5초 동안 쏴 봤어요. 피해는 표적 하나일 때와 셋일 때예요.<br>지상 <b>${say(r.ground)}</b><br>공중 <b>${say(r.air)}</b>`
}
