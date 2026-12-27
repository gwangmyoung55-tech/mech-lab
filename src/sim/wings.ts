import { TRAITS } from '../data/parts.ts'
import { expose } from './bodies.ts'
import type { Hit } from './combat.ts'
import { damage } from './damage.ts'
import { free } from './legs.ts'
import { spotted } from './vision.ts'
import { sideOf, type SimEvent, type Unit, type Vec, type World } from './world.ts'

type LegAct = Extract<SimEvent, { t: 'leg' }>['act']
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)
const tell = (w: World, u: Unit, act: LegAct): void => { w.events.push({ t: 'leg', act, id: u.id, side: u.side, pos: { ...u.pos } }) }

// ── 나방 ────────────────────────────────────────────

/** 이번 틱에 날아간 나방이 보이는 적 지상 유닛 위에 있으면 폭탄을 떨어뜨리고, 땅에 닿은 폭탄을 터뜨린다. */
export function bomb(w: World, hits: Hit[]): void {
  w.bombs = w.bombs.filter(b => {
    if (w.time < b.at - 1e-9) return true
    for (const v of w.units) if (v.side !== sideOf(w, b.from) && !v.stats.air && !v.hop && gap(v.pos, b.pos) <= TRAITS.bombRadius)
      hits.push({ from: b.from, slot: b.slot, weapon: 'moth', air: true, target: v, amount: damage(TRAITS.bombDamage, 0, v.stats.armor), origin: b.pos, bounced: false })
    w.events.push({ t: 'leg', act: 'boom', id: b.by, side: sideOf(w, b.from), pos: { ...b.pos } })
    return false
  })
  for (const u of w.units) {
    if (u.leg !== 'moth' || u.flewAt !== w.time || w.time < u.bombReady - 1e-9) continue
    if (!w.units.some(v => v.side !== u.side && !v.stats.air && !v.hop && gap(v.pos, u.pos) <= TRAITS.bombAim && spotted(w, u.side, v))) continue
    u.bombReady = w.time + TRAITS.bombEvery
    w.bombs.push({ at: w.time + TRAITS.bombFall, from: u.owner, slot: u.slot, by: u.id, pos: { ...u.pos } })
    if (u.body === 'goblin') expose(w, u)
    tell(w, u, 'bomb')
  }
}

// ── 매미 ────────────────────────────────────────────

/** 앉거나 뜬다. 앉아 있는 동안에는 지상 유닛이다. */
export function perch(u: Unit, down: boolean): void {
  u.perched = down; u.riseAt = 0
  u.stats = { ...u.stats, air: !down, armor: u.stats.armor + (down ? 1 : -1) * TRAITS.perchArmor }
}
/** 틱이 끝난 뒤 한꺼번에 앉고 뜬다. 그래서 움직이는 순서와 상관없다. 바위 위와 공중전에서는 앉지 않는다. */
export function roost(w: World): void {
  for (const u of w.units) {
    if (u.leg !== 'cicada') continue
    if (u.perched) { if (u.riseAt && w.time >= u.riseAt - 1e-9) perch(u, false) }
    else if (u.still >= TRAITS.perchAfter - 1e-9 && !w.rules.airOnly && free(w, u.pos)) { perch(u, true); tell(w, u, 'perch') }
  }
}
