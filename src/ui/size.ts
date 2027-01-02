/** 전투 화면의 단추와 글자 크기 */
export type Size = 'small' | 'normal' | 'large'
export const SIZES: { id: Size; name: string; by: number }[] = [{ id: 'small', name: '작게', by: 0.85 }, { id: 'normal', name: '보통', by: 1 }, { id: 'large', name: '크게', by: 1.2 }]
const KEY = 'mech-lab-size'
export function loadSize(s: Storage): Size { try { return SIZES.find(x => x.id === s.getItem(KEY))?.id ?? 'normal' } catch { return 'normal' } }
export function saveSize(s: Storage, x: Size): void { try { s.setItem(KEY, x) } catch { /* 이번 전투 동안만 유지된다 */ } }

/** 아래쪽 칸들을 나란히 놓는 데 필요한 너비: 보통 배치와 촘촘한 배치 */
const NEED = 1060, NEED_COMPACT = 820
/** 화면에 맞춘 배율 z와, 작은 화면에서 쓰는 촘촘한 배치인지. 화면이 커지는 만큼 다 키우지는 않아 전장도 넓어진다. */
export function hudScale(w: number, h: number, size: Size): { z: number; compact: boolean } {
  const compact = w < NEED || h < 560, k = compact ? Math.min(w / 844, h / 390) : Math.max(1, Math.min(w / 1280, h / 720))
  const fit = k > 1 ? 1 + (k - 1) * 0.8 : k
  return { z: Math.min(fit * SIZES.find(s => s.id === size)!.by, w / (compact ? NEED_COMPACT : NEED)), compact }
}
