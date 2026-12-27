import { ENEMIES } from '../data/enemies.ts'
import { fieldOf, isBig, LEVELS, RULES, type Match } from '../data/modes.ts'
import { WEAPONS } from '../data/parts.ts'
import type { Earned } from '../progress.ts'
import { PAY } from '../shop.ts'
import { lossHints } from '../sim/combat.ts'
import type { World } from '../sim/world.ts'
import { PAINTS, paintsOf } from '../render/paint.ts'
import { buildName, callNames, NOT_SAVED } from './labels.ts'

export function mountResult(root: HTMLElement, w: World, match: Match, best: number, earned: Earned, coins: number, record: boolean, saved: boolean, onLab: () => void, onShop: () => void, onRetry: () => void): () => void {
  const won = w.winner === 0, draw = w.winner === 'draw', p = w.players[0], foe = ENEMIES[match.enemy], level = LEVELS[match.level].name, top = Math.max(1, ...p.tally.dealtBySlot)
  const held = w.survival?.cleared ?? 0
  const field = fieldOf(match), names = callNames(match), ffa = field?.mode === 'ffa', paints = paintsOf(w.players.map(q => q.side))
  const title = ffa ? (draw && p.place === 1 ? '비겼어요. 마지막 기지들이 동시에 부서졌어요' : won ? '1등이에요!' : `${p.place}등으로 끝났어요`)
    : field ? (draw ? '비겼어요. 마지막 기지들이 동시에 부서졌어요' : won ? '우리 팀이 이겼어요' : '우리 팀이 졌어요')
    : w.survival ? `공격을 ${held}번 막아 냈어요` : draw ? '비겼어요. 두 기지가 동시에 부서졌어요' : `${foe.name}에게 ${won ? '이겼어요' : '졌어요'}`
  const news = !record ? '' : field ? ' · <b>이 난이도에서 처음 이겼어요!</b>' : w.survival ? ' · <b>새 최고 기록이에요!</b>' : match.mode === 'special' ? ' · <b>이 규칙에서 처음 이겼어요!</b>' : ' · <b>새 별을 얻었어요 ★</b>'
  const hints = won || draw ? [] : lossHints(w, 0)
  if (!won && !draw && !w.survival && !field && !hints.length) hints.push(foe.tip)
  const rows = p.deck.map((b, i) => b && `<div class="row num"><span>${buildName(b)} · ${WEAPONS[b.weapon].name}</span><div class="bar"><i style="width:${(p.tally.dealtBySlot[i] / top) * 100}%"></i></div><span>${Math.round(p.tally.dealtBySlot[i])}</span></div>`).filter(Boolean).join('')
  const why = w.survival ? `공격을 ${held}번 막은 몫` : ffa && !won && p.place && p.place <= field.sides.length / 2 ? `${p.place}등 몫` : won ? `${ffa ? '1등 몫' : '이긴 몫'} ${earned.pay}${earned.first ? ` · 처음 이긴 몫 ${earned.first}` : ''}` : earned.pay ? '끝까지 싸운 몫' : `${PAY.loseAfter / 60}분 넘게 싸우면 져도 조금 받아요`
  const sum = (i: number) => w.players[i].tally.dealtBySlot.reduce((a, b) => a + b, 0), most = Math.max(1, ...w.players.map((_, i) => sum(i)))
  const seats = w.players.map((_, i) => i).sort((a, b) => (ffa ? (w.players[a].place ?? 0) - (w.players[b].place ?? 0) : w.players[a].side - w.players[b].side))
  const crew = !isBig(match.mode) ? '' : `<div class="crewlist"><b>지휘관별로 준 피해</b>${seats.map(i => {
    const { place, side } = w.players[i], tag = ffa ? (place ? `${place}등` : '싸우는 중') : side === 0 ? '우리 팀' : '상대'
    return `<div class="row num"><span>${tag} · ${names[i]}</span><div class="bar"><i style="width:${(sum(i) / most) * 100}%;background:${PAINTS[paints[i]].ui}"></i></div><span>${Math.round(sum(i))}</span></div>`
  }).join('')}</div>`
  root.innerHTML = `<div class="result"><div class="sheet"><h2 tabindex="-1">${title}</h2>
    <p class="num">전투 시간 ${Math.floor(w.time / 60)}분 ${Math.floor(w.time % 60)}초 · 난이도 ${level}${match.mode === 'special' ? ` · ${RULES[match.rule].name}` : ''}${w.survival ? ` · 최고 기록 ${best}번` : ''}${news}</p>
    ${hints.length ? `<div><b>다시 조립할 때 참고하세요</b><ul class="hints">${hints.map(h => `<li>${h}</li>`).join('')}</ul></div>` : ''}
    <div class="earned num"><b>크레딧 +${earned.pay + earned.first}</b><span>${why}</span><span>지금 ${coins}</span></div>
    ${crew}
    ${saved ? '' : `<p class="warn">${NOT_SAVED}</p>`}
    <div style="display:grid;gap:7px"><b>${field ? '내 유닛별로 준 피해' : '유닛별로 준 피해'}</b>${rows}</div>
    <div class="actions"><button class="go">다시 조립</button><button data-act="shop">상점 가기</button><button data-act="retry">같은 덱으로 다시</button></div></div></div>`
  root.querySelector<HTMLElement>('.go')!.onclick = onLab
  root.querySelector<HTMLElement>('[data-act=shop]')!.onclick = onShop
  root.querySelector<HTMLElement>('[data-act=retry]')!.onclick = onRetry
  root.querySelector<HTMLElement>('h2')!.focus()
  return () => { root.innerHTML = '' }
}
