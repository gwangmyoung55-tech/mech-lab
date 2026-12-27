import { sideOf, type Command, type Vec, type Who, type World } from './world.ts'

export type SignalKind = 'attack' | 'guard'
export type Signal = { kind: SignalKind; at: Vec; by: Who; time: number }
/** 신호를 받은 동료의 답. go 지금 감, soon 모아서 감, busy 자기 기지가 급함, none 보낼 유닛이 없음 */
export type Reply = 'go' | 'soon' | 'busy' | 'none'
export const SIGNALS: Record<SignalKind, { name: string; time: number }> = { attack: { name: '여기 공격', time: 40 }, guard: { name: '지켜 줘', time: 20 } }
/** 다시 신호하기까지(초) */
export const SIGNAL_REST = 10

/** 신호를 보낼 수 없는 이유. 보낼 수 있으면 null */
export function signalProblem(w: World, who: Who): string | null {
  if (!w.players.some((p, i) => i !== who && p.side === sideOf(w, who))) return '함께 싸우는 동료가 없어요.'
  const last = w.signals.filter(s => s.by === who).at(-1)
  return last && w.time - last.time < SIGNAL_REST - 1e-9 ? '신호는 10초에 한 번 보낼 수 있어요.' : null
}
export function sendSignal(w: World, who: Who, c: Extract<Command, { t: 'signal' }>): void {
  if (signalProblem(w, who)) return
  w.signals = [...w.signals.filter(s => w.time - s.time < 60), { kind: c.kind, at: { ...c.at }, by: who, time: w.time }]
  w.events.push({ t: 'signal', who, side: sideOf(w, who), kind: c.kind, at: { ...c.at } })
}
