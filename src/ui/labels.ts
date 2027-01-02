import { fieldOf, RULES, type Match } from '../data/modes.ts'
import { partName, SUPPORTS, WEAPONS } from '../data/parts.ts'
import { assemble, type Build } from '../sim/assembly.ts'

export const NOT_SAVED = '이 브라우저에 저장할 수 없어요. 창을 닫으면 조립한 유닛과 산 부품, 크레딧이 사라져요.'

const ROLES: Record<string, string> = { sniper: '저격', mortar: '포격', flak: '대공', drill: '돌격', shotgun: '돌격', lance: '관통', leech: '생존', burst: '대공', flame: '돌격', hammer: '돌격', jammer: '방해', frost: '방해', beam: '집중', rockets: '포격', siege: '공성', aegis: '보호', harpoon: '제압', scythe: '돌격', popgun: '요격', saw: '돌격', fist: '관통', tracker: '집중', wave: '제압' }
export function roleOf(b: Build): string {
  const role = ROLES[b.weapon]
  if (role) return role
  const r = assemble(b)
  return r.ok && r.stats.sight >= 13 ? '정찰' : '전투'
}
/** 이 덱으로 고른 전투를 시작할 수 없는 이유 */
export function matchProblem(deck: (Build | null)[], m: Match): string | null {
  const all = deck.flatMap(b => { const r = b && assemble(b); return r?.ok ? [r.stats] : [] })
  if (!all.length) return '유닛을 하나 이상 조립해 주세요.'
  if (m.mode === 'survival') return null
  const sky = m.mode === 'special' && !!RULES[m.rule].rules.airOnly, usable = sky ? all.filter(s => s.air) : all
  if (!usable.length) return '공중 유닛이 하나 이상 있어야 해요.'
  return usable.some(s => s.hitsGround) ? null : `지상을 쏘는 ${sky ? '공중 ' : ''}유닛이 있어야 상대 기지를 부술 수 있어요.`
}
export const buildName = (b: Build): string => `${partName(b.leg)} ${partName(b.body)}`
/** 생산 카드에 마우스를 올리면 보여 줄 말 */
export function cardTip(b: Build): { name: string; lines: string[] } {
  const r = assemble(b), name = buildName(b)
  if (!r.ok) return { name, lines: [WEAPONS[b.weapon].name] }
  const { hitsGround, hitsAir, hp, attack, range, count } = r.stats, aim = hitsGround && hitsAir ? '지상과 공중' : hitsAir ? '공중만' : '지상만'
  const extras = [b.support, b.support2].flatMap(id => (id ? [SUPPORTS[id].name] : []))
  return { name, lines: [`${WEAPONS[b.weapon].name} · ${aim} 공격`, `체력 ${Math.round(hp)} · 공격 ${Math.round(attack)} · 사거리 ${+range.toFixed(1)}`, ...(count > 1 ? [`한 번에 ${count}기 나와요`] : []), ...(extras.length ? [`보조: ${extras.join(', ')}`] : [])] }
}

/** 지휘관마다 부르는 이름. 같은 편이 여럿이면 번호를 붙인다. */
export function callNames(m: Match): string[] {
  const sides = fieldOf(m)?.sides
  if (!sides) return ['나', '컴퓨터']
  const mates = sides.flatMap((s, i) => (i && s === 0 ? [i] : [])), foes = sides.flatMap((s, i) => (s !== 0 ? [i] : []))
  return sides.map((s, i) => { const [name, all] = s === 0 ? ['동료', mates] as const : ['상대', foes] as const; return i === 0 ? '나' : all.length > 1 ? `${name} ${all.indexOf(i) + 1}` : name })
}
