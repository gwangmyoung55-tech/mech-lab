import type { Vec } from './sim/world.ts'

/** 소리별 크기와 높낮이를 흔드는 폭. 자주 나는 소리일수록 작게 둔다. */
export const SOUNDS: Record<string, { gain: number; vary: number }> = {
  'shot-drill': { gain: 0.3, vary: 0.08 }, 'shot-rapid': { gain: 0.32, vary: 0.08 }, 'shot-twin': { gain: 0.45, vary: 0.07 },
  'shot-flak': { gain: 0.5, vary: 0.08 }, 'shot-sniper': { gain: 0.75, vary: 0.04 }, 'shot-mortar': { gain: 0.8, vary: 0.05 },
  'shot-shotgun': { gain: 0.6, vary: 0.06 }, 'shot-lance': { gain: 0.5, vary: 0.06 }, 'shot-leech': { gain: 0.4, vary: 0.06 }, 'shot-burst': { gain: 0.55, vary: 0.06 },
  'shot-beam': { gain: 0.2, vary: 0.03 }, 'shot-rockets': { gain: 0.55, vary: 0.05 }, 'shot-siege': { gain: 0.9, vary: 0.03 }, 'shot-aegis': { gain: 0.45, vary: 0.03 },
  'shot-flame': { gain: 0.28, vary: 0.08 }, 'shot-hammer': { gain: 0.65, vary: 0.05 }, 'shot-jammer': { gain: 0.35, vary: 0.08 }, 'shot-frost': { gain: 0.55, vary: 0.05 }, freeze: { gain: 0.5, vary: 0.08 },
  hit: { gain: 0.22, vary: 0.12 }, bounce: { gain: 0.3, vary: 0.12 }, 'blast-small': { gain: 0.7, vary: 0.1 }, 'base-rise': { gain: 0.5, vary: 0 }, 'base-down': { gain: 0.55, vary: 0 }, 'base-roll': { gain: 0.45, vary: 0 }, 'base-slam': { gain: 0.8, vary: 0.05 }, 'base-leap': { gain: 0.5, vary: 0 }, 'blast-big': { gain: 1, vary: 0.05 },
  'shot-harpoon': { gain: 0.5, vary: 0.06 }, hook: { gain: 0.45, vary: 0.08 }, 'shot-scythe': { gain: 0.45, vary: 0.08 }, 'shot-popgun': { gain: 0.35, vary: 0.1 }, 'shot-saw': { gain: 0.2, vary: 0.1 }, 'shot-fist': { gain: 0.55, vary: 0.05 }, 'shot-tracker': { gain: 0.5, vary: 0.05 }, 'shot-wave': { gain: 0.22, vary: 0.05 }, parry: { gain: 0.5, vary: 0.08 }, slam: { gain: 0.6, vary: 0.06 },
  buy: { gain: 0.5, vary: 0 }, signal: { gain: 0.45, vary: 0 }, capture: { gain: 0.6, vary: 0 }, lost: { gain: 0.6, vary: 0 }, produce: { gain: 0.5, vary: 0.04 }, 'skill-charge': { gain: 0.5, vary: 0 }, 'skill-refund': { gain: 0.5, vary: 0 }, 'skill-recall': { gain: 0.6, vary: 0 }, 'skill-root': { gain: 0.6, vary: 0 },
  hop: { gain: 0.4, vary: 0.08 }, dig: { gain: 0.35, vary: 0.1 }, ram: { gain: 0.6, vary: 0.06 }, guard: { gain: 0.35, vary: 0.1 }, mark: { gain: 0.35, vary: 0.03 }, turret: { gain: 0.6, vary: 0.06 }, rage: { gain: 0.5, vary: 0.06 }, shut: { gain: 0.5, vary: 0.05 }, open: { gain: 0.35, vary: 0.05 }, thorn: { gain: 0.3, vary: 0.1 }, crack: { gain: 0.4, vary: 0.06 }, drum: { gain: 0.35, vary: 0.02 }, reveal: { gain: 0.35, vary: 0.05 }, scrap: { gain: 0.35, vary: 0.05 }, launch: { gain: 0.2, vary: 0.08 }, 'shot-drone': { gain: 0.12, vary: 0.1 }, bomb: { gain: 0.45, vary: 0.1 }, perch: { gain: 0.35, vary: 0.08 }, web: { gain: 0.3, vary: 0.1 }, shed: { gain: 0.5, vary: 0.05 }, burn: { gain: 0.4, vary: 0.1 }, denied: { gain: 0.4, vary: 0 }, alarm: { gain: 0.55, vary: 0 }, win: { gain: 0.7, vary: 0 }, lose: { gain: 0.7, vary: 0 }, equip: { gain: 0.6, vary: 0.04 }, select: { gain: 0.35, vary: 0.04 },
}

export type Settings = { volume: number; muted: boolean }
const KEY = 'mech-lab-sound'
export function loadSettings(s: Storage): Settings {
  try {
    const x = JSON.parse(s.getItem(KEY) ?? 'null') as Partial<Settings> | null
    if (x && typeof x.volume === 'number' && x.volume >= 0 && x.volume <= 1 && typeof x.muted === 'boolean') return { volume: x.volume, muted: x.muted }
  } catch { /* 기본값으로 */ }
  return { volume: 0.7, muted: false }
}
export function saveSettings(s: Storage, x: Settings): void { try { s.setItem(KEY, JSON.stringify(x)) } catch { /* 이번 접속 동안만 유지된다 */ } }

/** 동시에 나는 소리의 수를 막는다. */
export class Voices {
  private on: { name: string; end: number }[] = []
  take(name: string, now: number, dur: number): boolean {
    this.on = this.on.filter(v => v.end > now)
    if (this.on.length >= 24 || this.on.filter(v => v.name === name).length >= 4) return false
    this.on.push({ name, end: now + dur })
    return true
  }
}

/** 화면 중심에서 본 소리의 크기와 좌우 위치. distance는 카메라 거리 */
export function hear(at: Vec, focus: Vec, distance: number): { gain: number; pan: number } {
  const dx = at.x - focus.x, d = Math.hypot(dx, at.y - focus.y) / (distance * 0.65)
  return { gain: 1 / (1 + d * d), pan: Math.max(-1, Math.min(1, dx / distance)) * 0.8 }
}

export class Sound {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private buffers = new Map<string, AudioBuffer>()
  private voices = new Voices()
  private dead = false
  readonly settings: Settings
  constructor(private store: Storage) { this.settings = loadSettings(store) }

  /** 브라우저는 사용자가 누른 뒤에만 소리를 허락한다. 첫 클릭이나 키 입력에서 부른다. */
  unlock(): void {
    if (this.dead) return
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); return }
    try {
      const ctx = new AudioContext(), limit = ctx.createDynamicsCompressor()
      limit.threshold.value = -10; limit.ratio.value = 12; limit.attack.value = 0.002; limit.release.value = 0.12
      this.master = ctx.createGain()
      this.master.connect(limit).connect(ctx.destination)
      this.ctx = ctx
      this.apply()
      for (const name in SOUNDS) fetch(`${import.meta.env.BASE_URL}sounds/${name}.mp3`)
        .then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer() })
        .then(b => ctx.decodeAudioData(b)).then(b => { this.buffers.set(name, b) })
        .catch(() => {}) // 못 읽은 소리는 나지 않을 뿐 게임은 이어진다
    } catch { this.dead = true }
  }
  play(name: string, at: { gain: number; pan: number } = { gain: 1, pan: 0 }): void {
    const { ctx, master } = this, buffer = this.buffers.get(name), s = SOUNDS[name]
    if (!ctx || !master || !buffer || !s || this.settings.muted || ctx.state !== 'running' || at.gain < 0.03) return
    if (!this.voices.take(name, ctx.currentTime, buffer.duration)) return
    const src = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner()
    src.buffer = buffer
    src.playbackRate.value = 1 + (Math.random() * 2 - 1) * s.vary
    gain.gain.value = s.gain * at.gain; pan.pan.value = at.pan
    src.connect(gain).connect(pan).connect(master)
    src.start()
  }
  set(x: Partial<Settings>): void { Object.assign(this.settings, x); saveSettings(this.store, this.settings); this.apply() }
  /** 귀에는 제곱에 가깝게 들려서, 막대의 가운데가 절반쯤으로 들리게 맞춘다. */
  private apply(): void { if (this.master) this.master.gain.value = this.settings.muted ? 0 : this.settings.volume ** 2 * 1.6 }
}
