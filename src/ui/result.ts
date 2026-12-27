import { ENEMIES } from '../data/enemies.ts'
import { LEVELS, RULES, type Match } from '../data/modes.ts'
import { WEAPONS } from '../data/parts.ts'
import type { Earned } from '../progress.ts'
import { PAY } from '../shop.ts'
import { lossHints } from '../sim/combat.ts'
import type { World } from '../sim/world.ts'
import { buildName, NOT_SAVED } from './labels.ts'

export function mountResult(root: HTMLElement, w: World, match: Match, best: number, earned: Earned, coins: number, record: boolean, saved: boolean, onLab: () => void, onShop: () => void, onRetry: () => void): () => void {
  const won = w.winner === 0, draw = w.winner === 'draw', p = w.players[0], foe = ENEMIES[match.enemy], level = LEVELS[match.level].name, top = Math.max(1, ...p.tally.dealtBySlot)
  const held = w.survival?.cleared ?? 0
  const title = w.survival ? `공격을 ${held}번 막아 냈어요` : draw ? '비겼어요. 두 기지가 동시에 부서졌어요' : `${foe.name}에게 ${won ? '이겼어요' : '졌어요'}`
  const news = !record ? '' : w.survival ? ' · <b>새 최고 기록이에요!</b>' : match.mode === 'special' ? ' · <b>이 규칙에서 처음 이겼어요!</b>' : ' · <b>새 별을 얻었어요 ★</b>'
  const hints = won || draw ? [] : lossHints(w, 0)
  if (!won && !draw && !w.survival && !hints.length) hints.push(foe.tip)
  const rows = p.deck.map((b, i) => b && `<div class="row num"><span>${buildName(b)} · ${WEAPONS[b.weapon].name}</span><div class="bar"><i style="width:${(p.tally.dealtBySlot[i] / top) * 100}%"></i></div><span>${Math.round(p.tally.dealtBySlot[i])}</span></div>`).filter(Boolean).join('')
  const why = w.survival ? `공격을 ${held}번 막은 몫` : won ? `이긴 몫 ${earned.pay}${earned.first ? ` · 처음 이긴 몫 ${earned.first}` : ''}` : earned.pay ? '끝까지 싸운 몫' : `${PAY.loseAfter / 60}분 넘게 싸우면 져도 조금 받아요`
  root.innerHTML = `<div class="result"><div class="sheet"><h2 tabindex="-1">${title}</h2>
    <p class="num">전투 시간 ${Math.floor(w.time / 60)}분 ${Math.floor(w.time % 60)}초 · 난이도 ${level}${match.mode === 'special' ? ` · ${RULES[match.rule].name}` : ''}${w.survival ? ` · 최고 기록 ${best}번` : ''}${news}</p>
    ${hints.length ? `<div><b>다시 조립할 때 참고하세요</b><ul class="hints">${hints.map(h => `<li>${h}</li>`).join('')}</ul></div>` : ''}
    <div class="earned num"><b>크레딧 +${earned.pay + earned.first}</b><span>${why}</span><span>지금 ${coins}</span></div>
    ${saved ? '' : `<p class="warn">${NOT_SAVED}</p>`}
    <div style="display:grid;gap:7px"><b>유닛별로 준 피해</b>${rows}</div>
    <div class="actions"><button class="go">다시 조립</button><button data-act="shop">상점 가기</button><button data-act="retry">같은 덱으로 다시</button></div></div></div>`
  root.querySelector<HTMLElement>('.go')!.onclick = onLab
  root.querySelector<HTMLElement>('[data-act=shop]')!.onclick = onShop
  root.querySelector<HTMLElement>('[data-act=retry]')!.onclick = onRetry
  root.querySelector<HTMLElement>('h2')!.focus()
  return () => { root.innerHTML = '' }
}
