import { explodes, steady } from '../sim/combat.ts'
import { isVisible, secret } from '../sim/vision.ts'
import type { Side, Vec, World } from '../sim/world.ts'
import { hear, type Sound } from '../sound.ts'

/** 한 틱에 일어난 일을 들려준다. 안개 속에서 난 소리는 들리지 않는다. */
export function playEvents(sound: Sound, w: World, me: Side, focus: Vec, distance: number, all = false): void {
  const at = (name: string, p: Vec, mine: boolean) => { if (mine || all || isVisible(w, me, p)) sound.play(name, hear(p, focus, distance)) }
  const marked = (id: number | null) => w.units.some(u => u.id === id && u.side !== me && w.time < u.markedUntil)
  let drums = 0
  for (const e of w.events) {
    if ((e.t === 'leg' || e.t === 'body') && secret(w, me, e.id)) continue // 숨은 적의 발소리는 새지 않는다
    if (e.t === 'shot') at(e.weapon === 'base' ? 'shot-twin' : `shot-${e.weapon}`, e.from, e.side === me || marked(e.by))
    else if (e.t === 'hit' && steady(e.weapon)) continue // 0.25초마다 닿아 발사음으로 충분하다
    else if (e.t === 'hit') { if (e.bounced) at('bounce', e.to, e.side === me || marked(e.target)); else if (!explodes(e.weapon)) at('hit', e.to, e.side === me || marked(e.target)) }
    else if (e.t === 'death') at(e.watt >= 400 ? 'blast-big' : 'blast-small', e.pos, e.side === me || e.marked)
    else if (e.t === 'body' && e.act === 'drum') { if (!drums++) at('drum', e.pos, e.side === me || marked(e.id)) } // 북이 여럿이어도 박자는 하나
    else if (e.t === 'body' && e.act !== 'fold' && e.act !== 'aim' && e.act !== 'taunt') at(e.act, e.pos, e.side === me || marked(e.id))
    else if (e.t === 'leg') at({ hop: 'hop', land: 'dig', dig: 'dig', dash: 'hop', ram: 'ram', crash: 'blast-big', web: 'web', shed: 'shed', bomb: 'launch', boom: 'bomb', perch: 'perch', rise: 'hop', hook: 'hook', slam: 'slam' }[e.act], e.pos, e.side === me)
    else if (e.t === 'parry') at('parry', e.at, e.side === me)
    else if (e.t === 'warn' || e.t === 'body') continue
    else if (e.t === 'scrap') { if (e.who === 0) at('scrap', e.pos, true) }
    else if (e.t === 'ward') at('shot-aegis', e.pos, e.side === me)
    else if (e.t === 'fire') at('burn', e.pos, false)
    else if (e.t === 'fall') at('blast-big', e.at, true)
    else if (e.t === 'base') { const name = { rise: w.players[e.who].kit.way === 'leap' ? 'base-leap' : 'base-rise', down: w.players[e.who].kit.way === 'leap' ? '' : 'base-down', land: '', roll: 'base-roll', park: 'shut', slam: 'base-slam' }[e.act]; if (name) at(name, e.at, true) }
    else if (e.t === 'mine') { if (e.act === 'boom') at('blast-small', e.pos, e.side === me); else if (e.side === me) at('perch', e.pos, false) }
    else if (e.t === 'signal') { if (e.side === me) sound.play('signal') }
    else if (e.t === 'plant') { if (e.side === me) sound.play('capture'); else if (e.was === me) sound.play('lost') }
    else if (e.t === 'reply') continue
    else if (e.side === me && e.skill !== 'root' && e.skill !== 'recall') sound.play(`skill-${e.skill}`)
    else at(`skill-${e.skill}`, e.at, e.side === me)
  }
}
