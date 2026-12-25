import './style.css'
import { loadSave, writeSave, type Save } from './progress.ts'
import { mountLab } from './ui/lab.ts'

/** localStorage 접근 자체가 막힌 브라우저에서도 이번 접속 동안은 놀 수 있게 한다. */
function storage(): Storage {
  try { return localStorage } catch {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } as unknown as Storage
  }
}
const app = document.querySelector<HTMLElement>('#app')!, store = storage()
const save: Save = loadSave(store)
let close = (): void => {}

function lab(): void {
  close()
  close = mountLab(app, save, () => {}, s => { writeSave(store, s) })
}
lab()
