import { expect, test } from 'vitest'
import { hudScale, loadSize, saveSize, SIZES } from '../src/ui/size.ts'
import { cardTip } from '../src/ui/labels.ts'

const box = (): Storage => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as unknown as Storage }

test('기준 화면에서는 그대로, 풀HD에서는 글자가 1.4배로 커진다', () => {
  expect(hudScale(1280, 720, 'normal')).toEqual({ z: 1, compact: false })
  expect(hudScale(1920, 1080, 'normal').z).toBeCloseTo(1.4)
  expect(hudScale(3840, 2160, 'normal').z).toBeGreaterThan(2.2)
})
test('작은 화면은 촘촘한 배치를 쓴다', () => {
  expect(hudScale(844, 390, 'normal')).toEqual({ z: 1, compact: true })
  expect(hudScale(667, 375, 'normal').z).toBeLessThan(1)
})
test('어떤 크기에서도 아래쪽 칸들이 화면 너비를 넘지 않는다', () => {
  for (let w = 560; w <= 3840; w += 20) for (const h of [360, 560, 720, 1080, 2160]) for (const s of SIZES) {
    const { z, compact } = hudScale(w, h, s.id)
    expect(w / z, `${w}x${h} ${s.id}`).toBeGreaterThanOrEqual((compact ? 820 : 1060) - 1e-6)
  }
})
test('작게, 보통, 크게 차례로 커진다', () => {
  const [a, b, c] = SIZES.map(s => hudScale(1920, 1080, s.id).z)
  expect(a).toBeLessThan(b); expect(b).toBeLessThan(c)
})
test('고른 크기를 기억하고, 깨진 값은 보통으로 돌린다', () => {
  const s = box(); expect(loadSize(s)).toBe('normal')
  saveSize(s, 'large'); expect(loadSize(s)).toBe('large')
  s.setItem('mech-lab-size', 'toString'); expect(loadSize(s)).toBe('normal')
  const broken = { getItem() { throw new Error() }, setItem() { throw new Error() } } as unknown as Storage
  expect(loadSize(broken)).toBe('normal'); expect(() => saveSize(broken, 'small')).not.toThrow()
})
test('카드 설명에 이름, 무기, 때릴 수 있는 곳, 능력치가 나온다', () => {
  const t = cardTip({ leg: 'hopper', body: 'herald', weapon: 'twin' })
  expect(t.name).toBe('메뚜기 전령'); expect(t.lines[0]).toMatch(/^쌍발포 · 지상과 공중 공격$/)
  expect(t.lines[1]).toMatch(/^체력 \d+ · 공격 \d+ · 사거리 [\d.]+$/)
  expect(cardTip({ leg: 'hopper', body: 'sentry', weapon: 'rapid', support: 'saver' }).lines.join('\n')).toMatch(/한 번에 2기/)
})
