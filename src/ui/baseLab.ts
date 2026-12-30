import { BASE_KINDS, BASE_PARTS, baseStats, type BaseBuild, type BaseKind } from '../data/baseParts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { buy, buyProblem, has, priceOf } from '../shop.ts'
import { BASE_HP, WATT_MAX, WATT_RATE, BASE_SIGHT } from '../sim/world.ts'
import type { Sound } from '../sound.ts'
import { mountFullscreen } from './fullscreen.ts'
import { NOT_SAVED } from './labels.ts'
import { card, COIN, coins, line, priceTag } from './partInfo.ts'
import { mountVolume } from './volume.ts'

/** 조립 화면 위쪽의 유닛과 기지 갈아타기 */
export const tabs = (now: 'unit' | 'base'): string =>
  `<div class="tabs" role="tablist" aria-label="조립할 것">${([['unit', '유닛'], ['base', '기지']] as const).map(([k, name]) => `<button role="tab" data-tab="${k}" aria-selected="${k === now}">${name}</button>`).join('')}</div>`

const n = (v: number): string => String(Math.round(v * 10) / 10)
type Row = { name: string; text: string; /** 클수록 좋은 값. 글만 다르면 null */ worth: number | null }
/** 기지의 능력치 */
function rows(b: BaseBuild): Row[] {
  const s = baseStats(b), { gun } = s, aim = gun.ground && gun.air ? '지상·공중' : '지상만'
  const hits = gun.airAttack ? `지상 ${gun.attack} · 공중 ${gun.airAttack}` : n(gun.attack)
  const row = (name: string, text: string, worth: number | null): Row => ({ name, text, worth })
  return [
    row('체력', String(Math.ceil(BASE_HP * s.hp - 1e-6)), s.hp), row('와트', `${n(WATT_RATE * s.watt)}/초`, s.watt), row('와트 저장', n(WATT_MAX + s.store), s.store), row('유닛 수', s.cap ? `+${s.cap}기` : '기본', s.cap),
    row('이동', !s.fly ? '못 움직임' : s.way === 'leap' ? `${s.far}칸 도약 · ${s.rest}초 쉼` : `${s.way === 'roll' ? '땅에서 ' : ''}속도 ${n(1.5 * s.speed)} · ${s.rest}초 쉼`, null), row('시야', `${n(BASE_SIGHT * s.sight)}칸`, s.sight),
    row('포 공격', `${hits} · ${gun.interval}초마다`, null), row('포 사거리', `${gun.minRange ? `${gun.minRange}–` : ''}${n(gun.range)}칸 · ${aim}`, null),
  ]
}

/** 기지 조립 화면. 가진 부품은 달고, 없는 부품은 여기서 바로 산다. */
export function mountBaseLab(root: HTMLElement, start: Save, wasSaved: boolean, sound: Sound, onChange: (s: Save) => boolean, onHome: () => void, onUnits: () => void): () => void {
  let save = start, saved = wasSaved, kind: BaseKind = 'hull', look = '', sure = false, playing = '', bought = ''
  root.innerHTML = `<div class="screen lab keep"><div class="stage"></div>
    <header><button class="back" data-act="home">격납고</button><h1>내 기지</h1><span class="intro"></span><span class="purse"></span><div class="vol"></div></header>
    <div class="side">${tabs('base')}<div class="rail" role="tablist" aria-label="기지 부품 종류"></div><button data-act="fly">변신 보기</button><button data-act="fire">쏘기 보기</button></div>
    <section class="view"></section>
    <section class="stats num" aria-label="기지 능력치"></section>
    <section class="parts" aria-label="기지 부품"><div class="plist"></div><div class="act"></div></section></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (id: string) => { const src = preview?.snapBase(id); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))
  /** 고른 부품으로 바꾼 기지 */
  const next = (): BaseBuild => (look ? { ...save.base, [kind]: look } : save.base)

  const render = () => {
    const now = save.base, to = next(), id = look || now[kind], p = BASE_PARTS[kind][id], worn = now[kind] === id, own = has(save, id)
    $('.purse').innerHTML = coins(save.coins)
    $('.intro').textContent = !saved ? NOT_SAVED : preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.'; $('.intro').classList.toggle('warn', !saved)
    $('.rail').innerHTML = BASE_KINDS.map(([k, name]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}"><span class="pic">${shot(now[k])}</span>${name}</button>`).join('')
    const top = $('.plist').scrollTop
    $('.plist').innerHTML = Object.entries(BASE_PARTS[kind]).map(([x, q]) => card(x, q.name, shot(x), x === id, `${has(save, x) ? '' : ' locked'}${now[kind] === x ? ' worn' : ''}`,
      `${now[kind] === x ? '<strong>장착 중</strong>' : has(save, x) ? '<span>보유</span>' : priceTag(x)}<span>${q.trait}</span>`)).join('')
    $('.plist').scrollTop = top
    const before = rows(now), after = rows(to)
    const diff = after.flatMap((r, i) => (r.text === before[i].text ? [] : [{ was: before[i], now: r, cls: r.worth === null ? '' : r.worth > before[i].worth! ? 'up' : 'down' }]))
    const side = (title: string, list: string[]) => `<div><h3>${title}</h3><div class="lines">${list.join('')}</div></div>`
    $('.stats').innerHTML = playing ? `<p class="fired">${playing}</p>` : `${worn ? `<div class="lines two">${after.map(r => line(r.name, r.text)).join('')}</div>`
      : diff.length ? `<div class="versus">${side(`지금 · ${BASE_PARTS[kind][now[kind]].name}`, diff.map(d => line(d.was.name, d.was.text)))}${side(`바꾸면 · ${p.name}`, diff.map(d => line(d.now.name, d.now.text, d.cls)))}</div>` : ''}<p><b>${p.name}</b> · ${p.trait}</p><p>${p.desc}</p>`
    const why = own ? null : buyProblem(save, id)
    $('.act').innerHTML = own ? `${bought === id ? '<p class="up">샀어요! 바로 달 수 있어요.</p>' : ''}<button class="go" data-act="wear" ${worn ? 'disabled' : ''}>${worn ? '장착 중' : '장착'}</button>`
      : sure ? `<p>${p.name}, ${priceOf(id)} 크레딧에 살까요? 되팔 수는 없어요.</p><div class="ask"><button data-act="no">취소</button><button class="go" data-act="yes">구매</button></div>`
      : `${why ? `<p class="down">${why} 전투에서 이기면 벌 수 있어요.</p>` : ''}<button class="go" data-act="buy" ${why ? 'disabled' : ''}>${COIN}<span class="num">${priceOf(id)}</span> 구매</button>`;
    $('[data-act=fly]').textContent = { fly: '변신 보기', roll: '구르기 보기', leap: '도약 보기' }[baseStats(to).way];
    ($('[data-act=fly]') as HTMLButtonElement).disabled = !preview || !baseStats(to).fly;
    ($('[data-act=fire]') as HTMLButtonElement).disabled = !preview
    preview?.fort(to)
  }
  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    let focus = Object.entries(d)[0]
    if (!focus) return
    const calm = () => { playing = ''; sure = false; preview?.stop() }
    if (d.act !== 'wear' && d.act !== 'yes' && d.act !== 'fire') sound.play('select')
    if (d.act === 'home') return onHome()
    if (d.tab) return d.tab === 'unit' ? onUnits() : undefined
    if (d.kind) { kind = d.kind as BaseKind; look = ''; calm(); $('.plist').scrollTop = 0 }
    else if (d.part) { look = d.part; calm() }
    else if (d.act === 'wear') { save = { ...save, base: next() }; saved = onChange(save); look = ''; bought = ''; calm(); sound.play('equip'); focus = ['kind', kind] }
    else if (d.act === 'buy') { sure = true; focus = ['act', 'yes'] }
    else if (d.act === 'no') { sure = false; focus = ['act', 'buy'] }
    else if (d.act === 'yes') {
      const got = buy(save, look)
      if (got) { save = got; saved = onChange(got); bought = look; sound.play('buy') }
      sure = false; focus = ['act', 'wear']
    } else if (d.act === 'fly' || d.act === 'fire') {
      playing = d.act === 'fly' ? { fly: '요새가 날개를 펴고 날아올라요.', roll: '궤도를 돌려 땅을 굴러가요.', leap: '다리를 뻗어 훌쩍 뛰었다가 내리찍어요.' }[baseStats(next()).way] : '표적을 쏘고 있어요…'
      preview?.act(d.act, () => { playing = ''; render() })
    } else return
    render()
    root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus({ preventScroll: true })
  }
  root.addEventListener('click', click)
  render()
  return () => { root.removeEventListener('click', click); preview?.dispose(); root.innerHTML = '' }
}
