import { existsSync } from 'node:fs'
import { expect, test } from 'vitest'
import { hear, loadSettings, saveSettings, SOUNDS, Voices } from '../src/sound.ts'
import { WEAPONS } from '../src/data/parts.ts'
import { SKILLS } from '../src/sim/skills.ts'

const store = (value: string | null): Storage => ({ getItem: () => value, setItem: () => {} }) as unknown as Storage
const DEFAULT = { volume: 0.7, muted: false }
test('소리 설정이 없거나 깨졌으면 기본값으로 시작한다', () => {
  for (const bad of [null, '{broken', 'null', '3', '{"volume":"x"}', '{"volume":9,"muted":1}', '{"volume":null}']) expect(loadSettings(store(bad))).toEqual(DEFAULT)
})
test('저장이 막혀도 멈추지 않는다', () => {
  const blocked = { getItem: () => { throw new Error('no') }, setItem: () => { throw new Error('no') } } as unknown as Storage
  expect(loadSettings(blocked)).toEqual(DEFAULT)
  expect(() => saveSettings(blocked, DEFAULT)).not.toThrow()
})
test('저장한 설정을 그대로 읽는다', () => {
  let kept: string | null = null
  const s = { getItem: (k: string) => (k === 'mech-lab-sound' ? kept : null), setItem: (k: string, v: string) => { if (k === 'mech-lab-sound') kept = v } } as unknown as Storage
  saveSettings(s, { volume: 0, muted: true })
  expect(loadSettings(s)).toEqual({ volume: 0, muted: true })
})
test('같은 소리는 동시에 4개까지만 난다', () => {
  const v = new Voices()
  for (let i = 0; i < 4; i++) expect(v.take('hit', 0, 1)).toBe(true)
  expect(v.take('hit', 0.5, 1)).toBe(false)
  expect(v.take('blast', 0.5, 1)).toBe(true)
  expect(v.take('hit', 1.01, 1)).toBe(true)
})
test('전체는 24개까지만 난다', () => {
  const v = new Voices()
  for (let i = 0; i < 24; i++) expect(v.take(`s${i}`, 0, 1)).toBe(true)
  expect(v.take('one-more', 0, 1)).toBe(false)
})
test('화면 중심에서 멀수록 작고 왼쪽 소리는 왼쪽에서 난다', () => {
  const focus = { x: 20, y: 16 }, near = hear({ x: 20, y: 16 }, focus, 21), left = hear({ x: 10, y: 16 }, focus, 21), far = hear({ x: 46, y: 16 }, focus, 21)
  expect(near).toEqual({ gain: 1, pan: 0 })
  expect(left.gain).toBeLessThan(1)
  expect(left.pan).toBeLessThan(0)
  expect(far.gain).toBeLessThan(left.gain)
  expect(far.pan).toBeGreaterThan(0)
  expect(far.pan).toBeLessThanOrEqual(1)
})
test('무기와 스킬마다 소리가 있고 파일이 모두 있다', () => {
  for (const w in WEAPONS) expect(SOUNDS).toHaveProperty([`shot-${w}`])
  for (const s in SKILLS) expect(SOUNDS).toHaveProperty([`skill-${s}`])
  for (const name in SOUNDS) expect(existsSync(`public/sounds/${name}.mp3`), name).toBe(true)
})
