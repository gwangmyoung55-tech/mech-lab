import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { MAPS, type MapId } from '../data/map.ts'
import { FIELDS, fieldOf, keyOf, LEVEL_IDS, LEVELS, MODE_IDS, MODES, RULE_IDS, RULES, seatsOf, type LevelId, type Match, type ModeId, type RuleId } from '../data/modes.ts'
import { LEGS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { PAINTS, paintsOf } from '../render/paint.ts'
import { createPreview } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import type { Sound } from '../sound.ts'
import { mountFullscreen } from './fullscreen.ts'
import { buildName, callNames, matchProblem, NOT_SAVED, roleOf } from './labels.ts'
import { mapIcon } from './mapIcon.ts'
import { coins } from './partInfo.ts'
import { mountVolume } from './volume.ts'

const TOTAL = STARTING_PARTS.length + UNLOCK_ORDER.length
const IDS = Object.keys(ENEMIES) as EnemyId[]
/** 채운 칸과 빈 칸의 너비. 로봇이 크게 보이도록 빈 칸은 좁힌다. */
const FULL = 2.1, EMPTY = 1

/** 첫 화면. 부대를 보고 싸울 상대를 골라 전투를 시작한다. */
export function mountHome(root: HTMLElement, save: Save, wasSaved: boolean, sound: Sound, onStart: (m: Match) => void, onChange: (s: Save) => boolean, onLab: (slot?: number) => void, onShop: () => void): () => void {
  const match = save.last, wide = save.deck.map(b => (b ? FULL : EMPTY)), total = wide.reduce((a, b) => a + b, 0)
  let saved = wasSaved, picking = false
  root.innerHTML = `<div class="screen home"><div class="stage"></div>
    <header><h1>메카 조립소</h1><span class="chip num">부품 ${save.owned.length} / ${TOTAL}</span><span class="intro"></span>${coins(save.coins)}<div class="vol"></div></header>
    <section class="view"></section>
    <section class="deck" aria-label="부대" style="grid-template-columns:${wide.map(w => `${w}fr`).join(' ')}">${save.deck.map((b, i) => {
      const r = b && assemble(b)
      return `<button class="slot" data-slot="${i}">${b && r?.ok
        ? `<span class="tag"><b>${buildName(b)}</b><span>${WEAPONS[b.weapon].name} · ${roleOf(b)}</span><span class="num">와트 ${r.stats.watt}</span></span>`
        : '<span class="plus" aria-hidden="true">+</span><span class="tag"><b>빈 칸</b><span>눌러서 조립</span></span>'}</button>`
    }).join('')}</section>
    <footer><button class="big blue" data-act="lab">조립</button><button class="big amber" data-act="shop">상점</button><button class="big foecard" data-act="match" aria-haspopup="dialog"></button><div class="start"></div></footer>
    <div class="veil" hidden><div class="sheet match" role="dialog" aria-label="전투 고르기"><h2>전투 고르기</h2><div class="pick"></div><div class="foes" aria-label="상대"></div><div class="hint"></div><div class="actions"><button class="go" data-act="done">확인</button></div></div></div></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))
  let before = 0
  const units = save.deck.flatMap((build, i) => { const at = (before + wide[i] / 2) / total; before += wide[i]; return build ? [{ at, build: build as Build }] : [] })
  preview?.line(units, total * 0.76)

  const renderMatch = () => {
    const { mode, level } = match, canFly = save.owned.some(id => LEGS[id]?.air)
    const seg = (label: string, key: string, items: [string, string, string][], on: string) => `<div class="seg" role="group" aria-label="${label}">${items.map(([id, name, title]) => `<button data-${key}="${id}" title="${title}" aria-pressed="${id === on}">${name}</button>`).join('')}</div>`
    $('.pick').innerHTML = seg('모드', 'mode', MODE_IDS.map(id => [id, MODES[id].name, MODES[id].desc]), mode) + seg('난이도', 'level', LEVEL_IDS.map(id => [id, LEVELS[id].name, LEVELS[id].desc]), level)
    const stars = (won: LevelId[]) => { const label = won.length ? `이긴 난이도: ${won.map(l => LEVELS[l].name).join(', ')}` : '아직 이긴 적 없음'; return `<span class="stars" title="${label}" aria-label="${label}">${LEVEL_IDS.map(l => (won.includes(l) ? '★' : '☆')).join('')}</span>` }
    const foes = IDS.map(id => `<button class="foe" data-foe="${id}" aria-pressed="${id === match.enemy}"><b>${ENEMIES[id].name}</b>${mode === 'siege' ? stars(save.stars[id]) : ''}<small>${ENEMIES[id].intro}</small></button>`).join('')
    const field = fieldOf(match), names = callNames(match)
    if (field) {
      const paints = paintsOf(field.sides), ffa = field.mode === 'ffa'
      const cards = FIELDS.filter(f => f.mode === field.mode).map(f => {
        const m = MAPS[f.map], n = f.sides.length
        return `<button class="mapcard" data-map="${f.map}" title="${m.desc}" aria-pressed="${f === field}"><img src="${mapIcon(f)}" alt=""><span><b>${m.name}</b><br><span class="num">${ffa ? `${n}명` : `${n / 2} 대 ${n / 2}`}</span><br>${stars(save.big[keyOf(f)] ?? [])}</span></button>`
      }).join('')
      const seat = (i: number) => i === 0 ? `<span class="seat" style="--c:${PAINTS[0].ui}">나</span>` : `<button class="seat" data-seat="${i - 1}" title="눌러서 다른 성격으로 바꿔요. ${ENEMIES[seatsOf(match)[i - 1]].intro}" style="--c:${PAINTS[paints[i]].ui}">${names[i]}</button>`
      const row = (label: string, on: (s: number) => boolean) => `<div class="seatrow"><span>${label}</span>${field.sides.map((s, i) => (on(s) ? seat(i) : '')).join('')}</div>`
      $('.foes').innerHTML = `${cards}<div class="seats">${ffa ? row('모두 적', () => true) : row('우리 팀', s => s === 0) + row('상대', s => s !== 0)}</div>`
      $('.hint').textContent = `${MODES[mode].desc} 이름을 누르면 성격이 바뀌어요.${ffa ? '' : ' 난이도는 상대에게만 붙어요.'} ${MAPS[field.map].desc}`
    } else if (mode === 'survival') {
      $('.foes').innerHTML = `<div class="bests"><b>막아 낸 최고 기록</b>${LEVEL_IDS.map(id => `<span class="num">${LEVELS[id].name} <b>${save.best[id] ? `${save.best[id]}번` : '–'}</b></span>`).join('')}</div>`
      $('.hint').textContent = `${MODES.survival.desc} ${LEVELS[level].name}에서는 공격 규모가 ${LEVELS[level].siege * 100}%예요.`
    } else if (mode === 'special') {
      $('.foes').innerHTML = `<div class="rules">${RULE_IDS.map(id => {
        const locked = !!RULES[id].rules.airOnly && !canFly
        return `<button data-rule="${id}" title="${locked ? '상점에서 비행 다리를 사면 열려요.' : RULES[id].desc}" aria-pressed="${id === match.rule}" ${locked ? 'disabled' : ''}>${locked ? '🔒 ' : save.rules.includes(id) ? '★ ' : ''}${RULES[id].name}</button>`
      }).join('')}</div><div class="foes">${foes}</div>`
      $('.hint').textContent = `${RULES[match.rule].desc}${canFly ? '' : ' 공중전은 상점에서 비행 다리를 사면 열려요.'}`
    } else { $('.foes').innerHTML = foes; $('.hint').textContent = LEVELS[level].desc }
    $('.foes').classList.toggle('stack', mode === 'special'); $('.foes').classList.toggle('fields', !!field)
    const [name, more] = mode === 'survival' ? [`버티기 · ${LEVELS[level].name}`, save.best[level] ? `최고 기록 ${save.best[level]}번` : '몰려오는 공격을 막아 내요']
      : field ? [`${MODES[mode].name} · ${LEVELS[level].name}`, `${MAPS[field.map].name} · ${mode === 'team' ? `동료 ${names.filter((_, i) => i && !field.sides[i]).join(', ')}` : names.length > 4 ? `상대 ${names.length - 1}명` : names.slice(1).join(', ')}`]
      : [`${ENEMIES[match.enemy].name} · ${LEVELS[level].name}`, mode === 'special' ? `특별 규칙 · ${RULES[match.rule].name}` : ENEMIES[match.enemy].intro]
    $('.foecard').innerHTML = `<span><b>${name}</b>${mode === 'siege' ? stars(save.stars[match.enemy]) : field ? stars(save.big[keyOf(field)] ?? []) : ''}</span><small>${more}</small><em>바꾸기</em>`
    const why = matchProblem(save.deck, match)
    $('.start').innerHTML = `${why ? `<p>${why}</p>` : ''}<button class="go" data-act="start" ${why ? 'disabled' : ''}>전투 시작</button>`
    $('.intro').textContent = saved ? (preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.') : NOT_SAVED
    $('.intro').classList.toggle('warn', !saved)
  }
  const pick = (on: boolean) => {
    picking = on; $('.veil').hidden = !on
    for (const q of ['header', '.deck', 'footer']) $(q).inert = on
    $(on ? '[data-act=done]' : '.foecard').focus()
  }
  const click = (e: MouseEvent) => {
    if ((e.target as HTMLElement).classList.contains('veil')) return pick(false)
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset, focus = Object.entries(d)[0]
    if (!focus) return
    if (d.act !== 'start') sound.play('select')
    if (d.slot) return onLab(Number(d.slot))
    if (d.act === 'lab') return onLab()
    if (d.act === 'shop') return onShop()
    if (d.act === 'start') return onStart({ ...match })
    if (d.act === 'match') return pick(true)
    if (d.act === 'done') return pick(false)
    if (d.foe) match.enemy = d.foe as EnemyId
    else if (d.mode) match.mode = d.mode as ModeId
    else if (d.map) match.map = d.map as MapId
    else if (d.seat) { const seats = seatsOf(match), i = Number(d.seat); seats[i] = IDS[(IDS.indexOf(seats[i]) + 1) % IDS.length]; match.seats = seats }
    else if (d.rule) match.rule = d.rule as RuleId
    else if (d.level) match.level = d.level as LevelId
    saved = onChange(save); renderMatch()
    root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus()
  }
  const key = (e: KeyboardEvent) => { if (picking && e.key === 'Escape') pick(false) }
  root.addEventListener('click', click); addEventListener('keydown', key)
  renderMatch()
  return () => { root.removeEventListener('click', click); removeEventListener('keydown', key); preview?.dispose(); root.innerHTML = '' }
}
