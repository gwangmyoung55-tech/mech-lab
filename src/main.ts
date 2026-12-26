import './style.css'
import type { EnemyId } from './data/enemies.ts'
import { applyWin, loadSave, openStorage, writeSave, type Save } from './progress.ts'
import { BASE_HP } from './sim/world.ts'
import { mountBattle, type BattleOptions } from './ui/battle.ts'
import { mountLab } from './ui/lab.ts'
import { mountResult } from './ui/result.ts'

const app = document.querySelector<HTMLElement>('#app')!, { store, works } = openStorage(() => localStorage)
let save: Save = loadSave(store)
let saved = works
let close = (): void => {}
const keep = (s: Save): boolean => { save = s; return (saved = works && writeSave(store, s)) }

/** 자동 검사용 옵션. 개발 서버에서만 읽는다. */
function options(): BattleOptions {
  const q = new URLSearchParams(import.meta.env.DEV ? location.search : '')
  return { speed: Number(q.get('speed')) || 1, foeHp: Number(q.get('foeHp')) || BASE_HP }
}
function show(next: () => () => void): void { close(); close = next() }

const lab = (): void => show(() => mountLab(app, save, saved, battle, keep))
const battle = (enemy: EnemyId): void => show(() => mountBattle(app, save.deck, enemy, w => {
  let unlocked: string[] = []
  if (w.winner === 0) { const r = applyWin(save, enemy); unlocked = r.unlocked; keep(r.save) }
  show(() => mountResult(app, w, enemy, unlocked, saved, lab, () => battle(enemy)))
}, lab, options()))
lab()
