import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { BODIES, LEGS, MOUNT_NAME, PARTS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { testFire } from '../sim/testfire.ts'
import type { Sound } from '../sound.ts'
import { buildName, deckProblem, roleOf } from './labels.ts'
import { compare, problem, targetChange, weightOf, withRo } from './compare.ts'
import { mountVolume } from './volume.ts'

const KINDS: [PartKind, string][] = [['leg', '다리'], ['body', '몸통'], ['weapon', '무기'], ['support', '보조']]
const TOTAL = STARTING_PARTS.length + UNLOCK_ORDER.length
const IDS = Object.keys(ENEMIES) as EnemyId[]

function facts(kind: PartKind, id: string): string {
  if (kind === 'leg') { const p = LEGS[id]; return `하중 ${p.load} · 속도 ${p.speed} · 체력 ${p.hp} · 방어 ${p.armor}` }
  if (kind === 'body') { const p = BODIES[id]; return `무게 ${p.weight} · 체력 ${p.hp} · 시야 ${p.sight} · 방어 ${p.armor}` }
  if (kind === 'support') return `무게 ${PARTS.support[id].weight}`
  const p = WEAPONS[id], aim = p.hitsGround && p.hitsAir ? '지상·공중' : p.hitsAir ? '공중만' : '지상만'
  return `무게 ${p.weight} · 공격 ${p.attack} · 간격 ${p.interval}초 · 사거리 ${p.minRange ? `${p.minRange}–` : ''}${p.range} · ${aim}`
}

export function mountLab(root: HTMLElement, save: Save, sound: Sound, onStart: (e: EnemyId) => void, onChange: (s: Save) => void): () => void {
  let slot = Math.max(0, save.deck.findIndex(b => b !== null)), kind: PartKind = 'leg'
  let enemy: EnemyId = IDS.find(id => !save.beaten.includes(id)) ?? 'swarm'
  let draft: Partial<Build> = { ...save.deck[slot] }, fired = ''
  root.innerHTML = `<div class="lab">
    <header><h1>메카 조립소</h1><span>부품을 골라 부대를 만들고, 상대 기지를 부수세요.</span><span class="num"></span><div class="vol"></div></header>
    <section class="parts" aria-label="부품"><div class="tabs" role="tablist"></div><div class="plist"></div></section>
    <section class="stage"><div class="title"></div><div class="note" role="status"></div></section>
    <section class="stats num" aria-label="능력치"></section>
    <footer><div class="deck" aria-label="덱"></div><div class="foes" aria-label="상대"></div><div class="start"></div></footer></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'), sound)
  mountVolume($('.vol'), sound)
  $('header .num').textContent = `부품 ${save.owned.length} / ${TOTAL}`

  const renderParts = () => {
    $('.tabs').innerHTML = KINDS.map(([k, n]) => `<button role="tab" data-kind="${k}" aria-selected="${k === kind}">${n}</button>`).join('')
    $('.plist').innerHTML = Object.entries(PARTS[kind]).map(([id, p]) => {
      const locked = !save.owned.includes(id), mount = kind === 'body' ? BODIES[id].mount : kind === 'weapon' ? WEAPONS[id].mount : null
      const need = kind === 'body' ? WEAPONS[draft.weapon ?? '']?.mount : kind === 'weapon' ? BODIES[draft.body ?? '']?.mount : undefined
      const clash = !!mount && !!need && mount !== need
      const tag = [mount && MOUNT_NAME[mount], `와트 ${p.watt}`].filter(Boolean).join(' · ')
      return `<button class="part${clash ? ' clash' : ''}" data-part="${id}" aria-pressed="${draft[kind] === id}" ${locked ? 'disabled' : ''}>
        <b>${locked ? '🔒 ' : ''}${p.name}</b><i>${tag}</i><small>${p.desc}<br>${locked ? '전투에서 이기면 열려요' : facts(kind, id)}</small></button>`
    }).join('')
  }
  /** hover가 있으면 그 부품으로 바꿨을 때의 모습과 차이를 보여 준다. */
  const renderStats = (hover?: string) => {
    const next = hover && draft[kind] !== hover ? { ...draft, [kind]: hover } : null, d = next ?? draft
    const bad = problem(d), r = bad === null ? assemble(d as Build) : null, load = LEGS[d.leg ?? '']?.load ?? 0, weight = weightOf(d)
    const pct = (v: number, max: number) => Math.min(100, (v / max) * 100), n = (v: number) => String(Math.round(v * 100) / 100)
    let html = next ? `<p class="trying"><b>${withRo(PARTS[kind][hover!].name)}</b> 바꾸면</p>` : ''
    html += `<div class="row load"><span>하중</span><div class="bar${weight > load ? ' over' : ''}"><i style="width:${load ? pct(weight, load) : 0}%"></i></div><span>${weight}/${load || '–'}</span></div>`
    if (r?.ok) {
      const s = r.stats, aim = s.hitsGround && s.hitsAir ? '지상과 공중을 모두 공격해요.' : s.hitsAir ? '공중만 공격할 수 있어요.' : '지상만 공격할 수 있어요.'
      for (const x of compare(draft, d)) {
        const value = x.good !== null && x.from !== null ? `${n(x.from)} → ${n(x.to)}` : x.key === 'interval' ? `${x.to}초` : x.key === 'range' && s.minRange ? `${s.minRange}–${s.range}` : n(x.to)
        const mark = x.good === null ? '' : `<em class="${x.good ? 'up' : 'down'}" title="${x.good ? '좋아져요' : '나빠져요'}">${x.delta > 0 ? '+' : '−'}${n(Math.abs(x.delta))} ${x.delta > 0 ? '▲' : '▼'}</em>`
        html += `<div class="row" data-stat="${x.key}"><span>${x.label}</span><div class="bar">${x.good !== null && x.from !== null ? `<i class="was" style="width:${pct(Math.max(x.from, x.to), x.max)}%"></i>` : ''}<i style="width:${pct(x.good === null ? x.to : Math.min(x.from!, x.to), x.max)}%"></i></div><span>${value}</span>${next ? `<span>${mark || '–'}</span>` : ''}</div>`
      }
      const change = targetChange(draft, d)
      html += change ? `<p class="${change.good ? 'up' : 'down'}">${change.text}</p>`
        : `<p>${s.air ? '공중 유닛이에요. ' : ''}${aim}${s.range > s.sight ? ' 시야보다 멀리 쏘니 앞에서 비춰 줄 유닛이 필요해요.' : ''}${s.pierce ? ` 상대 방어를 ${s.pierce}까지 무시해요.` : ''}</p>`
    } else if (next) html += `<p class="down">${bad}</p>`
    const el = $('.stats')
    el.classList.toggle('cmp', !!next)
    el.innerHTML = `${html}${fired && !next ? `<p class="fired">${fired}</p>` : ''}<button data-act="fire" ${problem(draft) === null ? '' : 'disabled'}>시험 사격</button><button data-act="clear" style="margin-top:0" ${save.deck[slot] || Object.keys(draft).length ? '' : 'disabled'}>이 칸 비우기</button>`
  }
  const renderDeck = () => {
    $('.deck').innerHTML = save.deck.map((b, i) => {
      const r = b && assemble(b)
      return `<button class="slot" data-slot="${i}" aria-pressed="${i === slot}">${b && r?.ok
        ? `<span class="num">${i + 1} · ${roleOf(b)}</span><b>${buildName(b)}</b><span>${WEAPONS[b.weapon].name}</span><span class="num">와트 ${r.stats.watt}</span>`
        : `<span>${i + 1}</span><b>빈 칸</b><span>눌러서 조립</span>`}</button>`
    }).join('')
    $('.foes').innerHTML = IDS.map(id => `<button class="foe" data-foe="${id}" aria-pressed="${id === enemy}"><b>${ENEMIES[id].name}</b>${save.beaten.includes(id) ? ' · 이김' : ''}<br>${ENEMIES[id].intro}</button>`).join('')
    const why = deckProblem(save.deck)
    $('.start').innerHTML = `<button class="go" data-act="start" ${why ? 'disabled' : ''}>전투 시작</button>${why ?? ''}`
  }
  const renderStage = () => {
    const bad = problem(draft), note = $('.note')
    $('.title').innerHTML = bad ? '' : `${buildName(draft as Build)} · ${WEAPONS[draft.weapon!].name}<em>${roleOf(draft as Build)}</em>`
    note.textContent = bad ?? (preview ? '' : '이 브라우저에서는 3D 화면을 띄울 수 없어요. 하드웨어 가속을 켜 주세요.')
    note.classList.toggle('bad', !!bad && !!draft.leg && !!draft.body && !!draft.weapon)
    preview?.show(draft)
  }
  const render = () => { renderParts(); renderStats(); renderDeck(); renderStage() }
  const select = (i: number) => { slot = i; draft = { ...save.deck[i] }; fired = ''; preview?.stop() }

  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    if (d.kind || d.slot || d.foe || d.act === 'clear') sound.play('select')
    if (d.kind) kind = d.kind as PartKind
    else if (d.part) {
      if (kind === 'support' && draft.support === d.part) delete draft.support
      else draft[kind] = d.part
      fired = ''
      sound.play('equip')
      if (problem(draft) === null) { save.deck[slot] = { ...draft } as Build; onChange(save) }
    } else if (d.slot) select(Number(d.slot))
    else if (d.foe) enemy = d.foe as EnemyId
    else if (d.act === 'clear') { save.deck[slot] = null; select(slot); onChange(save) }
    else if (d.act === 'fire') {
      const shot = { ...draft } as Build, say = (n: number | null) => (n === null ? '공격 불가' : `초당 ${n}`)
      const done = () => {
        const r = testFire(shot)
        fired = `5초 동안 쏴 봤어요. 지상 표적 <b>${say(r.ground)}</b>, 공중 표적 <b>${say(r.air)}</b>`
        renderStats()
      }
      if (preview) { fired = '표적을 쏘고 있어요…'; preview.fire(shot, done) } else done()
    } else if (d.act === 'start') { onStart(enemy); return }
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
