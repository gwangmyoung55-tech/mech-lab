// 화면 없이 AI끼리 싸우게 해 밸런스를 점검한다. 사용: npm run balance [-- --decks | --levels | --survival]
// --survival: 시작 덱이 버티기에서 막아 내는 횟수
// --levels: 시작 덱이 난이도별로 이기는 비율과, 어려움 AI가 보통 AI를 이기는 비율
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { ENEMIES, type EnemyId, type Style } from '../src/data/enemies.ts'
import { LEVEL_IDS, LEVELS, type LevelId } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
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
const army = (name: string): Army => STARTERS[name] ?? ENEMIES[name as EnemyId]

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
  const pairs: [string, string, LevelId?][] = hold
    ? LEVEL_IDS.flatMap(l => Object.keys(STARTERS).map((d): [string, string, LevelId] => [d, '버티기', l]))
    : levels
    ? LEVEL_IDS.flatMap(l => [...Object.keys(STARTERS), ...enemies].flatMap(d => enemies.filter(e => STARTERS[d] || (d === e && l !== 'easy')).map((e): [string, string, LevelId] => [d, e, l])))
    : decks
    ? Object.keys(STARTERS).flatMap(d => enemies.map((e): [string, string] => [d, e]))
    : enemies.flatMap((a, i) => enemies.slice(i + 1).map((b): [string, string] => [a, b]))
  const jobs = pairs.flatMap(([a, b, level]) => Array.from({ length: 20 }, (_, i): Job => (level ? { a, b, level, hold, seed: 1 + i, swap: false } : { a, b, seed: 1 + (i >> 1), swap: i % 2 === 1 })))
  const n = Math.max(1, Math.min(8, availableParallelism() - 1))
  const parts = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k)).filter(p => p.length)
  const t0 = performance.now()
  const done = (await Promise.all(parts.map(p => new Promise<{ j: Job; r: { win: number; time: number } }[]>((ok, no) => {
    new Worker(new URL(import.meta.url), { workerData: p }).once('message', ok).once('error', no)
  })))).flat()
  for (const [a, b, level] of pairs) {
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
