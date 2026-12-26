import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { LEVEL_IDS, LEVELS, MODE_IDS, MODES, RULE_IDS, RULES, type LevelId, type Match, type ModeId, type RuleId } from '../data/modes.ts'
import { BODIES, LEGS, MOUNT_NAME, PARTS, STARTING_PARTS, UNLOCK_ORDER, WEAPONS, type PartKind } from '../data/parts.ts'
import type { Save } from '../progress.ts'
import { createPreview } from '../render/preview.ts'
import { assemble, type Build } from '../sim/assembly.ts'
import { testFire } from '../sim/testfire.ts'
import { buildName, matchProblem, NOT_SAVED, roleOf } from './labels.ts'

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

function problem(d: Partial<Build>): string | null {
  const missing = KINDS.slice(0, 3).filter(([k]) => !d[k]).map(([, n]) => n)
  if (missing.length) return `${missing.join(', ')} 부품을 골라 주세요.`
  const r = assemble(d as Build)
  if (r.ok) return null
  const body = BODIES[d.body!], weapon = WEAPONS[d.weapon!], out: string[] = []
  if (r.errors.includes('mount-mismatch')) out.push(`몸통은 ${MOUNT_NAME[body.mount]}, 무기는 ${MOUNT_NAME[weapon.mount]}이라 맞지 않아요.`)
  if (r.errors.includes('overweight')) out.push(`하중을 ${weightOf(d) - LEGS[d.leg!].load}만큼 넘었어요.`)
  return `${out.join(' ')} 덱에는 저장되지 않아요.`
}
const weightOf = (d: Partial<Build>): number =>
  (BODIES[d.body ?? '']?.weight ?? 0) + (WEAPONS[d.weapon ?? '']?.weight ?? 0) + (PARTS.support[d.support ?? '']?.weight ?? 0)

export function mountLab(root: HTMLElement, save: Save, saved: boolean, onStart: (m: Match) => void, onChange: (s: Save) => boolean): () => void {
  let slot = Math.max(0, save.deck.findIndex(b => b !== null)), kind: PartKind = 'leg'
  const match = save.last
  let draft: Partial<Build> = { ...save.deck[slot] }, fired = ''
  root.innerHTML = `<div class="lab">
    <header><h1>메카 조립소</h1><span class="intro"></span><span class="num"></span></header>
    <section class="parts" aria-label="부품"><div class="tabs" role="tablist"></div><div class="plist"></div></section>
    <section class="stage"><div class="title"></div><div class="note" role="status"></div></section>
    <section class="stats num" aria-label="능력치"></section>
    <footer><div class="deck" aria-label="덱"></div><div class="match"><div class="pick"></div><div class="foes" aria-label="상대"></div><div class="hint"></div></div><div class="start"></div></footer></div>`
  const $ = (q: string) => root.querySelector<HTMLElement>(q)!
  const preview = createPreview($('.stage'))
  $('header span:last-child').textContent = `부품 ${save.owned.length} / ${TOTAL}`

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
  const renderStats = () => {
    const r = problem(draft) === null ? assemble(draft as Build) : null, load = LEGS[draft.leg ?? '']?.load ?? 0, weight = weightOf(draft)
    const row = (n: string, v: number, max: number, text = String(Math.round(v))) =>
      `<div class="row"><span>${n}</span><div class="bar"><i style="width:${Math.min(100, (v / max) * 100)}%"></i></div><span>${text}</span></div>`
    let html = `<div class="row load"><span>하중</span><div class="bar${weight > load ? ' over' : ''}"><i style="width:${load ? Math.min(100, (weight / load) * 100) : 0}%"></i></div><span>${weight}/${load || '–'}</span></div>`
    if (r?.ok) {
      const s = r.stats, aim = s.hitsGround && s.hitsAir ? '지상과 공중을 모두 공격해요.' : s.hitsAir ? '공중만 공격할 수 있어요.' : '지상만 공격할 수 있어요.'
      html += row('와트', s.watt, 600) + row('체력', s.hp, 900) + row('방어', s.armor, 25) + row('공격', s.attack, 140) + row('공격 간격', s.interval, 3, `${Number(s.interval.toFixed(2))}초`)
        + row('사거리', s.range, 16, `${s.minRange ? `${s.minRange}–` : ''}${s.range}`) + row('시야', s.sight, 17) + row('속도', s.speed, 110)
        + `<p>${s.air ? '공중 유닛이에요. ' : ''}${aim}${s.range > s.sight ? ' 시야보다 멀리 쏘니 앞에서 비춰 줄 유닛이 필요해요.' : ''}${s.pierce ? ` 상대 방어를 ${s.pierce}까지 무시해요.` : ''}${s.regen ? ` 2초마다 체력을 ${Number((s.hp * s.regen * 2).toFixed(1))}씩 회복해요.` : ''}</p>`
    }
    $('.stats').innerHTML = `${html}${fired ? `<p>${fired}</p>` : ''}<button data-act="fire" ${r?.ok ? '' : 'disabled'}>시험 사격</button><button data-act="clear" style="margin-top:0" ${save.deck[slot] || Object.keys(draft).length ? '' : 'disabled'}>이 칸 비우기</button>`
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
        ? `<span class="num">${i + 1} · ${roleOf(b)}</span><b>${buildName(b)}</b><span>${WEAPONS[b.weapon].name}</span><span class="num">와트 ${r.stats.watt}</span>`
        : `<span>${i + 1}</span><b>빈 칸</b><span>눌러서 조립</span>`}</button>`
    }).join('')
    renderMatch()
    const why = matchProblem(save.deck, match)
    $('.start').innerHTML = `<button class="go" data-act="start" ${why ? 'disabled' : ''}>전투 시작</button>${why ?? ''}`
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
  const select = (i: number) => { slot = i; draft = { ...save.deck[i] }; fired = '' }

  const click = (e: MouseEvent) => {
    const b = (e.target as HTMLElement).closest('button')
    if (!b || b.disabled) return
    const d = b.dataset
    if (d.kind) kind = d.kind as PartKind
    else if (d.part) {
      if (kind === 'support' && draft.support === d.part) delete draft.support
      else draft[kind] = d.part
      fired = ''
      if (problem(draft) === null) { save.deck[slot] = { ...draft } as Build; saved = onChange(save) }
    } else if (d.slot) select(Number(d.slot))
    else if (d.foe) { match.enemy = d.foe as EnemyId; saved = onChange(save) }
    else if (d.mode) { match.mode = d.mode as ModeId; saved = onChange(save) }
    else if (d.rule) { match.rule = d.rule as RuleId; saved = onChange(save) }
    else if (d.level) { match.level = d.level as LevelId; saved = onChange(save) }
    else if (d.act === 'clear') { save.deck[slot] = null; select(slot); saved = onChange(save) }
    else if (d.act === 'fire') {
      const r = testFire(draft as Build), say = (n: number | null) => (n === null ? '공격 불가' : `초당 ${n}`)
      fired = `5초 동안 쏴 봤어요. 지상 표적 <b>${say(r.ground)}</b>, 공중 표적 <b>${say(r.air)}</b>`
    } else if (d.act === 'start') { onStart({ ...match }); return }
    const focus = Object.entries(d)[0]
    render()
    if (focus) root.querySelector<HTMLElement>(`[data-${focus[0]}="${focus[1]}"]`)?.focus()
  }
  root.addEventListener('click', click)
  render()
  return () => { root.removeEventListener('click', click); preview?.dispose(); root.innerHTML = '' }
}
