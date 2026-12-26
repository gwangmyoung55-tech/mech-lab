import './style.css'
import type { EnemyId } from './data/enemies.ts'
import { applyWin, loadSave, writeSave, type Save } from './progress.ts'
import { BASE_HP } from './sim/world.ts'
import { Sound } from './sound.ts'
import { mountBattle, type BattleOptions } from './ui/battle.ts'
import { mountLab } from './ui/lab.ts'
import { mountResult } from './ui/result.ts'

/** localStorage 접근 자체가 막힌 브라우저에서도 이번 접속 동안은 놀 수 있게 한다. */
function storage(): Storage {
  try { return localStorage } catch {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage
  }
}
const app = document.querySelector<HTMLElement>('#app')!, store = storage()
let save: Save = loadSave(store)
const sound = new Sound(store)
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => sound.unlock())
let close = (): void => {}

/** 자동 검사용 옵션. 개발 서버에서만 읽는다. */
function options(): BattleOptions {
  const q = new URLSearchParams(import.meta.env.DEV ? location.search : '')
  return { speed: Number(q.get('speed')) || 1, foeHp: Number(q.get('foeHp')) || BASE_HP }
}
function show(next: () => () => void): void { close(); close = next() }

const lab = (): void => show(() => mountLab(app, save, sound, battle, s => { save = s; writeSave(store, s) }))
const battle = (enemy: EnemyId): void => show(() => mountBattle(app, save.deck, enemy, sound, w => {
  sound.play(w.winner === 0 ? 'win' : 'lose')
  let unlocked: string[] = []
  if (w.winner === 0) { const r = applyWin(save, enemy); save = r.save; unlocked = r.unlocked; writeSave(store, save) }
  show(() => mountResult(app, w, enemy, unlocked, lab, () => battle(enemy)))
}, lab, options()))
lab()
