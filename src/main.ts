import './style.css'
import type { Match } from './data/modes.ts'
import { applyResult, loadSave, openStorage, writeSave, type Save } from './progress.ts'
import { Sound } from './sound.ts'
import { loadPartModels } from './render/models.ts'
import { mountBattle, type BattleOptions } from './ui/battle.ts'
import { mountShop } from './ui/shop.ts'
import { mountLab, type LabAt } from './ui/lab.ts'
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

const lab = (at?: LabAt): void => show(() => mountLab(app, save, saved, sound, battle, keep, shop, at))
const shop = (at: LabAt, id?: string): void => show(() => mountShop(app, save, saved, sound, at, id, lab, keep))
const battle = (m: Match): void => show(() => mountBattle(app, save.deck, m, sound, w => {
  const r = applyResult(save, m, w)
  keep(r.save)
  sound.play(w.winner === 0 || r.record ? 'win' : 'lose')
  show(() => mountResult(app, w, m, save.best[m.level], r.earned, save.coins, r.record, saved, () => lab(), () => { const slot = Math.max(0, save.deck.findIndex(b => b !== null)); shop({ slot, kind: 'leg', draft: { ...save.deck[slot] } }) }, () => battle(m)))
}, () => lab(), options()))
/** src/models에 넣은 부품 모델을 먼저 읽는다. 없으면 바로 시작한다. */
void loadPartModels(import.meta.glob<string>('./models/*.glb', { query: '?url', import: 'default', eager: true })).finally(() => lab())
