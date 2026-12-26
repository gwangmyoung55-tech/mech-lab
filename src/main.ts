import './style.css'
import type { Match } from './data/modes.ts'
import { applyResult, loadSave, openStorage, writeSave, type Save } from './progress.ts'
import { Sound } from './sound.ts'
import { loadPartModels } from './render/models.ts'
import { mountBattle, type BattleOptions } from './ui/battle.ts'
import { mountLab } from './ui/lab.ts'
import { mountResult } from './ui/result.ts'

const app = document.querySelector<HTMLElement>('#app')!, { store, works } = openStorage(() => localStorage)
let save: Save = loadSave(store)
const sound = new Sound(store)
for (const t of ['pointerdown', 'keydown']) addEventListener(t, () => sound.unlock())
let saved = works
let close = (): void => {}
const keep = (s: Save): boolean => { save = s; return (saved = works && writeSave(store, s)) }

/** 자동 검사용 옵션. 개발 서버에서만 읽는다. */
function options(): BattleOptions {
  const q = new URLSearchParams(import.meta.env.DEV ? location.search : '')
  return { speed: Number(q.get('speed')) || 1, foeHp: Number(q.get('foeHp')) || undefined }
}
function show(next: () => () => void): void { close(); close = next() }

const lab = (): void => show(() => mountLab(app, save, saved, sound, battle, keep))
const battle = (m: Match): void => show(() => mountBattle(app, save.deck, m, sound, w => {
  const r = applyResult(save, m, w)
  if (r.save !== save) keep(r.save)
  sound.play(w.winner === 0 || r.record ? 'win' : 'lose')
  show(() => mountResult(app, w, m, save.best[m.level], r.unlocked, r.record, saved, lab, () => battle(m)))
}, lab, options()))
/** src/models에 넣은 부품 모델을 먼저 읽는다. 없으면 바로 시작한다. */
void loadPartModels(import.meta.glob<string>('./models/*.glb', { query: '?url', import: 'default', eager: true })).finally(lab)
