import { describe, expect, it } from 'vitest'
import {
  applyGlow,
  GLOW_PASSES,
  GLOW_STYLES,
  glowRadius,
  glowSource,
  NO_GLOW,
  prepareGlow,
  trailWeight,
  type Glow,
  type GlowLook
} from './glow'
import { dot, LUMA, MAX_LIGHT } from './light'
import type { Vector } from './matrix'

function glowOf(change: Partial<GlowLook>): Glow {
  const glow = prepareGlow({ ...NO_GLOW, amount: 1, ...change })
  if (!glow) throw new Error('No glow')
  return glow
}

const WHITE: Vector = [1, 1, 1]
const GRAY: Vector = [0.18, 0.18, 0.18]
const DARK: Vector = [0.01, 0.01, 0.01]
const brightness = (light: Vector) => dot(light, LUMA)

describe('prepareGlow', () => {
  it('is off without an amount', () => {
    expect(prepareGlow(NO_GLOW)).toBeUndefined()
    expect(prepareGlow({ ...NO_GLOW, style: 'Bloom', range: 1, warmth: 1 })).toBeUndefined()
  })

  it('reaches further by the same factor with each step of Spread', () => {
    const [near, middle, far] = [0, 0.5, 1].map((spread) => glowOf({ spread }).reach)
    expect((middle ?? 0) / (near ?? 1)).toBeCloseTo((far ?? 0) / (middle ?? 1), 5)
    expect(far).toBeLessThan(0.1)
  })

  it('draws light out to one side with Motion, and to both with Streak', () => {
    expect(glowOf({ style: 'Bloom', direction: 90 }).trail).toBeUndefined()
    const right = glowOf({ style: 'Motion' }).trail
    expect(right).toMatchObject({ x: 1, goesBothWays: false })
    expect(right?.y).toBeCloseTo(0, 10)
    const up = glowOf({ style: 'Streak', direction: 90 }).trail
    expect(up).toMatchObject({ y: -1, goesBothWays: true })
    expect(up?.x).toBeCloseTo(0, 10)
    // Spread makes it longer, and Softness wider.
    const longer = glowOf({ style: 'Streak', spread: 1 })
    expect(longer.trail?.length).toBeGreaterThan(3 * (up?.length ?? 1))
    expect(longer.reach).toBe(glowOf({ style: 'Streak' }).reach)
    expect(glowOf({ style: 'Streak', softness: 1 }).reach).toBeGreaterThan(3 * longer.reach)
  })

  it('lets a trail become weaker until it ends', () => {
    expect([0, 0.5, 1, 2].map(trailWeight)).toEqual([1, 0.25, 0, 0])
  })

  it('has squares that together are as wide as the reach', () => {
    for (const spread of [0, 0.3, 1]) {
      const glow = glowOf({ spread })
      const side = 2 * glowRadius(glow, 512) + 1
      const deviation = Math.sqrt((GLOW_PASSES * (side ** 2 - 1)) / 12)
      expect(deviation).toBeCloseTo(glow.reach * 512, 5)
    }
  })
})

describe('glowSource', () => {
  it('takes only the brightest tones with a small Range, and nearly all with a large one', () => {
    const small = glowOf({ style: 'Bloom', range: 0 })
    expect(glowSource(WHITE, small)).toEqual(WHITE)
    expect(glowSource(GRAY, small)).toEqual([0, 0, 0])
    const large = glowOf({ style: 'Bloom', range: 1 })
    expect(brightness(glowSource(GRAY, large))).toBeCloseTo(0.18, 5)
    // Even then, darkness has no light to give.
    expect(brightness(glowSource([0.001, 0.001, 0.001], large))).toBeLessThan(0.0001)
  })

  it('never gives endless light', () => {
    const [r, g, b] = glowSource([500, 100, 0], glowOf({ style: 'Bloom' }))
    expect(r).toBeCloseTo(MAX_LIGHT, 5)
    expect(g).toBeCloseTo(MAX_LIGHT / 5, 5)
    expect(b).toBe(0)
    expect(glowSource([0, 0, 0], glowOf({ range: 1 }))).toEqual([0, 0, 0])
  })
})

describe('applyGlow', () => {
  it('softens with Diffusion, but keeps even areas as bright as they are', () => {
    const glow = glowOf({ style: 'Diffusion' })
    for (const light of [WHITE, GRAY, DARK]) {
      const same = applyGlow(light, glowSource(light, glow), glow)
      same.forEach((value, i) => expect(value).toBeCloseTo(light[i] ?? 0, 5))
    }
    // Bright places next to dark ones lose light, and the dark ones get it.
    expect(brightness(applyGlow(WHITE, [0.3, 0.3, 0.3], glow))).toBeLessThan(0.9)
    expect(brightness(applyGlow(DARK, [0.3, 0.3, 0.3], glow))).toBeGreaterThan(0.1)
  })

  it('only adds light with Bloom', () => {
    const glow = glowOf({ style: 'Bloom' })
    for (const light of [WHITE, GRAY, DARK]) {
      expect(brightness(applyGlow(light, [0.1, 0.1, 0.1], glow))).toBeGreaterThan(brightness(light))
      expect(applyGlow(light, [0, 0, 0], glow)).toEqual(light)
    }
  })

  it('colors only the places beside bright ones with Halation', () => {
    const glow = glowOf({ style: 'Halation' })
    expect(applyGlow(WHITE, [0.6, 0.6, 0.6], glow)).toEqual(WHITE)
    const [r, g, b] = applyGlow(DARK, [0.6, 0.6, 0.6], glow)
    expect(r).toBeGreaterThan(g * 1.3)
    expect(g).toBeGreaterThan(b)
  })

  it('goes from yellow to red, or from cool to warm, with Warmth', () => {
    const around: Vector = [0.4, 0.4, 0.4]
    const shown = (style: GlowLook['style'], warmth: number) =>
      applyGlow(DARK, around, glowOf({ style, warmth }))
    const [yellow, orange, red] = [-1, 0, 1].map((warmth) => shown('Halation', warmth))
    const greenOf = ([r, g]: Vector = [1, 0, 0]) => g / r
    expect(greenOf(yellow)).toBeGreaterThan(greenOf(orange))
    expect(greenOf(orange)).toBeGreaterThan(greenOf(red))

    for (const style of ['Diffusion', 'Bloom', 'Motion', 'Streak'] as const) {
      const [cool, none, warm] = [-1, 0, 1].map((warmth) => shown(style, warmth))
      const blueOf = ([r, , b]: Vector = [1, 0, 0]) => b / r
      expect(blueOf(cool)).toBeGreaterThan(1.1)
      expect(blueOf(none)).toBeCloseTo(1, 4)
      expect(blueOf(warm)).toBeLessThan(0.9)
      expect(brightness(warm ?? WHITE)).toBeCloseTo(brightness(cool ?? DARK), 5)
    }
  })

  it('never makes light negative', () => {
    for (const style of GLOW_STYLES) {
      const glow = glowOf({ style, range: 1, warmth: -1 })
      for (const light of [WHITE, DARK, [9, 0, 2] as Vector]) {
        for (const value of applyGlow(light, [0, 0, 0], glow)) {
          expect(value).toBeGreaterThanOrEqual(0)
        }
      }
    }
  })
})
