import { ENEMIES, type EnemyId, type Habit, type Style } from '../data/enemies.ts'
import { LEVELS, type Brain } from '../data/modes.ts'
import { commanded } from './bodies.ts'
import { assemble, type UnitStats } from './assembly.ts'
import { damage } from './damage.ts'
import { costProblem, SKILLS } from './skills.ts'
import { aloft, flyProblem, landProblem } from './flight.ts'
import { holds, onPlant } from './power.ts'
import { SIGNALS, type Reply } from './signals.ts'
import { edge, focus, rate, stepBack } from './tactics.ts'
import { visibleEnemies } from './vision.ts'
import { BASE_ARMOR, foeBases, hasBase, maxBaseHp, nearestFoeBase, SP_LIMIT, TICK, unitCap, wattMax, type Command, type Unit, type Vec, type Who, type World, seats } from './world.ts'

const THINK = 0.5
/** 이만큼(초) 지난 정찰 기록은 잊는다. */
const MEMORY = 60
const HURT = 0.35
/** 치던 기지의 체력이 이 비율 아래면 돌아가지 않고 마저 부순다. */
const FINISH = 0.15
const USUAL: Habit = { split: 0.3, raid: 0.3, nerve: 0.45 }
const gap = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y)

/** 지금까지 본 적을 상대로 와트당 얼마나 잘 싸울지. 상대 기지도 표적 하나로 친다. */
function worth(s: UnitStats, foes: UnitStats[]): number {
  const dps = (armor: number, air: boolean) => ((air ? s.hitsAir : s.hitsGround) ? damage(s.attack, s.pierce, armor) * rate(s) * (s.splash ? 1.6 : 1) : 0)
  const deal = (dps(BASE_ARMOR, false) + foes.reduce((n, f) => n + dps(f.armor, f.air), 0)) / (foes.length + 1)
  const take = foes.reduce((n, f) => n + ((s.air ? f.hitsAir : f.hitsGround) ? damage(f.attack, f.pierce, s.armor) * rate(f) * (f.splash ? 1.6 : 1) : 0), 4) / (foes.length + 1)
  return Math.sqrt((deal * (s.hp + s.shield)) / take) * (1 + s.range / 20) / s.watt
}

/** 이만큼 봤고, 그 가운데 이 비율 넘게 같은 무기면 한 가지로 몰린 부대로 본다. */
const CROWD = { seen: 4, share: 0.75 }
/** 본 적이 거의 한 가지 무기인지. 그러면 섞어 만들지 않고 맞상대 유닛에 몰아서 만든다. */
export function oneSided(weapons: string[]): boolean {
  const count = new Map<string, number>()
  for (const id of weapons) count.set(id, (count.get(id) ?? 0) + 1)
  return weapons.length >= CROWD.seen && Math.max(...count.values()) >= weapons.length * CROWD.share
}

/** 플레이어와 같은 정보(자기 상태, 보이는 적, 기지 위치)만 보고 명령을 만든다. */
export function createController(style: Style, who: Who, brain: Brain = LEVELS.normal): (w: World) => Command[] {
  /** 협곡의 오른쪽에서 시작했는지. 기지가 옮겨 가도 들르는 길은 바뀌지 않는다. */
  let east: boolean | null = null
  let slot = -1, wave = style.wave, thinkAt = 0, rootAt = 15, raidAt = 0, waves = 0, wary = false
  /** 출정한 유닛과 그 부대가 다음에 들를 곳 */
  const marching = new Map<number, Vec[]>()
  /** 출정한 유닛이 노리는 기지의 주인 */
  const aims = new Map<number, Who>()
  /** 동료의 신호: 어디까지 들었는지, 공격할 곳, 지키러 간 유닛과 돌아올 시각 */
  let heard = -1, push: { at: Vec; until: number } | null = null
  const guards = new Map<number, number>()
  const met = new Map<number, { stats: UnitStats; weapon: string; at: number }>()
  const habit = style.habit ?? USUAL
  /** 함께 떠난 부대의 번호 */
  const squads = new Map<number, number>()
  /** 잠깐 다른 명령을 받은 유닛이 이어서 갈 곳 */
  const resume = new Map<number, Vec>()
  /** 잇달아 물러난 횟수. 끝없이 물러나기만 하지 않게 센다. */
  let fled = 0

  const choose = (w: World): number => {
    const { deck } = w.players[who]
    const crowd = oneSided([...met.values()].map(m => m.weapon))
    // 네 번에 한 번은 평소 비율대로 만들어 정찰병 같은 역할이 사라지지 않게 한다. 한 가지로 몰린 적에게는 덜 그런다.
    if (!brain.smart || !met.size || w.rng() < (crowd ? 0.1 : 0.25)) return style.cycle[Math.floor(w.rng() * style.cycle.length)]
    const foes = [...met.values()].map(m => m.stats)
    const odds = deck.map(b => { const r = b && assemble(b); return r?.ok ? worth(r.stats, foes) ** (crowd ? 8 : 3) : 0 })
    let roll = w.rng() * odds.reduce((a, b) => a + b, 0)
    return Math.max(0, odds.findIndex(o => o > 0 && (roll -= o) <= 0))
  }

  /** 칠 기지. 가깝고 약한 곳을, 각개전투에서는 나를 때린 곳도 노린다. 상대가 사람인지는 모른다. */
  const pickBase = (w: World): Who => {
    const p = w.players[who], home = w.map.bases[who], up = foeBases(w, p.side)
    if (up.length <= 1) return up[0] ?? w.players.findIndex(q => q.side !== p.side)
    const score = (i: Who): number => {
      const q = w.players[i], crowd = q.struckAt.filter((t, by) => by !== who && w.time - t < 15).length
      return gap(home, w.map.bases[i]) * (0.45 + (0.55 * q.baseHp) / maxBaseHp(w, i)) * (0.85 + w.rng() * 0.3)
        * (w.rules.ffa ? (w.time - p.hurtAt[i] < 60 ? 0.7 : 1) * (crowd >= 2 ? 1.6 : 1) : 1)
    }
    return up.map(i => ({ i, s: score(i) })).reduce((a, b) => (b.s < a.s ? b : a)).i
  }

  /** 기지가 위험한 동료가 있으면 그 기지에 들러서 간다. */
  const helpAlly = (w: World, foes: Unit[]): Vec[] => {
    const at = w.players.findIndex((q, i) => i !== who && q.side === w.players[who].side && hasBase(w, i) && seats(foes.filter(f => gap(f.pos, w.map.bases[i]) < 12)) >= 2)
    return at < 0 ? [] : [{ x: w.map.bases[at].x + w.map.bases[at].face.x * 4, y: w.map.bases[at].y + w.map.bases[at].face.y * 4 }]
  }

  /** 세 번에 한 번은 우리 것이 아닌 가까운 발전소에 들러 간다. 차지할 지상 유닛이 있어야 한다. */
  const seize = (w: World, us: Unit[]): Vec[] => {
    const open = w.plants.filter(p => p.side !== w.players[who].side)
    if (waves % 3 || !open.length || us.filter(holds).length < 2) return []
    return [open.reduce((a, b) => (gap(b.at, us[0].pos) < gap(a.at, us[0].pos) ? b : a)).at]
  }

  /** 상대 기지와 보이는 적에게서 멀고, 가까이 날아가 내릴 수 있는 곳. 지금 자리보다 앞으로는 나가지 않는다. */
  const refuge = (w: World, home: Vec, goal: Vec, foes: Unit[]): Vec | null => {
    const spots: { at: Vec; s: number }[] = [], from = gap(home, goal)
    for (let y = 3; y < w.map.height - 2; y += 3) for (let x = 3; x < w.map.width - 2; x += 3) {
      const at = { x, y }, trip = gap(at, home), far = gap(at, goal), safe = Math.min(16, ...foes.map(f => gap(f.pos, at)))
      if (trip >= 7 && trip <= 22 && far >= from - 2 && safe >= 12) spots.push({ at, s: far + safe - trip * 0.5 })
    }
    return spots.sort((a, b) => b.s - a.s).find(p => !landProblem(w, who, p.at))?.at ?? null
  }

  /** 싸우는 중의 손놀림: 달라붙은 적에게서 떨어지고, 약해진 적을 함께 쏜다. 끝나면 가던 길로 돌아간다. */
  const micro = (mine: Unit[], foes: Unit[], out: Command[], send: (us: Unit[], to: Vec) => void) => {
    // 이번에 새로 받은 명령이 있으면 그것이 지금 할 일이다. 물러나거나 소환된 유닛은 건드리지 않는다.
    const told = new Map(out.flatMap(c => (c.t === 'order' ? c.units.map((id): [number, Vec | null] => [id, c.order.t === 'attackMove' ? c.order.to : null]) : [])))
    for (const id of told.keys()) resume.delete(id)
    const ready = mine.filter(u => (told.has(u.id) ? told.get(u.id) !== null : u.order.t === 'idle' || u.order.t === 'attackMove' || resume.has(u.id)))
    const from = (u: Unit): Vec => told.get(u.id) ?? resume.get(u.id) ?? (u.order.t === 'attackMove' ? u.order.to : { ...u.pos }), busy = new Set<number>()
    for (const u of ready) {
      const to = stepBack(u, foes)
      if (!to) continue
      resume.set(u.id, from(u)); busy.add(u.id)
      out.push({ t: 'order', units: [u.id], order: { t: 'move', to } })
    }
    const hit = focus(ready.filter(u => !busy.has(u.id)), foes)
    if (hit) {
      const fresh = hit.by.filter(u => u.order.t !== 'attack' || u.order.target !== hit.foe.id)
      for (const u of hit.by) { resume.set(u.id, from(u)); busy.add(u.id) }
      if (fresh.length) out.push({ t: 'order', units: fresh.map(u => u.id), order: { t: 'attack', target: hit.foe.id } })
    }
    for (const u of ready) if (resume.has(u.id) && !busy.has(u.id)) { send([u], resume.get(u.id)!); resume.delete(u.id) }
  }

  /** 기지로 가는 길의 가운데에서 한쪽으로 크게 벗어난 자리. 맵 안쪽으로 맞춘다. */
  const flank = (w: World, to: Vec, turn: 1 | -1): Vec => {
    const from = w.map.bases[who], d = gap(from, to) || 1, wide = Math.min(w.map.width, w.map.height) * 0.42
    const x = (from.x + to.x) / 2 - ((to.y - from.y) / d) * wide * turn, y = (from.y + to.y) / 2 + ((to.x - from.x) / d) * wide * turn
    return { x: Math.min(w.map.width - 2.5, Math.max(2.5, x)), y: Math.min(w.map.height - 2.5, Math.max(2.5, y)) }
  }

  return w => {
    if (w.time + TICK / 2 < thinkAt) return []
    thinkAt = w.time + THINK
    const p = w.players[who], { side } = p, home = w.map.bases[who], goal = nearestFoeBase(w, side, home)
    if (p.out && w.rules.ffa) return []
    const mine = w.units.filter(u => u.owner === who && commanded(u)), foes = visibleEnemies(w, side)
    const out: Command[] = [], skills = brain.skills && w.rules.skills
    const send = (us: Unit[], to: Vec) => { if (us.length) out.push({ t: 'order', units: us.map(u => u.id), order: { t: 'attackMove', to } }) }
    east ??= home.face.x < 0
    const flip = (v: Vec): Vec => (!east ? v : { x: w.map.width - v.x, y: v.y })
    let watt = p.watt

    if (brain.smart) {
      for (const f of foes) { if (f.hive !== null) continue; met.set(f.id, { stats: f.stats, weapon: f.weapon, at: w.time }); wary ||= f.stats.splash > 0 && f.stats.hitsGround }
      for (const [id, m] of met) if (w.time - m.at > MEMORY) met.delete(id)
    }

    // 생산
    for (let n = Math.ceil(seats(mine)); n < unitCap(w, who) && !aloft(p); n++) {
      if (slot < 0) slot = choose(w)
      const build = p.deck[slot], r = build && assemble(build)
      if (!r || !r.ok || r.stats.watt > watt) break
      watt -= r.stats.watt
      out.push({ t: 'produce', slot })
      slot = -1
    }

    // 피난: 기지가 반 넘게 부서진 뒤 공격이 멎은 틈에 더 외진 곳으로 옮긴다. 둘러싸인 채 뜨면 쏘지도 만들지도 못해 오히려 진다.
    if (brain.skills && p.baseHp < maxBaseHp(w, who) * 0.5 && w.time - Math.max(...p.struckAt) < 40 && !flyProblem(w, who) && !foes.some(f => gap(f.pos, home) < 16)) {
      const to = refuge(w, home, goal, foes)
      if (to) out.push({ t: 'fly', to })
    }

    // 봉쇄: 교전 중 뭉친 적에게
    if (skills && w.time >= rootAt && watt >= SKILLS.root.watt && p.sp + SKILLS.root.sp <= SP_LIMIT) {
      const hot = foes.find(f => seats(foes.filter(g => gap(f.pos, g.pos) <= SKILLS.root.radius)) >= 3 && seats(mine.filter(m => gap(m.pos, f.pos) < 9)) >= 3)
      if (hot) { out.push({ t: 'skill', skill: 'root', at: { ...hot.pos } }); watt -= SKILLS.root.watt; rootAt = w.time + 25 }
    }
    // 즉시 충전: 와트가 바닥났고 이미 쉬는 중이 아닐 때, SP의 절반까지만
    if (skills && watt < 120 && w.time > 80 && w.time >= p.wattPausedUntil && p.sp <= SP_LIMIT / 2 && wattMax(w, who) - watt > 800)
      out.push({ t: 'skill', skill: 'charge' })

    // 후퇴: 크게 다친 유닛은 기지로 물러났다가 모이면 와트로 되돌린다.
    const hurt = brain.smart && !p.out ? mine.filter(u => u.hp <= u.stats.hp * HURT) : []
    const flee = hurt.filter(u => gap(u.pos, home) > 9 && gap(u.pos, goal) > 12 && u.order.t !== 'move' && foes.some(f => gap(f.pos, u.pos) < 14))
    for (const u of flee) marching.delete(u.id)
    if (flee.length) out.push({ t: 'order', units: flee.map(u => u.id), order: { t: 'move', to: { x: home.x + home.face.x * 5, y: home.y + home.face.y * 5 } } })
    const spent = hurt.filter(u => gap(u.pos, home) <= 9)
    if (skills && spent.reduce((n, u) => n + u.stats.watt, 0) >= 500 && !costProblem(w, who, 'refund')) out.push({ t: 'skill', skill: 'refund', units: spent.map(u => u.id) })

    // 방어와 출정
    const alive = new Set(mine.map(u => u.id)), away = new Set(flee.map(u => u.id))
    for (const m of [marching, aims, guards, squads, resume]) for (const id of m.keys()) if (!alive.has(id)) m.delete(id)
    for (const [id, until] of guards) if (w.time >= until) { guards.delete(id); send(mine.filter(u => u.id === id), { x: home.x + home.face.x * 5, y: home.y + home.face.y * 5 }) }
    const front = { x: home.x + home.face.x * 5, y: home.y + home.face.y * 5 }, baseLeft = (i: Who): number => w.players[i].baseHp / maxBaseHp(w, i)
    const quit = (us: Unit[]) => { for (const u of us) for (const m of [marching, aims, guards, squads, resume]) m.delete(u.id) }
    /** 치던 기지를 곧 부술 수 있는지 */
    const finishing = (u: Unit): boolean => { const a = aims.get(u.id); return a !== undefined && hasBase(w, a) && baseLeft(a) < Math.min(FINISH, baseLeft(who)) && gap(u.pos, w.map.bases[a]) < 12 }

    // 기지 방어: 침입한 적을 막을 만큼, 나가 있는 부대를 가까운 순서로 불러들인다.
    const struck = !p.out && w.time - Math.max(...p.struckAt) < 3
    const raiders = p.out ? [] : foes.filter(f => gap(f.pos, home) < (struck ? 18 : 15))
    if (struck || seats(raiders) >= 2 || raiders.some(f => gap(f.pos, home) < 10)) {
      const near = mine.filter(u => !away.has(u.id) && !guards.has(u.id) && (!marching.has(u.id) || gap(u.pos, home) < 12))
      const field = mine.filter(u => !near.includes(u) && !away.has(u.id) && !finishing(u)).sort((a, b) => gap(a.pos, home) - gap(b.pos, home)), called: Unit[] = []
      const enough = () => (raiders.length ? edge([...near, ...called], raiders) >= 1.3 : seats(near) + seats(called) >= 4)
      while (field.length && !enough()) called.push(field.shift()!)
      quit([...near, ...called])
      send(called, raiders[0]?.pos ?? front)
      // 멀리 있는 부대는 소환으로 한꺼번에 데려온다.
      const pack = (u: Unit) => mine.filter(m => gap(m.pos, u.pos) <= SKILLS.recall.radius - 0.1)
      const far = brain.smart && skills && struck && watt >= SKILLS.recall.watt && !costProblem(w, who, 'recall') ? called.filter(u => gap(u.pos, home) > 18 && seats(pack(u)) >= 3) : []
      if (far.length) {
        const at = far.reduce((a, b) => (seats(pack(b)) > seats(pack(a)) ? b : a))
        quit(pack(at)); watt -= SKILLS.recall.watt
        out.push({ t: 'skill', skill: 'recall', at: { ...at.pos } })
      }
    }

    // 부대 후퇴: 크게 불리한 싸움에서는 다 잃기 전에 물러나 다시 모은다.
    const reached = [...marching.keys()].some(id => { const u = mine.find(m => m.id === id), a = aims.get(id); return !!u && a !== undefined && gap(u.pos, w.map.bases[a]) < 6 })
    if (reached) fled = 0
    if (brain.regroup && !p.out && fled < 2) for (const n of new Set(squads.values())) {
      const us = mine.filter(u => squads.get(u.id) === n && marching.has(u.id) && !away.has(u.id))
      const against = foes.filter(f => us.some(u => gap(u.pos, f.pos) < 11))
      if (seats(against) < 2 || us.some(finishing)) continue
      const mates = w.units.filter(u => u.side === side && us.some(m => m === u || gap(m.pos, u.pos) < 9))
      if (edge(mates, against) >= habit.nerve || us.every(u => gap(u.pos, home) < 12)) continue
      quit(us); fled++
      for (const u of us) away.add(u.id)
      out.push({ t: 'order', units: us.map(u => u.id), order: { t: 'move', to: front } })
      wave = Math.min(unitCap(w, who) - 1, wave + 2)
    }

    const idleHome = mine.filter(u => !marching.has(u.id) && !away.has(u.id) && !guards.has(u.id) && u.order.t !== 'move')
    const threat = foes.filter(f => gap(f.pos, home) < 15).sort((a, b) => gap(a.pos, home) - gap(b.pos, home))[0]

    // 동료의 신호에 답하고 따른다. 답은 실제로 할 일과 같다.
    for (const s of w.signals) {
      if (s.time <= heard || s.by === who || w.players[s.by].side !== side) continue
      heard = s.time
      const field = mine.filter(u => marching.has(u.id) && !away.has(u.id))
      let say: Reply = 'busy'
      if (!threat && s.kind === 'attack') {
        say = field.length || idleHome.length > 1 ? 'go' : 'soon'
        push = { at: s.at, until: w.time + (say === 'go' ? SIGNALS.attack.time : 60) }
        for (const u of field) marching.set(u.id, [w.map.bases[aims.get(u.id) ?? pickBase(w)]])
        send(field, s.at)
      } else if (!threat) {
        say = idleHome.length ? 'go' : 'none'
        for (const u of idleHome) guards.set(u.id, w.time + SIGNALS.guard.time)
        send(idleHome, s.at)
      }
      out.push({ t: 'reply', say })
    }
    if (push && w.time > push.until) push = null
    const free = idleHome.filter(u => !guards.has(u.id))
    // 습격: 상대 부대가 기지를 비우고 멀리 나온 것이 보이면 적은 수로도 비켜 가서 친다.
    let raid: { aim: Who; via: Vec } | null = null
    if (brain.smart && !threat && !struck && !p.out && !push && w.time >= raidAt && seats(free) >= 3) {
      const aim = pickBase(w), base = w.map.bases[aim], loose = foes.filter(f => f.owner === aim && gap(f.pos, base) > 20 && gap(f.pos, home) > 15)
      if (seats(loose) >= 4) {
        raidAt = w.time + 20
        if (w.rng() < habit.raid) raid = { aim, via: [flank(w, base, 1), flank(w, base, -1)].reduce((a, b) => (gap(b, loose[0].pos) > gap(a, loose[0].pos) ? b : a)) }
      }
    }
    /** 이번에 떠나면서 꼭 돌아가야 하는 유닛 */
    const detour = new Set<number>()
    if (threat) send(free.filter(u => u.order.t === 'idle'), threat.pos)
    // 보이지 않는 곳에서 기지를 쏘는 적은 찾아 나선다.
    else if (struck) send(free.filter(u => u.order.t === 'idle'), { x: home.x + ((goal.x - home.x) * 14) / Math.max(14, gap(home, goal)), y: home.y + ((goal.y - home.y) * 14) / Math.max(14, gap(home, goal)) })
    // 첫 부대로 떠본 뒤, 범위 공격을 본 적이 없으면 더 크게 모아서 간다.
    else if (free.length && (raid || seats(free) >= (p.out ? 0 : push ? 2 : wave + (brain.smart && !wary && waves > 0 ? 3 : 0))) && w.time >= brain.marchFrom) {
      const aim = raid ? raid.aim : pickBase(w), help = helpAlly(w, foes), via = raid ? [raid.via] : push ? [push.at] : w.map.id === 'canyon' && style.via?.length ? [flip(style.via[waves % style.via.length])] : help.length ? help : seize(w, free)
      const route = [...via, w.map.bases[aim]]
      waves++
      wave = Math.min(unitCap(w, who) - 1, style.wave + Math.floor(w.rng() * 3) - 1)
      // 두 갈래 공격: 큰 부대는 나누어 서로 다른 길로 보낸다.
      if (raid) for (const u of free) detour.add(u.id)
      const wings = brain.smart && !raid && !push && !p.out && seats(free) >= 10 && w.rng() < habit.split ? [free.filter((_, i) => i % 2 === 0), free.filter((_, i) => i % 2 === 1)] : [free]
      for (const [i, us] of wings.entries()) {
        const path = wings.length > 1 ? [flank(w, w.map.bases[aim], i ? 1 : -1), w.map.bases[aim]] : route
        for (const u of us) { marching.set(u.id, path.slice(1)); aims.set(u.id, aim); squads.set(u.id, waves * 2 + i) }
        if (wings.length > 1) for (const u of us) detour.add(u.id)
        send(us, path[0])
      }
    }
    // 노리던 기지가 무너진 부대는 다른 기지로 돌린다.
    const lost = mine.filter(u => aims.has(u.id) && marching.has(u.id) && !hasBase(w, aims.get(u.id)!))
    if (lost.length && foeBases(w, side).length) {
      const aim = pickBase(w), to = w.map.bases[aim]
      for (const u of lost) { resume.delete(u.id); aims.set(u.id, aim); marching.set(u.id, [to]) }
      send(lost, to)
    }
    // 방금 떠난 부대는 아직 명령이 닿지 않아 쉬는 것처럼 보인다. 협곡에서는 이 틈에 들를 곳을 건너뛰어 왔고, 지금의 기지전 균형이 거기에 맞춰져 있어 습격과 두 갈래 공격만 빼고 그대로 둔다.
    const leaving = new Set(w.map.id === 'canyon' ? [...detour] : out.flatMap(c => (c.t === 'order' ? c.units : [])))
    // 도착해서 할 일이 없어진 유닛은 다음 목적지로
    const stalled = mine.filter(u => marching.has(u.id) && u.order.t === 'idle' && !leaving.has(u.id) && !resume.has(u.id))
    // 발전소에 닿은 부대는 차지할 때까지 머문다.
    const taking = w.plants.filter(p => p.side !== side && mine.some(u => holds(u) && onPlant(p, u.pos)))
    for (const u of stalled) {
      if (taking.some(p => onPlant(p, u.pos))) continue
      const rest = marching.get(u.id)!, end = aims.has(u.id) ? w.map.bases[aims.get(u.id)!] : goal
      if (rest.length) { send([u], rest[0]); marching.set(u.id, rest.length > 1 ? rest.slice(1) : rest) }
      else if (gap(u.pos, end) > 4) send([u], end)
    }
    if (brain.smart && !out.some(c => c.t === 'skill' && c.skill === 'recall')) micro(mine, foes, out, send)
    return out
  }
}
export const createAi = (id: EnemyId, who: Who): ((w: World) => Command[]) => createController(ENEMIES[id], who)
