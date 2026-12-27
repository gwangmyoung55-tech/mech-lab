import { BODIES, MOUNT_NAME, PARTS, UNLOCK_ORDER, WEAPONS, type Mount, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { buy, buyProblem, kindOf, priceOf, trial } from '../shop.ts'
import type { Build } from '../sim/assembly.ts'
import type { Sound } from '../sound.ts'
import { swap } from './compare.ts'
import { mountFullscreen } from './fullscreen.ts'
import type { LabAt } from './lab.ts'
import { buildName, NOT_SAVED } from './labels.ts'
import { facts, firedText, loadRow, statRows } from './partInfo.ts'
import { mountVolume } from './volume.ts'

const KINDS: [PartKind, string][] = [['leg', '다리'], ['body', '몸통'], ['weapon', '무기'], ['support', '보조']]
const forSale = (kind: PartKind): string[] => Object.keys(PARTS[kind]).filter(id => UNLOCK_ORDER.includes(id))

/** 상점. at은 조립하던 자리, first는 처음 보여 줄 부품. onBack은 돌아갈 자리를 돌려준다. */
export function mountShop(root: HTMLElement, start: Save, wasSaved: boolean, sound: Sound, at: LabAt, first: string | undefined, onBack: (at: LabAt) => void, onChange: (s: Save) => boolean): () => void {
  let save = start, saved = wasSaved, id = first ?? '', kind: PartKind = first ? kindOf(first) : at.kind, sure = false, fired = '', bought = ''
  const open = (k: PartKind): void => { kind = k; const all = forSale(k); id = all.find(x => !save.owned.includes(x)) ?? all[0] }
  if (!id) open(kind)
  root.innerHTML = `<div class="lab shop"><div class="stage"></div>
    <header><h1>상점</h1><span class="intro"></span><b class="coins num"></b><button data-act="back">조립실로</button><div class="vol"></div></header>
    <section class="parts" aria-label="파는 부품"><div class="tabs" role="tablist"></div><div class="plist"></div></section>
    <section class="view"><div class="title"></div><div class="note" role="status"></div></section>
    <section class="stats num" aria-label="고른 부품"></section></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (x: string) => { const src = preview?.snap({ [kindOf(x)]: x }); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))

  const card = (x: string) => {
    const p = PARTS[kind][x], has = save.owned.includes(x), price = priceOf(x)
    return `<button class="part${has ? ' has' : ''}" data-part="${x}" aria-pressed="${x === id}"><span class="pic">${shot(x)}</span><b>${p.name}</b><i class="price${!has && price > save.coins ? ' short' : ''}">${has ? '가지고 있어요' : `${price} 크레딧`}</i>${'trait' in p ? `<strong>${p.trait}</strong>` : ''}<small>${'trait' in p ? facts(kind, x) : p.desc}</small></button>`
  }
  const renderList = () => {
    $('.tabs').innerHTML = KINDS.map(([k, name]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}">${name}</button>`).join('')
    const all = forSale(kind), left = (list: string[]) => list.filter(x => !save.owned.includes(x)).length
    $('.plist').innerHTML = kind !== 'body' && kind !== 'weapon' ? all.map(card).join('') : (Object.keys(MOUNT_NAME) as Mount[]).map(m => {
      const list = all.filter(x => (kind === 'body' ? BODIES : WEAPONS)[x].mount === m)
      return list.length ? `<h3>${MOUNT_NAME[m]} <span class="num">${left(list) ? `${left(list)}개 남음` : '모두 샀어요'}</span></h3>${list.map(card).join('')}` : ''
    }).join('')
  }
  const build = (): Build => trial(at.draft, id, save.owned)
  const renderPart = () => {
    const p = PARTS[kind][id], b = build(), has = save.owned.includes(id), why = buyProblem(save, id), one = swap(at.draft, kind, id)
    // 조립하던 조합에서 이 부품 하나만 바꾼 것이면 차이를 보여 준다
    const same = !has && (['leg', 'body', 'weapon', 'support', 'support2'] as const).every(k => one[k] === b[k])
    let html = `<h2>${p.name}</h2>${'trait' in p ? `<p class="trait">${p.trait}</p>` : ''}<p>${p.desc}</p><p>${facts(kind, id)}</p>`
    html += `<p class="trying">${same ? '조립하던 유닛에 달면' : '이 유닛에 달면'}</p>${loadRow(b)}${statRows(same ? at.draft : b, b, same)}${fired ? `<p class="fired">${fired}</p>` : ''}`
    html += `<div class="buy"><button data-act="fire" ${b.weapon === 'aegis' ? 'disabled' : ''}>시험 사격</button>`
    if (has) html += `<p class="${bought === id ? 'up' : ''}">${bought === id ? '샀어요! 바로 조립할 수 있어요.' : '가지고 있는 부품이에요.'}</p><button class="go" data-act="wear">조립하러 가기</button>`
    else if (sure) html += `<p>${p.name}, ${priceOf(id)} 크레딧에 살까요? 되팔 수는 없어요.</p><div class="ask"><button class="go" data-act="yes">구매</button><button data-act="no">취소</button></div>`
    else html += `${why ? `<p class="down">${why} 전투에서 이기면 벌 수 있어요.</p>` : ''}<button class="go" data-act="buy" ${why ? 'disabled' : ''}>${priceOf(id)} 크레딧에 사기</button>`
    const el = $('.stats'); el.classList.toggle('cmp', same); el.innerHTML = `${html}</div>`
    $('.title').innerHTML = `${buildName(b)} · ${WEAPONS[b.weapon].name}`
    $('.note').textContent = preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.'
  }
  const render = () => {
    $('.coins').textContent = `크레딧 ${save.coins}`
    $('.intro').textContent = saved ? '전투에서 번 크레딧으로 부품을 사세요.' : NOT_SAVED; $('.intro').classList.toggle('warn', !saved)
    renderList(); renderPart()
  }
  const choose = () => { sure = false; fired = ''; preview?.stop(); preview?.show(build()) }

  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset, top = $('.plist').scrollTop
    let focus = Object.entries(d)[0]
    if (d.kind) { sound.play('select'); open(d.kind as PartKind); choose() }
    else if (d.part) { sound.play('equip'); id = d.part; choose() }
    else if (d.act === 'back') return onBack({ ...at })
    else if (d.act === 'wear') return onBack({ ...at, kind })
    else if (d.act === 'buy') { sure = true; focus = ['act', 'yes'] }
    else if (d.act === 'no') { sure = false; focus = ['act', 'buy'] }
    else if (d.act === 'yes') {
      const next = buy(save, id)
      if (next) { save = next; saved = onChange(next); bought = id; sound.play('buy') }
      sure = false; focus = ['act', 'wear']
    } else if (d.act === 'fire') {
      const b = build(), done = () => { fired = firedText(b); renderPart() }
      if (preview) { fired = '표적을 쏘고 있어요…'; preview.fire(b, done) } else return done()
    } else return
    render()
    if (!d.kind) $('.plist').scrollTop = top
    root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus({ preventScroll: true })
  }
  root.addEventListener('click', click)
  render(); choose()
  $('.part[aria-pressed=true]').scrollIntoView({ block: 'nearest' })
  return () => { root.removeEventListener('click', click); preview?.dispose(); root.innerHTML = '' }
}
