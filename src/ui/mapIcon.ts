import { MAPS } from '../data/map.ts'
import type { Field } from '../data/modes.ts'
import { PAINTS, paintsOf } from '../render/paint.ts'
import { hollow } from '../render/scenery.ts'

const made = new Map<string, string>()
/** 맵 카드에 넣는 작은 지도. 기지 자리를 지휘관 색으로 찍는다. */
export function mapIcon(f: Field): string {
  const key = `${f.mode}:${f.map}`, old = made.get(key)
  if (old) return old
  const m = MAPS[f.map], k = 2, c = document.createElement('canvas'), g = c.getContext('2d')!
  c.width = m.width * k; c.height = m.height * k
  g.fillStyle = '#46525d'; g.fillRect(0, 0, c.width, c.height)
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (m.blocked[y * m.width + x]) { g.fillStyle = hollow(m, x, y) ? '#0b0f13' : '#8896a3'; g.fillRect(x * k, y * k, k, k) }
  paintsOf(f.sides).forEach((p, i) => { g.fillStyle = PAINTS[p].ui; g.fillRect((m.bases[i].x - 4) * k, (m.bases[i].y - 4) * k, 8 * k, 8 * k) })
  made.set(key, c.toDataURL())
  return made.get(key)!
}
