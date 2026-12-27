import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { MAPS, type MapId } from '../data/map.ts'
import { FIELDS, fieldOf, keyOf, LEVEL_IDS, LEVELS, MODE_IDS, MODES, RULE_IDS, RULES, seatsOf, type LevelId, type Match, type ModeId, type RuleId } from '../data/modes.ts'
import { BODIES, LEGS, MOUNT_NAME, PARTS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS, type Mount, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { PAINTS, paintsOf } from '../render/paint.ts'
import { createPreview } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { priceOf } from '../shop.ts'
import type { Sound } from '../sound.ts'
import { problem, swap, withRo } from './compare.ts'
import { buildName, callNames, matchProblem, NOT_SAVED, roleOf } from './labels.ts'
import { facts, firedText, loadRow, statRows } from './partInfo.ts'
import { mountFullscreen } from './fullscreen.ts'
import { mapIcon } from './mapIcon.ts'
import { mountVolume } from './volume.ts'

const KINDS: [PartKind, string][] = [['leg', '다리'], ['body', '몸통'], ['weapon', '무기'], ['support', '보조']]
const TOTAL = STARTING_PARTS.length + UNLOCK_ORDER.length
const IDS = Object.keys(ENEMIES) as EnemyId[]

/** 상점에 다녀와도 이어서 조립할 수 있게 기억하는 자리 */
export type LabAt = { slot: number; kind: PartKind; draft: Partial<Build> }

export function mountLab(root: HTMLElement, save: Save, saved: boolean, sound: Sound, onStart: (m: Match) => void, onChange: (s: Save) => boolean, onShop: (at: LabAt, id?: string) => void, at?: LabAt): () => void {
  let slot = at?.slot ?? Math.max(0, save.deck.findIndex(b => b !== null)), kind: PartKind = at?.kind ?? 'leg'
  const match = save.last
  let draft: Partial<Build> = { ...(at?.draft ?? save.deck[slot]) }, fired = ''
  root.innerHTML = `<div class="lab"><div class="stage"></div>
    <header><h1>메카 조립소</h1><span class="intro"></span><span class="num"></span><button class="toshop" data-act="shop"></button><div class="vol"></div></header>
    <section class="parts" aria-label="부품"><div class="tabs" role="tablist"></div><div class="plist"></div></section>
    <section class="view"><div class="title"></div><div class="note" role="status"></div></section>
    <section class="stats num" aria-label="능력치"></section>
    <footer><div class="deck" aria-label="덱"></div><div class="match"><div class="pick"></div><div class="foes" aria-label="상대"></div><div class="hint"></div></div><div class="start"></div></footer></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (b: Partial<Build>) => { const src = preview?.snap(b); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))
  $('header .num').textContent = `부품 ${save.owned.length} / ${TOTAL}`
  $('.toshop').innerHTML = `상점 <b class="num">크레딧 ${save.coins}</b>`

  const worn = (id: string): boolean => draft[kind] === id || (kind === 'support' && draft.support2 === id)
  const renderParts = () => {
    $('.tabs').innerHTML = KINDS.map(([k, n]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}">${n}</button>`).join('')
    const need = kind === 'body' ? WEAPONS[draft.weapon ?? '']?.mount : kind === 'weapon' ? BODIES[draft.body ?? '']?.mount : undefined
    const card = ([id, p]: [string, (typeof PARTS)[PartKind][string]]) => {
      const locked = !save.owned.includes(id), mount = kind === 'body' ? BODIES[id].mount : kind === 'weapon' ? WEAPONS[id].mount : null
      const clash = !!mount && !!need && mount !== need
      const tag = [mount && MOUNT_NAME[mount], `와트 ${p.watt}`].filter(Boolean).join(' · ')
      return `<button class="part${clash ? ' clash' : ''}${locked ? ' locked' : ''}" data-part="${id}" aria-pressed="${worn(id)}">
        <span class="pic">${shot({ [kind]: id })}</span><b>${locked ? '🔒 ' : ''}${p.name}</b><i>${tag}</i>${'trait' in p ? `<strong>${p.trait}</strong>` : ''}<small>${'trait' in p ? '' : `${p.desc}<br>`}${locked ? `상점에서 <b class="price">${priceOf(id)} 크레딧</b>` : facts(kind, id)}</small></button>`
    }
    const all = Object.entries(PARTS[kind])
    // 몸통과 무기는 종류가 많아 형태별로 묶는다. 고른 짝에 맞는 묶음이 맨 위에 온다.
    const mountOf = (id: string): Mount => (kind === 'body' ? BODIES : WEAPONS)[id].mount, mounts = (Object.keys(MOUNT_NAME) as Mount[]).sort((a, b) => Number(b === need) - Number(a === need))
    $('.plist').innerHTML = kind !== 'weapon' && kind !== 'body' ? all.map(card).join('') : mounts.map(m => {
      const list = all.filter(([id]) => mountOf(id) === m)
      return `<h3>${MOUNT_NAME[m]} <span class="num">${list.filter(([id]) => save.owned.includes(id)).length}/${list.length}</span></h3>${list.map(card).join('')}`
    }).join('')
  }
  /** hover가 있으면 그 부품으로 바꿨을 때의 모습과 차이를 보여 준다. */
  const renderStats = (hover?: string) => {
    const next = hover && !worn(hover) ? swap(draft, kind, hover) : null, d = next ?? draft
    const bad = problem(d)
    let html = next ? `<p class="trying"><b>${withRo(PARTS[kind][hover!].name)}</b> 바꾸면</p>${kind === 'support' && next.support2 ? '<p>장사는 보조 부품을 둘 달아요.</p>' : ''}${draft.support2 && !next.support2 ? `<p class="down">둘째 보조 부품(${PARTS.support[draft.support2].name})이 빠져요.</p>` : ''}` : ''
    html += loadRow(d)
    const rows = bad === null ? statRows(draft, d, !!next) : ''
    if (rows) html += rows
    else if (next) html += `<p class="down">${bad}</p>`
    const el = $('.stats')
    el.classList.toggle('cmp', !!next)
    el.innerHTML = `${html}${fired && !next ? `<p class="fired">${fired}</p>` : ''}<button data-act="fire" ${problem(draft) === null && draft.weapon !== 'aegis' ? '' : 'disabled'}>시험 사격</button><button data-act="clear" style="margin-top:0" ${save.deck[slot] || Object.keys(draft).length ? '' : 'disabled'}>이 칸 비우기</button>`
  }
  const renderMatch = () => {
    const { mode, level } = match, canFly = save.owned.some(id => LEGS[id]?.air)
    const seg = (label: string, key: string, items: [string, string, string][], on: string) => `<div class="seg" role="group" aria-label="${label}">${items.map(([id, name, title]) => `<button data-${key}="${id}" title="${title}" aria-pressed="${id === on}">${name}</button>`).join('')}</div>`
    $('.pick').innerHTML = seg('모드', 'mode', MODE_IDS.map(id => [id, MODES[id].name, MODES[id].desc]), mode) + seg('난이도', 'level', LEVEL_IDS.map(id => [id, LEVELS[id].name, LEVELS[id].desc]), level)
    const foes = IDS.map(id => {
      const won = save.stars[id], label = won.length ? `이긴 난이도: ${won.map(l => LEVELS[l].name).join(', ')}` : '아직 이긴 적 없음'
      const more = mode === 'siege' ? `<span class="stars" title="${label}" aria-label="${label}">${LEVEL_IDS.map(l => (won.includes(l) ? '★' : '☆')).join('')}</span><small>${ENEMIES[id].intro}</small>` : ''
      return `<button class="foe" data-foe="${id}" title="${ENEMIES[id].intro}" aria-pressed="${id === match.enemy}"><b>${ENEMIES[id].name}</b>${more}</button>`
    }).join('')
    const field = fieldOf(match), stars = (won: LevelId[]) => LEVEL_IDS.map(l => (won.includes(l) ? '★' : '☆')).join('')
    if (field) {
      const names = callNames(match), paints = paintsOf(field.sides), ffa = field.mode === 'ffa'
      const cards = FIELDS.filter(f => f.mode === field.mode).map(f => {
        const m = MAPS[f.map], won = save.big[keyOf(f)] ?? [], n = f.sides.length
        return `<button class="mapcard" data-map="${f.map}" title="${m.desc}" aria-pressed="${f === field}"><img src="${mapIcon(f)}" alt=""><span><b>${m.name}</b> <span class="num">${ffa ? `${n}명` : `${n / 2} 대 ${n / 2}`}</span><br><span class="stars" title="${won.length ? `이긴 난이도: ${won.map(l => LEVELS[l].name).join(', ')}` : '아직 이긴 적 없음'}">${stars(won)}</span></span></button>`
      }).join('')
      const seat = (i: number) => i === 0 ? `<span class="seat" style="--c:${PAINTS[0].ui}">나</span>` : `<button class="seat" data-seat="${i - 1}" title="눌러서 다른 성격으로 바꿔요. ${ENEMIES[seatsOf(match)[i - 1]].intro}" style="--c:${PAINTS[paints[i]].ui}">${names[i]}</button>`
      const row = (label: string, pick: (s: number) => boolean) => `<div class="seatrow"><span>${label}</span>${field.sides.map((s, i) => (pick(s) ? seat(i) : '')).join('')}</div>`
      $('.foes').innerHTML = `${cards}<div class="seats">${ffa ? row('모두 적', () => true) : row('우리 팀', s => s === 0) + row('상대', s => s !== 0)}</div>`
      $('.hint').textContent = `${MODES[mode].desc} 이름을 누르면 성격이 바뀌어요.${mode === 'team' ? ` 난이도는 상대에게만 붙어요.` : ''}`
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
    $('.foes').classList.toggle('stack', mode === 'special')
  }
  const renderDeck = () => {
    $('.deck').innerHTML = save.deck.map((b, i) => {
      const r = b && assemble(b)
      return `<button class="slot" data-slot="${i}" aria-pressed="${i === slot}">${b && r?.ok
        ? `<span class="num">${i + 1} · ${roleOf(b)}</span><span class="pic">${shot(b)}</span><b>${buildName(b)}</b><span>${WEAPONS[b.weapon].name}</span><span class="num">와트 ${r.stats.watt}</span>`
        : `<span>${i + 1}</span><span class="pic none">+</span><b>빈 칸</b><span>눌러서 조립</span>`}</button>`
    }).join('')
    renderMatch()
    const why = matchProblem(save.deck, match)
    $('.start').innerHTML = `<button class="go" data-act="start" ${why ? 'disabled' : ''}>전투 시작<small>${match.mode === 'survival' || fieldOf(match) ? MODES[match.mode].name : ENEMIES[match.enemy].name} · ${LEVELS[match.level].name}</small></button>${why ?? ''}`
  }
  const renderStage = () => {
    const bad = problem(draft), note = $('.note')
    $('.title').innerHTML = bad ? '' : `${buildName(draft as Build)} · ${WEAPONS[draft.weapon!].name}<em>${roleOf(draft as Build)}</em>`
    note.textContent = bad ?? (preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.')
    note.classList.toggle('bad', !!bad && !!draft.leg && !!draft.body && !!draft.weapon)
    preview?.show(draft)
  }
  const renderIntro = () => {
    $('.intro').textContent = saved ? '부품을 골라 부대를 만들고, 상대 기지를 부수세요.' : NOT_SAVED
    $('.intro').classList.toggle('warn', !saved)
  }
  const render = () => { renderIntro(); renderParts(); renderStats(); renderDeck(); renderStage() }
  const select = (i: number) => { slot = i; draft = { ...save.deck[i] }; fired = ''; preview?.stop() }

  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    if (d.kind || d.slot || d.foe || d.map || d.seat || d.act === 'clear') sound.play('select')
    if (d.kind) kind = d.kind as PartKind
    else if (d.part && !save.owned.includes(d.part)) { onShop({ slot, kind, draft }, d.part); return }
    else if (d.act === 'shop') { onShop({ slot, kind, draft }); return }
    else if (d.part) {
      draft = swap(draft, kind, d.part)
      fired = ''
      sound.play('equip')
      if (problem(draft) === null) { save.deck[slot] = { ...draft } as Build; saved = onChange(save) }
    } else if (d.slot) select(Number(d.slot))
    else if (d.foe) { match.enemy = d.foe as EnemyId; saved = onChange(save) }
    else if (d.mode) { match.mode = d.mode as ModeId; saved = onChange(save) }
    else if (d.map) { match.map = d.map as MapId; saved = onChange(save) }
    else if (d.seat) { const seats = seatsOf(match), i = Number(d.seat); seats[i] = IDS[(IDS.indexOf(seats[i]) + 1) % IDS.length]; match.seats = seats; saved = onChange(save) }
    else if (d.rule) { match.rule = d.rule as RuleId; saved = onChange(save) }
    else if (d.level) { match.level = d.level as LevelId; saved = onChange(save) }
    else if (d.act === 'clear') { save.deck[slot] = null; select(slot); saved = onChange(save) }
    else if (d.act === 'fire') {
      const shot = { ...draft } as Build, done = () => { fired = firedText(shot); renderStats() }
      if (preview) { fired = '표적을 쏘고 있어요…'; preview.fire(shot, done) } else done()
    } else if (d.act === 'start') { onStart({ ...match }); return }
    const focus = Object.entries(d)[0]
    render()
    if (focus) root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus()
  }
  const hover = (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('.part')?.dataset.part ?? ''
    if (id !== over) { over = id; renderStats(id) }
  }
  let over = ''
  const leave = () => { if (over) { over = ''; renderStats() } }
  const list = $('.plist')
  list.addEventListener('pointerover', hover); list.addEventListener('focusin', hover)
  list.addEventListener('pointerleave', leave); list.addEventListener('focusout', leave)
  root.addEventListener('click', click)
  render()
  return () => { root.removeEventListener('click', click); preview?.dispose(); root.innerHTML = '' }
}
