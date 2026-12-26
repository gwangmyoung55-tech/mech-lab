import { ENEMIES, type EnemyId } from './data/enemies.ts'
import { STARTING_PARTS, UNLOCK_ORDER } from './data/parts.ts'
import { assemble, type Build } from './sim/assembly.ts'
import { DECK_SIZE } from './sim/world.ts'

export type Save = { v: 1; owned: string[]; deck: (Build | null)[]; beaten: EnemyId[] }
const KEY = 'mech-lab'

export const defaultSave = (): Save => ({
  v: 1, owned: [...STARTING_PARTS], beaten: [],
  deck: [
    { leg: 'hopper', body: 'herald', weapon: 'twin', support: 'saver' },
    { leg: 'biped', body: 'porter', weapon: 'twin' },
    { leg: 'biped', body: 'watchtower', weapon: 'mortar' },
    null, null, null,
  ],
})

function cleanBuild(x: unknown, owned: string[]): Build | null {
  if (typeof x !== 'object' || x === null) return null
  const { leg, body, weapon, support } = x as Record<string, unknown>
  if (typeof leg !== 'string' || typeof body !== 'string' || typeof weapon !== 'string') return null
  const b: Build = { leg, body, weapon }
  if (typeof support === 'string') b.support = support
  return Object.values(b).every(id => owned.includes(id)) && assemble(b).ok ? b : null
}

export function loadSave(s: Storage): Save {
  try {
    const x = JSON.parse(s.getItem(KEY) ?? 'null') as Partial<Save> | null
    if (!x || x.v !== 1 || !Array.isArray(x.owned) || !Array.isArray(x.deck) || !Array.isArray(x.beaten)) return defaultSave()
    const saved = x.owned, deck = x.deck, beaten = x.beaten
    const owned = [...STARTING_PARTS, ...UNLOCK_ORDER.filter(id => saved.includes(id))]
    return {
      v: 1, owned,
      deck: Array.from({ length: DECK_SIZE }, (_, i) => cleanBuild(deck[i], owned)),
      beaten: (Object.keys(ENEMIES) as EnemyId[]).filter(id => beaten.includes(id)),
    }
  } catch {
    return defaultSave()
  }
}

/** 저장소를 연다. 막힌 브라우저에서도 이번 접속 동안은 놀 수 있게 메모리로 대신한다. */
export function openStorage(get: () => Storage): { store: Storage; works: boolean } {
  let store: Storage
  try { store = get() } catch {
    const m = new Map<string, string>()
    return { store: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage, works: false }
  }
  try { store.setItem(`${KEY}-test`, '1'); store.removeItem(`${KEY}-test`); return { store, works: true } } catch { return { store, works: false } }
}

export function writeSave(s: Storage, x: Save): boolean {
  try { s.setItem(KEY, JSON.stringify(x)); return true } catch { return false }
}

export function applyWin(x: Save, enemy: EnemyId): { save: Save; unlocked: string[] } {
  const first = !x.beaten.includes(enemy)
  const unlocked = UNLOCK_ORDER.filter(id => !x.owned.includes(id)).slice(0, first ? 2 : 1)
  return { save: { ...x, owned: [...x.owned, ...unlocked], beaten: first ? [...x.beaten, enemy] : x.beaten }, unlocked }
}
