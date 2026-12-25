export function damage(attack: number, pierce: number, armor: number, falloff = 1): number {
  return Math.max(attack * 0.1, attack - Math.max(0, armor - pierce)) * falloff
}
