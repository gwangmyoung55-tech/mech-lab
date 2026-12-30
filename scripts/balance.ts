// 화면 없이 AI끼리 싸우게 해 밸런스를 점검한다. 사용: npm run balance [-- --decks | --levels | --survival | --supports | --weapons [무기 id…] | --bodies [몸통 id…] | --legs [다리 id…]]
// --survival: 시작 덱이 버티기에서 막아 내는 횟수
// --supports: 같은 유닛에 보조 부품만 바꿔 서로 싸운 승률. 정찰 유닛은 모두 같다
// --weapons: 무기마다 어울리는 두 유닛으로 서로 싸운 승률. 무기 id를 적으면 그 무기의 판만 한다
// --bodies: 다리와 무기가 같은 유닛에 몸통만 바꿔 서로 싸운 승률 / 상대 덱 셋과 싸운 승률
// --legs: 몸통과 무기가 같은 유닛에 다리만 바꿔 서로 싸운 승률 / 상대 덱 셋과 싸운 승률. 다리 id를 적으면 그 다리의 판만 한다
// --levels: 시작 덱이 난이도별로 이기는 비율(섞임은 실제 게임처럼 성격을 새로 뽑은 상대)과, 어려움 AI가 보통 AI를 이기는 비율
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { ENEMIES, type EnemyId, type Style } from '../src/data/enemies.ts'
import { LEVEL_IDS, LEVELS, type LevelId } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { assemble } from '../src/sim/assembly.ts'
import { BODIES, LEGS, SUPPORTS, WEAPONS, type Mount } from '../src/data/parts.ts'
import { createWorld, step, type Side } from '../src/sim/world.ts'

type Army = Style & { deck: (Build | null)[] }
type Job = { a: string; b: string; seed: number; swap: boolean; level?: LevelId; hold?: boolean }
const LIMIT = 900 // 15분을 넘기면 무승부

const S = 'saver'
/** 시작 부품만으로 만든 덱 */
const STARTERS: Record<string, Army> = {
  '지상 물량': { deck: [{ leg: 'hopper', body: 'sentry', weapon: 'rapid', support: S }, { leg: 'biped', body: 'porter', weapon: 'twin' }, null, null, null, null], cycle: [0, 1], wave: 5 },
  '대공 중심': { deck: [{ leg: 'hopper', body: 'herald', weapon: 'flak', support: S }, { leg: 'biped', body: 'porter', weapon: 'twin' }, null, null, null, null], cycle: [0, 1, 0], wave: 5 },
  '시야+박격': { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { leg: 'biped', body: 'watchtower', weapon: 'mortar', support: S }, null, null, null, null], cycle: [0, 1, 1], wave: 5 },
}
/** 보조 부품을 비교할 유닛 */
const UNITS: Record<string, Build> = {
  '두발이 속사': { leg: 'biped', body: 'sentry', weapon: 'rapid' }, '두발이 쌍발': { leg: 'biped', body: 'porter', weapon: 'twin' },
  '궤도 드릴': { leg: 'track', body: 'shield', weapon: 'drill' }, '궤도 속사': { leg: 'track', body: 'shield', weapon: 'rapid' },
  '꽃게 저격': { leg: 'crab', body: 'granary', weapon: 'sniper' }, '두발이 저격': { leg: 'biped', body: 'watchtower', weapon: 'sniper' },
  '두발이 박격': { leg: 'biped', body: 'watchtower', weapon: 'mortar' }, '풍뎅이 쌍발': { leg: 'beetle', body: 'porter', weapon: 'twin' },
}
/** 몸통을 비교할 다리와 무기 */
const RIGS: Record<string, Omit<Build, 'body'>> = {
  '두발이 속사': { leg: 'biped', weapon: 'rapid' }, '꽃게 속사': { leg: 'crab', weapon: 'rapid' }, '궤도 드릴': { leg: 'track', weapon: 'drill' }, '풍뎅이 속사': { leg: 'beetle', weapon: 'rapid' },
  '두발이 작살': { leg: 'biped', weapon: 'harpoon' }, '두발이 철갑': { leg: 'biped', weapon: 'lance' },
  '두발이 쌍발': { leg: 'biped', weapon: 'twin' }, '꽃게 쌍발': { leg: 'crab', weapon: 'twin' }, '메뚜기 쌍발': { leg: 'hopper', weapon: 'twin' }, '풍뎅이 쌍발': { leg: 'beetle', weapon: 'twin' },
  '메뚜기 낫': { leg: 'hopper', weapon: 'scythe' }, '두발이 추적': { leg: 'biped', weapon: 'tracker' }, '두발이 딱총': { leg: 'biped', weapon: 'popgun' }, '메뚜기 톱': { leg: 'hopper', weapon: 'saw' },
  '섞은 덱 쌍발': { leg: 'crab', weapon: 'twin' },
  '두발이 저격': { leg: 'biped', weapon: 'sniper' }, '꽃게 저격': { leg: 'crab', weapon: 'sniper' }, '궤도 박격': { leg: 'track', weapon: 'mortar' }, '두발이 박격': { leg: 'biped', weapon: 'mortar' },
}
/** 다리를 비교할 몸통과 무기. 가벼운 것과 무거운 것을 섞는다 */
const LOADS: Record<string, Omit<Build, 'leg'>> = {
  '보초 속사': { body: 'sentry', weapon: 'rapid' }, '보초 드릴': { body: 'sentry', weapon: 'drill' }, '보초 산탄': { body: 'sentry', weapon: 'shotgun' }, '방패 속사': { body: 'shield', weapon: 'rapid' },
  '전령 쌍발': { body: 'herald', weapon: 'twin' }, '장사 쌍발': { body: 'porter', weapon: 'twin' }, '장사 광선': { body: 'porter', weapon: 'beam' },
  '망루 저격': { body: 'watchtower', weapon: 'sniper' }, '망루 박격': { body: 'watchtower', weapon: 'mortar' }, '곳간 파편': { body: 'granary', weapon: 'burst' },
}
const equipped = (name: string): Army => {
  const [u, support] = name.split('|')
  if (LOADS[u] && LEGS[support]) return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { ...LOADS[u], leg: support }, null, null, null, null], cycle: [0, 1, 1, 1], wave: 5 }
  if (u === '섞은 덱 쌍발') return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, ...MATES, { ...RIGS[u], body: support }, null], cycle: [0, 1, 2, 3, 4], wave: 5 }
  if (RIGS[u] && BODIES[support]) return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { ...RIGS[u], body: support }, null, null, null, null], cycle: [0, 1, 1, 1], wave: 5 }
  return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { ...UNITS[u], support }, null, null, null, null], cycle: [0, 1, 1, 1], wave: 5 }
}
/** 무기를 비교할 유닛. 형태마다 싸고 가벼운 것과 비싸고 튼튼한 것 */
const FRAMES: Record<Mount, Omit<Build, 'weapon'>[]> = {
  arm: [{ leg: 'biped', body: 'sentry' }, { leg: 'track', body: 'shield' }],
  shoulder: [{ leg: 'biped', body: 'herald', support: S }, { leg: 'track', body: 'porter' }],
  tower: [{ leg: 'biped', body: 'watchtower', support: S }, { leg: 'crab', body: 'granary' }],
}
/** 방벽탑은 공격하지 못하니 함께 싸울 유닛을 섞는다. none은 방벽탑만 뺀 같은 덱 */
const MATES: Build[] = [{ leg: 'track', body: 'shield', weapon: 'rapid' }, { leg: 'biped', body: 'porter', weapon: 'twin' }, { leg: 'crab', body: 'granary', weapon: 'mortar' }]
const armed = (name: string): Army => {
  const [, weapon] = name.split(':')
  if (weapon === 'aegis' || weapon === 'none') return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, ...MATES, { leg: 'biped', body: 'watchtower', weapon: 'aegis' }, null], cycle: [0, 1, 2, 3, 1, 2, 3, ...(weapon === 'aegis' ? [4] : [])], wave: 5 }
  const [a, b] = FRAMES[WEAPONS[weapon].mount].map(f => ({ ...f, weapon }))
  return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, a, b, null, null, null], cycle: [0, 1, 2, 1, 2], wave: 5 }
}
const gunName = (id: string): string => WEAPONS[id]?.name ?? '섞은 덱'
const army = (name: string): Army => name.startsWith('w:') ? armed(name) : name.includes('|') ? equipped(name) : STARTERS[name] ?? ENEMIES[name as EnemyId]

function play(j: Job): { win: number; time: number } {
  if (j.hold) {
    // 나가지 않고 기지를 지키는 플레이어 흉내. win 자리에 막아 낸 횟수를 담는다.
    const me = army(j.a), { w, others } = createMatch({ mode: 'survival', rule: 'rich', level: j.level! }, me.deck, j.seed), bot = createController({ ...me, wave: 99 }, 0, LEVELS.normal)
    while (w.winner === null && w.time < 2400) {
      const cmds = bot(w), shot = w.events.find(e => e.t === 'shot' && e.side === 1)
      // 화면을 보는 사람처럼, 포탄이 날아온 쪽으로 나가 맞선다.
      const idle = w.units.filter(u => u.side === 0 && u.order.t === 'idle').map(u => u.id)
      if (shot?.t === 'shot' && idle.length) cmds.push({ t: 'order', units: idle, order: { t: 'attackMove', to: { ...shot.from } } })
      step(w, [cmds, others(w)[0]])
    }
    return { win: w.survival!.cleared, time: w.time }
  }
  if (j.level) {
    const me = army(j.a), { w, others } = createMatch({ mode: 'siege', rule: 'rich', level: j.level }, me.deck, j.seed, j.b === '섞임' ? undefined : [j.b as EnemyId]), bot = createController(me, 0, LEVELS.normal)
    while (w.winner === null && w.time < LIMIT) step(w, [bot(w), others(w)[0]])
    return { win: w.winner === 0 ? 1 : w.winner === 1 ? 0 : 0.5, time: w.time }
  }
  const [first, second] = j.swap ? [army(j.b), army(j.a)] : [army(j.a), army(j.b)]
  const w = createWorld([first.deck, second.deck], j.seed)
  const ai = [createController(first, 0), createController(second, 1)]
  while (w.winner === null && w.time < LIMIT) step(w, [ai[0](w), ai[1](w)])
  const sideA: Side = j.swap ? 1 : 0
  return { win: w.winner === null || w.winner === 'draw' ? 0.5 : w.winner === sideA ? 1 : 0, time: w.time }
}

if (!isMainThread) {
  parentPort!.postMessage((workerData as Job[]).map(j => ({ j, r: play(j) })))
} else {
  const enemies = Object.keys(ENEMIES), decks = process.argv.includes('--decks')
  const levels = process.argv.includes('--levels'), hold = process.argv.includes('--survival')
  const legs = process.argv.includes('--legs'), bodies = legs || process.argv.includes('--bodies'), supports = bodies || process.argv.includes('--supports'), weapons = process.argv.includes('--weapons')
  const only = process.argv.slice(2).filter(a => WEAPONS[a]), mixed = only.length ? only.includes('aegis') : true, fighters = Object.keys(WEAPONS).filter(id => WEAPONS[id].hitsGround), guns = weapons && mixed ? [...fighters, 'aegis', 'none'] : fighters
  const units = Object.keys(legs ? LOADS : bodies ? RIGS : UNITS), items: Record<string, { name: string }> = legs ? LEGS : bodies ? BODIES : SUPPORTS
  const mainly = process.argv.slice(2).filter(a => legs ? LEGS[a] : bodies && BODIES[a]), picked = (a: string, b: string) => !mainly.length || [a, b].some(n => mainly.includes(n.split('|')[1]))
  const fits = (u: string) => Object.keys(items).filter(s => assemble(legs ? { ...LOADS[u], leg: s } : bodies ? { ...RIGS[u], body: s } : { ...UNITS[u], support: s }).ok).map(s => `${u}|${s}`)
  const pairs: [string, string, LevelId?][] = weapons
    ? guns.flatMap((a, i) => guns.slice(i + 1).filter(b => !(a === 'aegis' && b === 'none') && (!only.length || only.includes(a) || only.includes(b) || (mixed && b === 'none'))).map((b): [string, string] => [`w:${a}`, `w:${b}`]))
    : supports
    ? units.flatMap(u => fits(u).flatMap((a, i, all) => [...all.slice(i + 1), ...(bodies ? enemies : [])].filter(b => picked(a, b)).map((b): [string, string] => [a, b])))
    : hold
    ? LEVEL_IDS.flatMap(l => Object.keys(STARTERS).map((d): [string, string, LevelId] => [d, '버티기', l]))
    : levels
    ? LEVEL_IDS.flatMap(l => [...Object.keys(STARTERS), ...enemies].flatMap(d => [...enemies, ...(STARTERS[d] ? ['섞임'] : [])].filter(e => STARTERS[d] || (d === e && l !== 'easy')).map((e): [string, string, LevelId] => [d, e, l])))
    : decks
    ? Object.keys(STARTERS).flatMap(d => enemies.map((e): [string, string] => [d, e]))
    : enemies.flatMap((a, i) => enemies.slice(i + 1).map((b): [string, string] => [a, b]))
  const jobs = pairs.flatMap(([a, b, level]) => Array.from({ length: bodies ? 10 : supports ? 6 : weapons ? 8 : 20 }, (_, i): Job => (level ? { a, b, level, hold, seed: 1 + i, swap: false } : { a, b, seed: 1 + (i >> 1), swap: i % 2 === 1 })))
  const n = Math.max(1, Math.min(8, availableParallelism() - 1))
  const parts = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k)).filter(p => p.length)
  const t0 = performance.now()
  const done = (await Promise.all(parts.map(p => new Promise<{ j: Job; r: { win: number; time: number } }[]>((ok, no) => {
    new Worker(new URL(import.meta.url), { workerData: p }).once('message', ok).once('error', no)
  })))).flat()
  if (weapons) {
    // 줄은 무기, 칸은 맞붙은 무기. 마지막은 평균
    console.log(`무기\t${guns.map(g => gunName(g).slice(0, 3)).join('\t')}\t평균`)
    for (const a of only.length ? [...only, ...(mixed ? ['none'] : [])] : guns) {
      const row = guns.map(b => { const rs = done.flatMap(({ j, r }) => (j.a === `w:${a}` && j.b === `w:${b}` ? [r.win] : j.a === `w:${b}` && j.b === `w:${a}` ? [1 - r.win] : [])); return rs.length ? rs.reduce((x, y) => x + y, 0) / rs.length : null })
      const known = row.slice(0, fighters.length).filter(v => v !== null)
      console.log(`${gunName(a)}\t${row.map(v => (v === null ? '–' : (v * 100).toFixed(0))).join('\t')}\t${((known.reduce((x, y) => x + y, 0) / known.length) * 100).toFixed(0)}%`)
    }
  } else if (supports) {
    // 줄은 유닛, 칸은 보조 부품이나 몸통이나 다리. 나머지 모두와 싸운 평균 승률
    const ids = Object.keys(items).filter(s => !mainly.length || mainly.includes(s)), total: Record<string, number[]> = {}, mean = (v: number[]) => (v.reduce((x, y) => x + y, 0) / v.length) * 100
    console.log(`유닛\t${ids.map(s => items[s].name).join('\t')}`)
    for (const u of units) console.log(`${u}\t${ids.map(s => {
      const rs = done.flatMap(({ j, r }) => (j.a === `${u}|${s}` && !enemies.includes(j.b) ? [r.win] : j.b === `${u}|${s}` ? [1 - r.win] : []))
      if (!rs.length) return '–'
      const real = done.flatMap(({ j, r }) => (j.a === `${u}|${s}` && enemies.includes(j.b) ? [r.win] : [])), v = mean(bodies ? real : rs)
      if (bodies && !real.length) return '–'
      ;(total[s] ??= []).push(v / 100)
      return bodies ? `${mean(rs).toFixed(0)}/${v.toFixed(0)}` : v.toFixed(0)
    }).join('\t')}`)
    console.log(`평균\t${ids.map(s => (total[s] ? mean(total[s]).toFixed(0) : '–')).join('\t')}`)
  } else for (const [a, b, level] of pairs) {
    const rs = done.filter(d => d.j.a === a && d.j.b === b && d.j.level === level).map(d => d.r)
    if (hold) {
      const n = rs.map(r => r.win).sort((x, y) => x - y)
      console.log(`[${LEVELS[level!].name}] ${a}: 막아 낸 횟수 중간 ${n[n.length >> 1]} (${n[0]}–${n[n.length - 1]}), 가장 긴 판 ${(Math.max(...rs.map(r => r.time)) / 60).toFixed(0)}분`)
      continue
    }
    const avg = (f: (r: { win: number; time: number }) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length
    console.log(`${level ? `[${LEVELS[level].name}] ` : ''}${a} vs ${b}: 승률 ${(avg(r => r.win) * 100).toFixed(0)}%, 평균 ${(avg(r => r.time) / 60).toFixed(1)}분, 무승부 ${rs.filter(r => r.win === 0.5).length}`)
  }
  console.log(`${jobs.length}판, ${((performance.now() - t0) / 1000).toFixed(1)}초`)
}
