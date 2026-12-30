// 여럿이 싸우는 전투의 밸런스를 AI끼리 싸우게 해 점검한다. 사용: npm run balance:big [-- 묶음 이름…] [--map=pit|front|factory] [--n=판 수 배율]
// mirror: 똑같은 두 팀 / team: 섞은 팀에서 성격별 승률 / same: 모두 같은 성격의 각개전투에서 자리별 1등 / ffa: 섞은 각개전투
// levels: 시작 덱이 실제 게임처럼 성격을 새로 뽑은 상대를 난이도별로 이기는 비율 / idle: 내가 아무것도 안 하는 팀전 / camp: 기지에서 나가지 않는 각개전투
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker } from 'node:worker_threads'
import { ENEMIES, type EnemyId, type Style } from '../src/data/enemies.ts'
import { MAPS, type MapId } from '../src/data/map.ts'
import { DEFAULT_RULES, FIELDS, LEVEL_IDS, LEVELS, type Field, type LevelId } from '../src/data/modes.ts'
import { createController } from '../src/sim/ai.ts'
import type { Build } from '../src/sim/assembly.ts'
import { createMatch } from '../src/sim/match.ts'
import { bigArmy } from '../src/sim/persona.ts'
import { createWorld, step, type Command, type World } from '../src/sim/world.ts'

type Kind = 'mirror' | 'team' | 'same' | 'ffa' | 'levels' | 'idle' | 'camp'
type Job = { kind: Kind; mode: Field['mode']; map: MapId; seats: EnemyId[]; seed: number; level?: LevelId; deck?: number }
type Out = { win: World['winner']; place: (number | null)[]; time: number; /** 0번 자리에 온 공격(기지가 맞은 시간)의 비율 */ aimed: number; /** 발전소를 처음 차지한 편 */ first: number | null; swaps: number }
const LIMIT = 1500, IDS = Object.keys(ENEMIES) as EnemyId[], S = 'saver'
const STARTERS: (Style & { deck: (Build | null)[] })[] = [
  { deck: [{ leg: 'hopper', body: 'sentry', weapon: 'rapid', support: S }, { leg: 'biped', body: 'porter', weapon: 'twin' }, null, null, null, null], cycle: [0, 1], wave: 5 },
  { deck: [{ leg: 'hopper', body: 'herald', weapon: 'flak', support: S }, { leg: 'biped', body: 'porter', weapon: 'twin' }, null, null, null, null], cycle: [0, 1, 0], wave: 5 },
  { deck: [{ leg: 'hopper', body: 'herald', weapon: 'twin', support: S }, { leg: 'biped', body: 'watchtower', weapon: 'mortar', support: S }, null, null, null, null], cycle: [0, 1, 1], wave: 5 },
]
function play(j: Job): Out {
  const f = FIELDS.find(x => x.mode === j.mode && x.map === j.map)!
  let w: World, think: (w: World) => Command[][]
  if (j.level) {
    const me = STARTERS[j.deck ?? 0], m = createMatch({ mode: j.mode, level: j.level, rule: 'rich', map: f.map }, me.deck, j.seed), bot = j.kind === 'idle' ? () => [] : createController(me, 0)
    w = m.w; think = w => [bot(w), ...m.others(w)]
  } else {
    w = createWorld(j.seats.map(id => bigArmy(f, id, false).deck), j.seed, { ...DEFAULT_RULES, unitCap: f.unitCap, baseHp: f.baseHp, ffa: j.mode === 'ffa', income: j.seats.map(() => 1) }, { map: MAPS[f.map], sides: f.sides })
    const bots = j.seats.map((id, i) => createController(j.kind === 'camp' && i === 0 ? { ...ENEMIES[id], wave: 99 } : bigArmy(f, id, false), i))
    think = w => bots.map(b => b(w))
  }
  const hits = w.players.map(() => 0)
  let first: number | null = null, swaps = 0
  while (w.winner === null && w.time < LIMIT) { step(w, think(w)); for (const e of w.events) if (e.t === 'plant' && e.side !== null) { first ??= e.side; swaps++ } w.players.forEach((p, i) => { if (w.time - Math.max(...p.struckAt) < 1) hits[i]++ }) }
  return { win: w.winner, place: w.players.map(p => p.place), time: w.time, aimed: hits[0] / Math.max(1, hits.reduce((a, b) => a + b, 0)), first, swaps }
}
// 견줘 볼 때만 쓴다: --hp=기지 체력(배), --big=성격별로 바꿀 것(JSON)
const hp = Number(process.argv.find(a => a.startsWith('--hp='))?.slice(5))
if (hp) for (const f of FIELDS) f.baseHp = hp
const tweak = process.argv.find(a => a.startsWith('--big='))?.slice(6)
if (tweak) for (const f of FIELDS) f.tune = { ...f.tune, ...JSON.parse(tweak) }
if (!isMainThread) parentPort!.on('message', (j: Job) => parentPort!.postMessage(play(j)))
else {
  const args = process.argv.slice(2), only = args.filter(a => !a.startsWith('--')), k = Number(args.find(a => a.startsWith('--n='))?.slice(4)) || 1
  const map = (args.find(a => a.startsWith('--map='))?.slice(6) ?? 'pit') as MapId, modes = FIELDS.filter(f => f.map === map).map(f => f.mode)
  const jobs: Job[] = [], add = (kind: Kind, n: number, make: (i: number) => Omit<Job, 'kind' | 'seed' | 'map'>) => { if (modes.includes(make(0).mode) && (!only.length || only.includes(kind))) for (let i = 0; i < Math.round(n * k); i++) jobs.push({ kind, map, seed: 1 + i, ...make(i) }) }
  const size = MAPS[map].bases.length, half = size / 2, at = (i: number, by: number) => IDS[Math.floor(i / by) % 3]
  // 한 팀의 구성(순서 없이)과, 판마다 골고루 돌아가는 자리
  const pairs: EnemyId[][] = IDS.flatMap((a, i) => IDS.slice(i).flatMap((b, j) => (half === 2 ? [[a, b]] : IDS.slice(i + j).map(c => [a, b, c])))), P = pairs.length
  const turn = (x: EnemyId[], by: number) => x.map((_, i) => x[(i + by) % x.length]), rest = (i: number) => Array.from({ length: size - 1 }, (_, s) => at(i * (1 + (s % 2)) + s * (1 + Math.floor(i / 9)), 1 + (s % 3) * 2))
  add('mirror', 60, i => ({ mode: 'team', seats: [...turn(pairs[i % P], Math.floor(i / P)), ...turn(pairs[i % P], Math.floor(i / P))] }))
  add('team', half === 2 ? 72 : 100, i => ({ mode: 'team', seats: [...turn(pairs[i % P], i), ...turn(pairs[Math.floor(i / P) % P], i)] }))
  add('same', 90, i => ({ mode: 'ffa', seats: Array.from({ length: size }, () => IDS[i % 3]) }))
  add('ffa', 81, i => ({ mode: 'ffa', seats: size === 4 ? [at(i, 1), at(i, 3), at(i, 9), at(i, 27)] : [at(i, 1), at(i, 3), at(i, 9), at(i, 27), at(i + Math.floor(i / 3), 1), at(i + Math.floor(i / 9), 3)] }))
  for (const mode of ['team', 'ffa'] as const) for (const level of LEVEL_IDS) add('levels', 27, i => ({ mode, level, deck: i % 3, seats: size === 4 ? [at(i, 3), at(i, 9), at(i + 1, 3)] : rest(i) }))
  add('idle', 27, i => ({ mode: 'team', level: 'normal', seats: size === 4 ? [at(i, 1), at(i, 3), at(i, 9)] : rest(i) }))
  add('camp', 60, i => ({ mode: 'ffa', seats: size === 4 ? [at(i, 1), at(i, 3), at(i, 9), at(i + 1, 1)] : [at(i, 1), ...rest(i)] }))
  const t0 = performance.now(), out: Out[] = []
  let next = 0
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() - 1)) }, () => new Promise<void>((ok, no) => {
    const x = new Worker(new URL(import.meta.url), { argv: process.argv.slice(2) })
    let i = -1
    const go = () => { if (next >= jobs.length) { void x.terminate(); ok(); return } i = next++; x.postMessage(jobs[i]) }
    x.on('message', (r: Out) => { out[i] = r; go() }).on('error', no); go()
  })))
  const pct = (n: number, of: number) => `${((n / Math.max(1, of)) * 100).toFixed(0)}%`
  const get = (kind: Kind, also: (j: Job) => boolean = () => true) => jobs.flatMap((j, i) => (j.kind === kind && also(j) ? [{ j, r: out[i] }] : []))
  const times = (rs: { r: Out }[]) => { const t = rs.map(x => x.r.time / 60).sort((a, b) => a - b); return `길이 중간 ${t[t.length >> 1].toFixed(1)}분 (${t[0].toFixed(1)}–${t[t.length - 1].toFixed(1)}), 20분 넘김 ${pct(t.filter(x => x > 20).length, t.length)}` }
  const won = (r: Out, i: number, sides: number[]) => (r.win === 'draw' || r.win === null ? 0 : r.win === sides[i] ? 1 : 0), T = Array.from({ length: size }, (_, i) => Number(i >= half)), F = T.map((_, i) => i)
  const styles = (rs: { j: Job; r: Out }[], sides: number[]) => IDS.map(id => { const s = rs.flatMap(({ j, r }) => j.seats.flatMap((x, i) => (x === id ? [won(r, i, sides)] : []))); return `${ENEMIES[id].name} ${pct(s.reduce((a: number, b) => a + b, 0), s.length)}` }).join(', ')
  let rs = get('mirror'); if (rs.length) console.log(`같은 팀끼리: 0번 팀 승률 ${pct(rs.filter(x => x.r.win === 0).length, rs.length)}, 무승부 ${rs.filter(x => x.r.win === null || x.r.win === 'draw').length}, ${times(rs)}`)
  rs = get('team', j => j.seats.slice(0, half).join() !== j.seats.slice(half).join()); if (rs.length) console.log(`섞은 팀: ${styles(rs, T)}, ${times(rs)}`)
  if (args.includes('--detail')) for (const p of pairs) {
    const own = get('mirror', j => j.seats.slice(0, half).join() === p.join()), all = get('team').flatMap(x => [0, half].flatMap(i => (x.j.seats.slice(i, i + half).join() === p.join() && x.j.seats.slice(0, half).join() !== x.j.seats.slice(half).join() ? [won(x.r, i, T)] : [])))
    console.log(`  ${p.map(id => ENEMIES[id].name).join('+')}: 섞은 팀 승률 ${pct(all.reduce((a: number, b) => a + b, 0), all.length)}, 거울 판 길이 ${own.map(x => (x.r.time / 60).toFixed(0)).sort((a, b) => Number(a) - Number(b)).join(' ')}`)
  }
  for (const id of IDS) { rs = get('same', j => j.seats[0] === id); if (rs.length) console.log(`각개전투 모두 ${ENEMIES[id].name}: 자리별 1등 ${F.map(i => pct(rs.filter(x => x.r.win === i).length, rs.length)).join(' ')}, ${times(rs)}`) }
  rs = get('same'); if (rs.length) console.log(`각개전투 같은 성격 전체: 자리별 1등 ${F.map(i => pct(rs.filter(x => x.r.win === i).length, rs.length)).join(' ')}, 무승부 ${rs.filter(x => x.r.win === 'draw').length}`)
  rs = get('ffa'); if (rs.length) console.log(`섞은 각개전투: ${styles(rs, F)}, 자리별 ${F.map(i => pct(rs.filter(x => x.r.win === i).length, rs.length)).join(' ')}, 0번이 공격받은 몫 ${pct(rs.reduce((a, x) => a + x.r.aimed, 0), rs.length)}, ${times(rs)}`)
  for (const mode of ['team', 'ffa'] as const) for (const l of LEVEL_IDS) { rs = get('levels', j => j.level === l && j.mode === mode); if (rs.length) console.log(`${mode} [${LEVELS[l].name}] 시작 덱 승률 ${pct(rs.filter(x => x.r.win === 0).length, rs.length)}${mode === 'ffa' ? `, 2등까지 ${pct(rs.filter(x => (x.r.place[0] ?? 9) <= 2).length, rs.length)}` : ''}, ${times(rs)}`) }
  rs = get('idle'); if (rs.length) console.log(`아무것도 안 함(보통 팀전): 승률 ${pct(rs.filter(x => x.r.win === 0).length, rs.length)}, ${times(rs)}`)
  rs = get('camp'); if (rs.length) console.log(`나가지 않음(각개전투): 1등 ${pct(rs.filter(x => x.r.win === 0).length, rs.length)}, ${times(rs)}`)
  rs = [...get('mirror'), ...get('team')].filter(x => x.r.first !== null); if (rs.length) console.log(`첫 발전소를 차지한 팀의 승률 ${pct(rs.filter(x => x.r.win === x.r.first).length, rs.length)}, 판마다 주인이 바뀐 횟수 ${(rs.reduce((a, x) => a + x.r.swaps, 0) / rs.length).toFixed(1)}`)
  console.log(`${jobs.length}판, ${((performance.now() - t0) / 1000).toFixed(1)}초`)
}
