import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { LEVEL_IDS, LEVELS, MODE_IDS, MODES, RULE_IDS, RULES, type LevelId, type Match, type ModeId, type RuleId } from '../data/modes.ts'
import { BODIES, LEGS, MOUNT_NAME, PARTS, STARTING_PARTS, TRAITS, UNLOCK_ORDER, WEAPONS, type Mount, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { testFire, type Fired } from '../sim/testfire.ts'
import type { Sound } from '../sound.ts'
import { bodyNote, compare, problem, swap, targetChange, weightOf, withRo } from './compare.ts'
import { buildName, matchProblem, NOT_SAVED, roleOf } from './labels.ts'
import { mountFullscreen } from './fullscreen.ts'
import { mountVolume } from './volume.ts'

const KINDS: [PartKind, string][] = [['leg', '다리'], ['body', '몸통'], ['weapon', '무기'], ['support', '보조']]
const TOTAL = STARTING_PARTS.length + UNLOCK_ORDER.length
const IDS = Object.keys(ENEMIES) as EnemyId[]

function facts(kind: PartKind, id: string): string {
  if (kind === 'leg') { const p = LEGS[id]; return `하중 ${p.load} · 속도 ${p.speed} · 체력 ${p.hp} · 방어 ${p.armor}${p.attackBonus ? ` · 공격 +${Math.round(p.attackBonus * 100)}%` : ''}${p.air ? ' · 공중' : ''}` }
  if (kind === 'body') { const p = BODIES[id]; return `무게 ${p.weight} · 체력 ${p.hp} · 시야 ${p.sight} · 방어 ${p.armor}` }
  if (kind === 'support') return `무게 ${PARTS.support[id].weight}`
  const p = WEAPONS[id], aim = p.hitsGround && p.hitsAir ? '지상·공중' : p.hitsAir ? '공중만' : '지상만'
  if (id === 'aegis') return `무게 ${p.weight} · 보호막 ${TRAITS.ward} · ${TRAITS.wardTime}초 · 간격 ${p.interval}초 · 둘레 ${p.range}칸`
  return `무게 ${p.weight} · 공격 ${p.attack}${p.salvo ? `×${p.salvo}` : ''} · 간격 ${p.interval}${p.fastest ? `→${p.fastest}` : ''}초 · 사거리 ${p.minRange ? `${p.minRange}–` : ''}${p.range} · ${aim}`
}

export function mountLab(root: HTMLElement, save: Save, saved: boolean, sound: Sound, onStart: (m: Match) => void, onChange: (s: Save) => boolean): () => void {
  let slot = Math.max(0, save.deck.findIndex(b => b !== null)), kind: PartKind = 'leg'
  const match = save.last
  let draft: Partial<Build> = { ...save.deck[slot] }, fired = ''
  root.innerHTML = `<div class="lab"><div class="stage"></div>
    <header><h1>메카 조립소</h1><span class="intro"></span><span class="num"></span><div class="vol"></div></header>
    <section class="parts" aria-label="부품"><div class="tabs" role="tablist"></div><div class="plist"></div></section>
    <section class="view"><div class="title"></div><div class="note" role="status"></div></section>
    <section class="stats num" aria-label="능력치"></section>
    <footer><div class="deck" aria-label="덱"></div><div class="match"><div class="pick"></div><div class="foes" aria-label="상대"></div><div class="hint"></div></div><div class="start"></div></footer></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), $('.view'), sound)
  const shot = (b: Partial<Build>) => { const src = preview?.snap(b); return src ? `<img src="${src}" alt="">` : '' }
  mountVolume($('.vol'), sound); mountFullscreen($('.vol'))
  $('header .num').textContent = `부품 ${save.owned.length} / ${TOTAL}`

  const worn = (id: string): boolean => draft[kind] === id || (kind === 'support' && draft.support2 === id)
  const renderParts = () => {
    $('.tabs').innerHTML = KINDS.map(([k, n]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}">${n}</button>`).join('')
    const need = kind === 'body' ? WEAPONS[draft.weapon ?? '']?.mount : kind === 'weapon' ? BODIES[draft.body ?? '']?.mount : undefined
    const card = ([id, p]: [string, (typeof PARTS)[PartKind][string]]) => {
      const locked = !save.owned.includes(id), mount = kind === 'body' ? BODIES[id].mount : kind === 'weapon' ? WEAPONS[id].mount : null
      const clash = !!mount && !!need && mount !== need
      const tag = [mount && MOUNT_NAME[mount], `와트 ${p.watt}`].filter(Boolean).join(' · ')
      return `<button class="part${clash ? ' clash' : ''}" data-part="${id}" aria-pressed="${worn(id)}" ${locked ? 'disabled' : ''}>
        <span class="pic">${shot({ [kind]: id })}</span><b>${locked ? '🔒 ' : ''}${p.name}</b><i>${tag}</i>${'trait' in p ? `<strong>${p.trait}</strong>` : ''}<small>${'trait' in p ? '' : `${p.desc}<br>`}${locked ? '전투에서 이기면 열려요' : facts(kind, id)}</small></button>`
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
    const bad = problem(d), r = bad === null ? assemble(d as Build) : null, load = LEGS[d.leg ?? '']?.load ?? 0, weight = weightOf(d)
    const pct = (v: number, max: number) => Math.min(100, (v / max) * 100), n = (v: number) => String(Math.round(v * 100) / 100)
    let html = next ? `<p class="trying"><b>${withRo(PARTS[kind][hover!].name)}</b> 바꾸면</p>${kind === 'support' && next.support2 ? '<p>장사는 보조 부품을 둘 달아요.</p>' : ''}${draft.support2 && !next.support2 ? `<p class="down">둘째 보조 부품(${PARTS.support[draft.support2].name})이 빠져요.</p>` : ''}` : ''
    html += `<div class="row load"><span>하중</span><div class="bar${weight > load ? ' over' : ''}"><i style="width:${load ? pct(weight, load) : 0}%"></i></div><span>${weight}/${load || '–'}</span></div>`
    if (r?.ok) {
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
    } else if (next) html += `<p class="down">${bad}</p>`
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
    if (mode === 'survival') {
      $('.foes').innerHTML = `<div class="bests"><b>막아 낸 최고 기록</b>${LEVEL_IDS.map(id => `<span class="num">${LEVELS[id].name} <b>${save.best[id] ? `${save.best[id]}번` : '–'}</b></span>`).join('')}</div>`
      $('.hint').textContent = `${MODES.survival.desc} ${LEVELS[level].name}에서는 공격 규모가 ${LEVELS[level].siege * 100}%예요.`
    } else if (mode === 'special') {
      $('.foes').innerHTML = `<div class="rules">${RULE_IDS.map(id => {
        const locked = !!RULES[id].rules.airOnly && !canFly
        return `<button data-rule="${id}" title="${locked ? '잠자리나 풍뎅이 다리를 얻으면 열려요.' : RULES[id].desc}" aria-pressed="${id === match.rule}" ${locked ? 'disabled' : ''}>${locked ? '🔒 ' : save.rules.includes(id) ? '★ ' : ''}${RULES[id].name}</button>`
      }).join('')}</div><div class="foes">${foes}</div>`
      $('.hint').textContent = `${RULES[match.rule].desc}${canFly ? '' : ' 공중전은 비행 다리를 얻으면 열려요.'}`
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
    $('.start').innerHTML = `<button class="go" data-act="start" ${why ? 'disabled' : ''}>전투 시작<small>${match.mode === 'survival' ? MODES.survival.name : ENEMIES[match.enemy].name} · ${LEVELS[match.level].name}</small></button>${why ?? ''}`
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
    if (d.kind || d.slot || d.foe || d.act === 'clear') sound.play('select')
    if (d.kind) kind = d.kind as PartKind
    else if (d.part) {
      draft = swap(draft, kind, d.part)
      fired = ''
      sound.play('equip')
      if (problem(draft) === null) { save.deck[slot] = { ...draft } as Build; saved = onChange(save) }
    } else if (d.slot) select(Number(d.slot))
    else if (d.foe) { match.enemy = d.foe as EnemyId; saved = onChange(save) }
    else if (d.mode) { match.mode = d.mode as ModeId; saved = onChange(save) }
    else if (d.rule) { match.rule = d.rule as RuleId; saved = onChange(save) }
    else if (d.level) { match.level = d.level as LevelId; saved = onChange(save) }
    else if (d.act === 'clear') { save.deck[slot] = null; select(slot); saved = onChange(save) }
    else if (d.act === 'fire') {
      const shot = { ...draft } as Build, say = (f: Fired | null) => (f === null ? '공격 불가' : `초당 ${f.one}</b> · 셋 합쳐 <b>초당 ${f.all}`)
      const done = () => {
        const r = testFire(shot)
        fired = `5초 동안 쏴 봤어요. 피해는 표적 하나일 때와 셋일 때예요.<br>지상 <b>${say(r.ground)}</b><br>공중 <b>${say(r.air)}</b>`
        renderStats()
      }
      if (preview) { fired = '표적을 쏘고 있어요…'; preview.fire(shot, done) } else done()
    } else if (d.act === 'start') { onStart({ ...match }); return }
    const focus = Object.entries(d)[0]
    render()
    if (focus) root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus()
  }
  const hover = (e: Event) => {
    const id = (e.target as HTMLElement).closest<HTMLButtonElement>('.part:not(:disabled)')?.dataset.part ?? ''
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
