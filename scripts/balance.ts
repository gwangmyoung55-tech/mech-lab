// 화면 없이 AI끼리 싸우게 해 밸런스를 점검한다. 사용: npm run balance [-- --decks | --levels | --survival | --supports | --bodies]
// --survival: 시작 덱이 버티기에서 막아 내는 횟수
// --supports: 같은 유닛에 보조 부품만 바꿔 서로 싸운 승률. 정찰 유닛은 모두 같다
// --bodies: 다리와 무기가 같은 유닛에 몸통만 바꿔 서로 싸운 승률 / 상대 덱 셋과 싸운 승률
// --levels: 시작 덱이 난이도별로 이기는 비율과, 어려움 AI가 보통 AI를 이기는 비율
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { ENEMIES, type EnemyId, type Style } from '../src/data/enemies.ts'
import { LEVEL_IDS, LEVELS, type LevelId } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { assemble } from '../src/sim/assembly.ts'
import { BODIES, SUPPORTS } from '../src/data/parts.ts'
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
const FRAMES: Record<string, Omit<Build, 'body'>> = {
  '두발이 속사': { leg: 'biped', weapon: 'rapid' }, '꽃게 속사': { leg: 'crab', weapon: 'rapid' }, '궤도 드릴': { leg: 'track', weapon: 'drill' }, '풍뎅이 속사': { leg: 'beetle', weapon: 'rapid' },
  '두발이 쌍발': { leg: 'biped', weapon: 'twin' }, '꽃게 쌍발': { leg: 'crab', weapon: 'twin' }, '메뚜기 쌍발': { leg: 'hopper', weapon: 'twin' }, '풍뎅이 쌍발': { leg: 'beetle', weapon: 'twin' },
  '두발이 저격': { leg: 'biped', weapon: 'sniper' }, '꽃게 저격': { leg: 'crab', weapon: 'sniper' }, '궤도 박격': { leg: 'track', weapon: 'mortar' }, '두발이 박격': { leg: 'biped', weapon: 'mortar' },
}
const equipped = (name: string): Army => {
  const [u, support] = name.split('|')
  if (FRAMES[u] && BODIES[support]) return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { ...FRAMES[u], body: support }, null, null, null, null], cycle: [0, 1, 1, 1], wave: 5 }
  return { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { ...UNITS[u], support }, null, null, null, null], cycle: [0, 1, 1, 1], wave: 5 }
}
const army = (name: string): Army => name.includes('|') ? equipped(name) : STARTERS[name] ?? ENEMIES[name as EnemyId]

function play(j: Job): { win: number; time: number } {
  if (j.hold) {
    // 나가지 않고 기지를 지키는 플레이어 흉내. win 자리에 막아 낸 횟수를 담는다.
    const me = army(j.a), { w, foe } = createMatch({ mode: 'survival', enemy: 'air', rule: 'rich', level: j.level! }, me.deck, j.seed), bot = createController({ ...me, wave: 99 }, 0, LEVELS.normal)
    while (w.winner === null && w.time < 2400) {
      const cmds = bot(w), shot = w.events.find(e => e.t === 'shot' && e.side === 1)
      // 화면을 보는 사람처럼, 포탄이 날아온 쪽으로 나가 맞선다.
      const idle = w.units.filter(u => u.side === 0 && u.order.t === 'idle').map(u => u.id)
      if (shot?.t === 'shot' && idle.length) cmds.push({ t: 'order', units: idle, order: { t: 'attackMove', to: { ...shot.from } } })
      step(w, [cmds, foe(w)])
    }
    return { win: w.survival!.cleared, time: w.time }
  }
  if (j.level) {
    const me = army(j.a), { w, foe } = createMatch({ mode: 'siege', enemy: j.b as EnemyId, rule: 'rich', level: j.level }, me.deck, j.seed), bot = createController(me, 0, LEVELS.normal)
    while (w.winner === null && w.time < LIMIT) step(w, [bot(w), foe(w)])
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
  const bodies = process.argv.includes('--bodies'), supports = bodies || process.argv.includes('--supports')
  const units = Object.keys(bodies ? FRAMES : UNITS), items: Record<string, { name: string }> = bodies ? BODIES : SUPPORTS
  const fits = (u: string) => Object.keys(items).filter(s => assemble(bodies ? { ...FRAMES[u], body: s } : { ...UNITS[u], support: s }).ok).map(s => `${u}|${s}`)
  const pairs: [string, string, LevelId?][] = supports
    ? units.flatMap(u => fits(u).flatMap((a, i, all) => [...all.slice(i + 1), ...(bodies ? enemies : [])].map((b): [string, string] => [a, b])))
    : hold
    ? LEVEL_IDS.flatMap(l => Object.keys(STARTERS).map((d): [string, string, LevelId] => [d, '버티기', l]))
    : levels
    ? LEVEL_IDS.flatMap(l => [...Object.keys(STARTERS), ...enemies].flatMap(d => enemies.filter(e => STARTERS[d] || (d === e && l !== 'easy')).map((e): [string, string, LevelId] => [d, e, l])))
    : decks
    ? Object.keys(STARTERS).flatMap(d => enemies.map((e): [string, string] => [d, e]))
    : enemies.flatMap((a, i) => enemies.slice(i + 1).map((b): [string, string] => [a, b]))
  const jobs = pairs.flatMap(([a, b, level]) => Array.from({ length: bodies ? 10 : supports ? 6 : 20 }, (_, i): Job => (level ? { a, b, level, hold, seed: 1 + i, swap: false } : { a, b, seed: 1 + (i >> 1), swap: i % 2 === 1 })))
  const n = Math.max(1, Math.min(8, availableParallelism() - 1))
  const parts = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k)).filter(p => p.length)
  const t0 = performance.now()
  const done = (await Promise.all(parts.map(p => new Promise<{ j: Job; r: { win: number; time: number } }[]>((ok, no) => {
    new Worker(new URL(import.meta.url), { workerData: p }).once('message', ok).once('error', no)
  })))).flat()
  if (supports) {
    // 줄은 유닛, 칸은 보조 부품이나 몸통. 나머지 모두와 싸운 평균 승률
    const ids = Object.keys(items), total: Record<string, number[]> = {}, mean = (v: number[]) => (v.reduce((x, y) => x + y, 0) / v.length) * 100
    console.log(`유닛\t${ids.map(s => items[s].name).join('\t')}`)
    for (const u of units) console.log(`${u}\t${ids.map(s => {
      const rs = done.flatMap(({ j, r }) => (j.a === `${u}|${s}` && !enemies.includes(j.b) ? [r.win] : j.b === `${u}|${s}` ? [1 - r.win] : []))
      if (!rs.length) return '–'
      const real = done.flatMap(({ j, r }) => (j.a === `${u}|${s}` && enemies.includes(j.b) ? [r.win] : [])), v = mean(bodies ? real : rs)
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
