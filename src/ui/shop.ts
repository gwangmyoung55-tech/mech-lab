import { BODIES, MOUNT_NAME, PARTS, UNLOCK_ORDER, WEAPONS, type Mount, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { buy, buyProblem, GRADES, gradeOf, kindOf, priceOf, trial } from '../shop.ts'
import type { Build } from '../sim/assembly.ts'
import type { Sound } from '../sound.ts'
import { swap } from './compare.ts'
import { mountFullscreen } from './fullscreen.ts'
import type { LabAt } from './lab.ts'
import { buildName, NOT_SAVED } from './labels.ts'
import { card, changes, COIN, coins, facts, firedText, KINDS, line, priceTag, rail } from './partInfo.ts'
import { mountVolume } from './volume.ts'

const forSale = (kind: PartKind): string[] => Object.keys(PARTS[kind]).filter(id => UNLOCK_ORDER.includes(id))

/** 상점. at은 조립하던 자리, first는 처음 보여 줄 부품. fromHome이면 격납고에서 왔다. */
export function mountShop(root: HTMLElement, start: Save, wasSaved: boolean, sound: Sound, at: LabAt, first: string | undefined, fromHome: boolean, onBack: (at: LabAt) => void, onLab: (at: LabAt) => void, onChange: (s: Save) => boolean, onBase: () => void): () => void {
  let save = start, saved = wasSaved, id = first ?? '', kind: PartKind = first ? kindOf(first) : at.kind, sure = false, fired = '', bought = ''
  const open = (k: PartKind): void => { kind = k; const all = forSale(k); id = all.find(x => !save.owned.includes(x)) ?? all[0] }
  if (!id) open(kind)
  root.innerHTML = `<div class="screen shop"><div class="stage"></div>
    <header><button class="back" data-act="back">${fromHome ? '격납고' : '조립'}</button><h1>상점</h1><span class="intro"></span><span class="purse"></span><div class="vol"></div></header>
    <div class="side"><div class="rail" role="tablist" aria-label="부품 종류"></div><button data-act="base">기지 부품</button></div>
    <section class="parts" aria-label="파는 부품"><div class="plist"></div></section>
    <section class="detail" aria-label="고른 부품"><div class="view"><div class="title"></div></div><div class="stats num"></div><div class="act"></div></section></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (x: string) => { const src = preview?.snap({ [kindOf(x)]: x }); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))

  const show = (x: string) => {
    const p = PARTS[kind][x], has = save.owned.includes(x)
    return card(x, p.name, shot(x), x === id, `${has ? ' has' : priceOf(x) > save.coins ? ' short' : ''}`, `<span>${'trait' in p ? p.trait : p.desc}</span>${has ? '<strong>보유</strong>' : priceTag(x)}`)
  }
  const renderList = () => {
    $('.rail').innerHTML = rail(kind, k => shot(forSale(k)[k === 'body' ? 1 : 0]))
    const all = forSale(kind), left = (list: string[]) => list.filter(x => !save.owned.includes(x)).length
    $('.plist').innerHTML = kind !== 'body' && kind !== 'weapon' ? all.map(show).join('') : (Object.keys(MOUNT_NAME) as Mount[]).map(m => {
      const list = all.filter(x => (kind === 'body' ? BODIES : WEAPONS)[x].mount === m)
      return list.length ? `<h3>${MOUNT_NAME[m]} <span class="num">${left(list) ? `${left(list)}개 남음` : '모두 샀어요'}</span></h3>${list.map(show).join('')}` : ''
    }).join('')
  }
  const build = (): Build => trial(at.draft, id, save.owned)
  const renderPart = () => {
    const p = PARTS[kind][id], b = build(), has = save.owned.includes(id), why = buyProblem(save, id), one = swap(at.draft, kind, id)
    // 조립하던 조합에서 이 부품 하나만 바꾼 것이면 차이를 보여 준다
    const same = !has && (['leg', 'body', 'weapon', 'support', 'support2'] as const).every(k => one[k] === b[k]), diff = same ? changes(at.draft, b) : ''
    const mount = kind === 'body' ? BODIES[id].mount : kind === 'weapon' ? WEAPONS[id].mount : null
    $('.stats').innerHTML = `<div class="grade g${gradeOf(id)}">${GRADES[gradeOf(id)]} · ${mount ? `${MOUNT_NAME[mount]} ` : ''}${KINDS.find(([k]) => k === kind)![1]}</div><h2>${p.name}</h2><p>${'trait' in p ? `<b>${p.trait}</b> · ` : ''}${p.desc}</p>${
      fired ? `<p class="fired">${fired}</p>` : `<div class="lines">${facts(kind, id).map(([k, v]) => line(k, v)).join('')}</div>${diff ? `<p>조립하던 유닛에 달면 ${diff}</p>` : ''}`}<button data-act="fire" ${b.weapon === 'aegis' ? 'disabled' : ''}>시험 사격</button>`
    $('.act').innerHTML = has ? `<p class="${bought === id ? 'up' : ''}">${bought === id ? '샀어요! 바로 조립할 수 있어요.' : '가지고 있는 부품이에요.'}</p><button class="go" data-act="wear">조립하러 가기</button>`
      : sure ? `<p>${p.name}, ${priceOf(id)} 크레딧에 살까요? 되팔 수는 없어요.</p><div class="ask"><button data-act="no">취소</button><button class="go" data-act="yes">구매</button></div>`
      : `${why ? `<p class="down">${why} 전투에서 이기면 벌 수 있어요.</p>` : ''}<button class="go" data-act="buy" ${why ? 'disabled' : ''}>${COIN}<span class="num">${priceOf(id)}</span> 구매</button>`
    $('.title').innerHTML = `${buildName(b)} · ${WEAPONS[b.weapon].name}`
  }
  const render = () => {
    $('.purse').innerHTML = coins(save.coins)
    $('.intro').textContent = !saved ? NOT_SAVED : preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.'; $('.intro').classList.toggle('warn', !saved)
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
    else if (d.act === 'base') return onBase()
    else if (d.act === 'wear') return onLab({ ...at, kind })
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
