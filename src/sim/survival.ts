import { ENEMIES, type EnemyId } from '../data/enemies.ts'
import { assemble, type Build } from './assembly.ts'
import { spawnBuild, wattMax, type Command, type Vec, type World } from './world.ts'

const FIRST = 25, EVERY = 50, REST = 12, BONUS = 100, FOE_CAP = 30
/** 나오는 곳을 바꿔 한자리만 막고 설 수 없게 한다. */
const GATES: { name: string; at: Vec }[] = [{ name: '북쪽', at: { x: 45, y: 4 } }, { name: '동쪽', at: { x: 40, y: 16 } }, { name: '남쪽', at: { x: 45, y: 28 } }]
const BOSSES: Build[] = [
  { leg: 'crab', body: 'granary', weapon: 'mortar', support: 'amp' }, // 처음 만나는 큰 유닛은 시작 부품으로도 뚫려야 한다.
  { leg: 'track', body: 'bull', weapon: 'wave', support: 'saver' },
  { leg: 'beetle', body: 'porter', weapon: 'twin', support: 'amp' },
  { leg: 'track', body: 'shield', weapon: 'drill', support: 'plate' },
  { leg: 'crab', body: 'granary', weapon: 'siege', support: 'saver' },
]
/** 뒤쪽 공격에만 섞여 나오는 유닛 */
const LATE: Record<EnemyId, Build[]> = {
  swarm: [{ leg: 'biped', body: 'sentry', weapon: 'fist', support: 'saver' }, { leg: 'hopper', body: 'marksman', weapon: 'harpoon', support: 'saver' }, { leg: 'biped', body: 'sentry', weapon: 'shotgun', support: 'saver' }, { leg: 'biped', body: 'sentry', weapon: 'hammer', support: 'saver' }],
  air: [{ leg: 'dragonfly', body: 'herald', weapon: 'jammer', support: 'saver' }],
  sniper: [{ leg: 'hopper', body: 'herald', weapon: 'tracker', support: 'saver' }, { leg: 'hopper', body: 'watchtower', weapon: 'burst', support: 'saver' }, { leg: 'track', body: 'shield', weapon: 'lance', support: 'saver' }, { leg: 'biped', body: 'watchtower', weapon: 'frost', support: 'saver' }, { leg: 'biped', body: 'porter', weapon: 'rockets', support: 'saver' }, { leg: 'biped', body: 'watchtower', weapon: 'aegis', support: 'saver' }],
}
const IDS: EnemyId[] = ['swarm', 'air', 'sniper']
const kinds = IDS.map(id => {
  const all = [...ENEMIES[id].hard.deck.filter((b): b is Build => b !== null), ...LATE[id]]
  return { name: ENEMIES[id].name, all, early: ENEMIES[id].deck.filter(b => b !== null).length }
})
/** 공격에 나오는 모든 유닛. 상대 진영의 덱으로 넣어 두고 칸 번호로 부른다. */
export const WAVE_POOL: Build[] = [...kinds.flatMap(k => k.all), ...BOSSES]
const firstSlot = (kind: number): number => kinds.slice(0, kind).reduce((n, k) => n + k.all.length, 0)

export type Survival = {
  /** 지금까지 나온 공격 수와, 끝까지 막아 낸 공격 수 */
  wave: number; cleared: number
  nextAt: number; name: string; from: string
  next: { name: string; from: string; boss: boolean }
}

/** 버티기의 상대. scale은 공격 규모(배) */
export function createSurvival(w: World, scale: number): (w: World) => Command[] {
  const waveOf = new Map<number, number>()
  const roll = (n: number) => Math.floor(w.rng() * n)
  const plan = (n: number, lastGate: number) => ({ kind: n <= 3 ? n - 1 : roll(kinds.length), gate: (lastGate + 1 + roll(2)) % GATES.length })
  const describe = (p: { kind: number; gate: number }, n: number) => ({ name: kinds[p.kind].name, from: GATES[p.gate].name, boss: n % 5 === 0 })
  let next = plan(1, 0)
  const s: Survival = { wave: 0, cleared: 0, nextAt: FIRST, name: '', from: '', next: describe(next, 1) }
  w.survival = s

  const spawn = () => {
    const n = ++s.wave, { kind, gate } = next, k = kinds[kind], base = firstSlot(kind), at = GATES[gate].at
    let budget = (300 + 100 * (n - 1)) * scale, room = FOE_CAP - w.units.filter(u => u.side === 1).length
    // 자리가 모자라 수를 늘릴 수 없는 뒤쪽 공격은 더 튼튼해진다.
    const tough = 1 + Math.max(0, n - 10) * 0.06
    const put = (slot: number, boss: boolean): boolean => {
      const r = assemble(WAVE_POOL[slot])
      if (!r.ok || room < r.stats.count) return false
      for (const u of spawnBuild(w, 1, slot, WAVE_POOL[slot], { x: at.x - w.rng() * 3, y: at.y + (w.rng() - 0.5) * 5 })) {
      u.stats = { ...u.stats, hp: u.stats.hp * tough * (boss ? 2.2 : 1), attack: u.stats.attack * (boss ? 1.3 : 1) }
      u.hp = u.stats.hp; u.boss = boss
      waveOf.set(u.id, n)
      }
      budget -= r.stats.watt * (boss ? 1.5 : 1); room -= r.stats.count
      return true
    }
    if (n % 5 === 0) put(WAVE_POOL.length - BOSSES.length + ((n / 5 - 1) % BOSSES.length), true)
    do { if (!put(base + roll(n < 6 ? k.early : k.all.length), false)) break } while (budget > 60)
    Object.assign(s, { name: k.name, from: GATES[gate].name, nextAt: w.time + EVERY })
    next = plan(n + 1, gate)
    s.next = describe(next, n + 1)
  }

  return () => {
    const foes = w.units.filter(u => u.side === 1)
    const oldest = foes.reduce((n, u) => Math.min(n, waveOf.get(u.id) ?? n), s.wave + 1)
    if (oldest - 1 > s.cleared) {
      const me = w.players[0]
      me.watt = Math.min(wattMax(w, 0), me.watt + BONUS * (oldest - 1 - s.cleared))
      s.cleared = oldest - 1
      if (s.cleared === s.wave) s.nextAt = Math.min(s.nextAt, w.time + REST)
    }
    if (w.time >= s.nextAt) spawn()
    const idle = w.units.filter(u => u.side === 1 && u.order.t === 'idle').map(u => u.id)
    return idle.length ? [{ t: 'order', units: idle, order: { t: 'attackMove', to: w.map.bases[0] } }] : []
  }
}
