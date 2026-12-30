import { BODIES, MOUNT_NAME, PARTS, WEAPONS, type Mount, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import type { Build } from '../sim/assembly.ts'
import type { Sound } from '../sound.ts'
import { problem, swap, withRo } from './compare.ts'
import { tabs } from './baseLab.ts'
import { mountFullscreen } from './fullscreen.ts'
import { buildName, NOT_SAVED, roleOf } from './labels.ts'
import { card, coins, facts, firedText, loadChip, notes, priceTag, rail, statLines, versus } from './partInfo.ts'
import { mountVolume } from './volume.ts'

/** 상점에 다녀와도 이어서 조립할 수 있게 기억하는 자리 */
export type LabAt = { slot: number; kind: PartKind; draft: Partial<Build> }

/** 조립 화면. 부품을 누르면 바꾼 모습과 차이를 보여 주고, 장착을 눌러야 달린다. */
export function mountLab(root: HTMLElement, save: Save, wasSaved: boolean, sound: Sound, onChange: (s: Save) => boolean, onHome: () => void, onShop: (at: LabAt, id?: string) => void, onBase: () => void, at: LabAt): () => void {
  let { slot, kind } = at, draft: Partial<Build> = { ...at.draft }, look = '', fired = '', saved = wasSaved
  root.innerHTML = `<div class="screen lab"><div class="stage"></div>
    <header><button class="back" data-act="home">격납고</button><h1></h1><span class="intro"></span><span class="chip num load"></span>${coins(save.coins)}<div class="vol"></div></header>
    <div class="side">${tabs('unit')}<div class="rail" role="tablist" aria-label="부품 종류"></div><button data-act="fire">시험 사격</button><button data-act="clear">칸 비우기</button></div>
    <section class="view"><button class="turn" data-act="prev" aria-label="앞 칸">‹</button><button class="turn" data-act="next" aria-label="다음 칸">›</button></section>
    <section class="stats num" aria-label="능력치"></section>
    <section class="parts" aria-label="부품"><div class="plist"></div><div class="act"></div></section></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (k: PartKind, id: string | undefined) => { const src = id && preview?.snap({ [k]: id }); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))

  const worn = (id: string): boolean => draft[kind] === id || (kind === 'support' && draft.support2 === id)
  /** 고른 부품으로 바꾼 조합. 고른 것이 없거나 이미 단 부품이면 null */
  const next = (): Partial<Build> | null => (look && !worn(look) ? swap(draft, kind, look) : null)
  const renderParts = () => {
    $('.rail').innerHTML = rail(kind, k => shot(k, draft[k]))
    const need = kind === 'body' ? WEAPONS[draft.weapon ?? '']?.mount : kind === 'weapon' ? BODIES[draft.body ?? '']?.mount : undefined
    const mountOf = (id: string): Mount => (kind === 'body' ? BODIES : WEAPONS)[id].mount
    const show = (id: string) => {
      const locked = !save.owned.includes(id), clash = (kind === 'body' || kind === 'weapon') && !!need && mountOf(id) !== need, [name, value] = facts(kind, id)[0]
      return card(id, PARTS[kind][id].name, shot(kind, id), look ? look === id : worn(id), `${locked ? ' locked' : ''}${clash ? ' clash' : ''}${worn(id) ? ' worn' : ''}`,
        `${worn(id) ? '<strong>장착 중</strong>' : locked ? priceTag(id) : clash ? '<span class="down">안 맞음</span>' : '<span>보유</span>'}<span>${name} ${value}</span>`)
    }
    const all = Object.keys(PARTS[kind])
    // 몸통과 무기는 종류가 많아 형태별로 묶는다. 고른 짝에 맞는 묶음이 맨 위에 온다.
    const mounts = (Object.keys(MOUNT_NAME) as Mount[]).sort((a, b) => Number(b === need) - Number(a === need))
    $('.plist').innerHTML = kind !== 'weapon' && kind !== 'body' ? all.map(show).join('') : mounts.map(m => {
      const list = all.filter(id => mountOf(id) === m)
      return `<h3>${MOUNT_NAME[m]} <span class="num">${list.filter(id => save.owned.includes(id)).length}/${list.length}</span></h3>${list.map(show).join('')}`
    }).join('')
  }
  const renderStats = () => {
    const to = next(), d = to ?? draft, bad = problem(d), id = look || draft[kind], p = id ? PARTS[kind][id] : null
    const lost = to && draft.support2 && !to.support2 ? `<p class="down">둘째 보조 부품(${PARTS.support[draft.support2].name})이 빠져요.</p>` : ''
    const what = p ? `<p><b>${p.name}</b> · ${'trait' in p ? p.trait : p.desc}</p>${bad && id ? `<p>${facts(kind, id).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>` : ''}` : ''
    $('.stats').innerHTML = fired ? `<p class="fired">${fired}</p>`
      : (bad ? `<p class="${d.leg && d.body && d.weapon ? 'down' : ''}">${to ? `${withRo(PARTS[kind][look].name)} 바꾸면 ` : ''}${bad}</p>` : to ? versus(draft, to, draft[kind] ? PARTS[kind][draft[kind]!].name : '없음', PARTS[kind][look].name) : statLines(d)) + what + lost + (to && kind === 'support' && to.support2 ? '<p>장사는 보조 부품을 둘 달아요.</p>' : '') + notes(d, to ? draft : undefined)
    const locked = !!look && !save.owned.includes(look), off = !!look && worn(look) && kind === 'support'
    $('.act').innerHTML = locked ? `<button class="go" data-act="shop">상점에서 보기 ${priceTag(look)}</button>` : `<button class="go" data-act="wear" ${to || off ? '' : 'disabled'}>${off ? '떼기' : look && worn(look) ? '장착 중' : '장착'}</button>`
    $('.load').innerHTML = loadChip(d)
    $('h1').innerHTML = `${slot + 1}번 칸 <small>${problem(d) === null ? `${buildName(d as Build)} · ${WEAPONS[d.weapon!].name} · ${roleOf(d as Build)}` : '조립 중'}</small>`
    $('.intro').textContent = !saved ? NOT_SAVED : preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.'
    $('.intro').classList.toggle('warn', !saved);
    ($('[data-act=fire]') as HTMLButtonElement).disabled = bad !== null || d.weapon === 'aegis';
    ($('[data-act=clear]') as HTMLButtonElement).disabled = !save.deck[slot] && !Object.keys(draft).length
  }
  const render = () => { renderParts(); renderStats(); preview?.show(next() ?? draft) }
  const calm = () => { fired = ''; preview?.stop() }
  const select = (i: number) => { slot = i; draft = { ...save.deck[i] }; look = ''; calm() }

  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset, focus = Object.entries(d)[0]
    if (!focus) return
    if (d.act !== 'wear' && d.act !== 'fire') sound.play('select')
    if (d.act === 'home') return onHome()
    if (d.tab) return d.tab === 'base' ? onBase() : undefined
    if (d.act === 'shop') return onShop({ slot, kind, draft }, look)
    if (d.kind) { kind = d.kind as PartKind; look = ''; calm(); $('.plist').scrollTop = 0 }
    else if (d.part) { look = d.part; calm() }
    else if (d.act === 'wear') {
      draft = swap(draft, kind, look); look = ''; calm()
      sound.play('equip')
      if (problem(draft) === null) { save.deck[slot] = { ...draft } as Build; saved = onChange(save) }
    } else if (d.act === 'prev' || d.act === 'next') select((slot + (d.act === 'next' ? 1 : save.deck.length - 1)) % save.deck.length)
    else if (d.act === 'clear') { save.deck[slot] = null; select(slot); saved = onChange(save) }
    else if (d.act === 'fire') {
      const build = { ...(next() ?? draft) } as Build, done = () => { fired = firedText(build); renderStats() }
      if (preview) { fired = '표적을 쏘고 있어요…'; preview.fire(build, done); renderStats() } else done()
      return
    }
    render()
    root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus({ preventScroll: true })
  }
  root.addEventListener('click', click)
  render()
  return () => { root.removeEventListener('click', click); preview?.dispose(); root.innerHTML = '' }
}
