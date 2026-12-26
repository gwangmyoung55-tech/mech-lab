// 화면 없이 AI끼리 싸우게 해 밸런스를 점검한다. 사용: npm run balance [-- --decks]
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { ENEMIES, type EnemyId, type Style } from '../src/data/enemies.ts'
import { createController } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createWorld, step, type Side } from '../src/sim/world.ts'

type Army = Style & { deck: (Build | null)[] }
type Job = { a: string; b: string; seed: number; swap: boolean }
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
  const pairs = decks
    ? Object.keys(STARTERS).flatMap(d => enemies.map(e => [d, e]))
    : enemies.flatMap((a, i) => enemies.slice(i + 1).map(b => [a, b]))
  const jobs = pairs.flatMap(([a, b]) => Array.from({ length: 20 }, (_, i): Job => ({ a, b, seed: 1 + (i >> 1), swap: i % 2 === 1 })))
  const n = Math.max(1, Math.min(8, availableParallelism() - 1))
  const parts = Array.from({ length: n }, (_, k) => jobs.filter((_, i) => i % n === k)).filter(p => p.length)
  const t0 = performance.now()
  const done = (await Promise.all(parts.map(p => new Promise<{ j: Job; r: { win: number; time: number } }[]>((ok, no) => {
    new Worker(new URL(import.meta.url), { workerData: p }).once('message', ok).once('error', no)
  })))).flat()
  for (const [a, b] of pairs) {
    const rs = done.filter(d => d.j.a === a && d.j.b === b).map(d => d.r)
    const avg = (f: (r: { win: number; time: number }) => number) => rs.reduce((s, r) => s + f(r), 0) / rs.length
    console.log(`${a} vs ${b}: 승률 ${(avg(r => r.win) * 100).toFixed(0)}%, 평균 ${(avg(r => r.time) / 60).toFixed(1)}분, 무승부 ${rs.filter(r => r.win === 0.5).length}`)
  }
  console.log(`${jobs.length}판, ${((performance.now() - t0) / 1000).toFixed(1)}초`)
}
