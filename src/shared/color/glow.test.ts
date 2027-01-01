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

  it('reaches as far as in Camera Raw, in percent of the longer side', () => {
    // From the light around a small lamp, with Spread at 0, 50 and 100.
    const measured = {
      Diffusion: [0.56, 0.84, 1.6],
      Bloom: [0.56, 1.6, 11],
      Halation: [0.28, 0.67, 1.6]
    }
    for (const [style, reaches] of Object.entries(measured)) {
      reaches.forEach((reach, i) => {
        const glow = glowOf({ style: style as GlowLook['style'], spread: i / 2 })
        expect((glow.reach * 100) / reach, `${style} ${i}`).toBeCloseTo(1, 1)
      })
    }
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
    for (const style of ['Bloom', 'Halation', 'Motion', 'Streak'] as const) {
      const small = glowOf({ style, range: 0 })
      expect(brightness(glowSource(WHITE, small)), style).toBeGreaterThan(0.95)
      expect(glowSource(GRAY, small), style).toEqual([0, 0, 0])
      const large = glowOf({ style, range: 1 })
      expect(brightness(glowSource(GRAY, large)), style).toBeGreaterThan(0.01)
      // Even then, darkness has no light to give.
      expect(brightness(glowSource([0.0001, 0.0001, 0.0001], large)), style).toBeLessThan(0.0001)
    }
  })

  it('gives as much light as in Camera Raw', () => {
    // How much light gray squares gave to a place beside them, as a part of what one with a light
    // of 0.6 gave. With Range at 0, 50 and 100.
    const lights = [0.11, 0.216, 0.36, 0.6, 0.712, 0.844, 1]
    const measured = {
      Bloom: [
        [0, 0, 0, 0.002, 0.132, 1.449, 5.835],
        [0, 0.036, 0.364, 1, 1.185, 3.887, 8.3],
        [0.173, 0.36, 0.6, 1, 1.185, 3.887, 8.3]
      ],
      Halation: [
        [0, 0, 0, 0, 0.049, 0.997, 4.844],
        [0, 0, 0.003, 0.544, 0.961, 3.831, 8.307],
        [0, 0.063, 0.424, 1, 1.185, 3.888, 8.307]
      ]
    }
    for (const [style, ranges] of Object.entries(measured)) {
      ranges.forEach((parts, i) => {
        const glow = glowOf({ style: style as GlowLook['style'], range: i / 2 })
        lights.forEach((light, j) => {
          const own = light / glow.gain
          const [given] = glowSource([own, own, own], glow)
          const name = `${style}, Range ${i * 50}, light ${light}`
          expect(Math.abs(given / 0.6 - (parts[j] ?? 0)), name).toBeLessThan(0.16)
        })
      })
    }
  })

  it('never gives endless light', () => {
    const [r, g, b] = glowSource([500, 100, 0], glowOf({ style: 'Motion', range: 1 }))
    expect(r).toBeCloseTo(MAX_LIGHT, 5)
    expect(g).toBeCloseTo(MAX_LIGHT / 5, 5)
    expect(b).toBe(0)
    for (const style of GLOW_STYLES) {
      const glow = glowOf({ style, range: 1 })
      expect(brightness(glowSource([500, 500, 500], glow)), style).toBeLessThanOrEqual(5.01)
      expect(glowSource([0, 0, 0], glow), style).toEqual([0, 0, 0])
    }
  })
})

describe('applyGlow', () => {
  it('changes even areas like Camera Raw with Diffusion', () => {
    const lights = [0.02, 0.056, 0.11, 0.183, 0.257, 0.361, 0.508, 0.714]
    const measured: [Partial<GlowLook>, number[]][] = [
      [{ range: 0 }, [0.02, 0.056, 0.11, 0.185, 0.286, 0.491, 0.774, 0.914]],
      [{ range: 0.5 }, [0.02, 0.055, 0.105, 0.204, 0.345, 0.545, 0.775, 0.914]],
      [{ range: 1 }, [0.016, 0.041, 0.097, 0.212, 0.348, 0.545, 0.775, 0.914]],
      [{ amount: 0.5 }, [0.02, 0.055, 0.108, 0.193, 0.301, 0.453, 0.642, 0.814]]
    ]
    for (const [look, results] of measured) {
      const glow = glowOf({ style: 'Diffusion', ...look })
      lights.forEach((value, i) => {
        const own = value / glow.gain
        const light: Vector = [own, own, own]
        const result = applyGlow(light, glowSource(light, glow), glow)[0] * glow.gain
        const name = `${JSON.stringify(look)}, light ${value}`
        expect(Math.abs(result - (results[i] ?? 0)), name).toBeLessThan(0.008)
      })
    }
  })

  it('takes light from bright places next to dark ones with Diffusion', () => {
    const glow = glowOf({ style: 'Diffusion', range: 1 })
    expect(brightness(applyGlow(WHITE, [0.3, 0.3, 0.3], glow))).toBeLessThan(0.9)
    expect(brightness(applyGlow(GRAY, [0.6, 0.6, 0.6], glow))).toBeGreaterThan(0.3)
  })

  it('only adds light with Bloom', () => {
    const glow = glowOf({ style: 'Bloom' })
    for (const light of [WHITE, GRAY, DARK]) {
      expect(brightness(applyGlow(light, [0.1, 0.1, 0.1], glow))).toBeGreaterThan(brightness(light))
      expect(applyGlow(light, [0, 0, 0], glow)).toEqual(light)
    }
  })

  it('adds red light with Halation, for bright places of any color', () => {
    const glow = glowOf({ style: 'Halation', range: 1 })
    for (const light of [WHITE, [0.02, 0.9, 0.02], [0.3, 0.3, 0.9]] as Vector[]) {
      const [r, g, b] = applyGlow([0, 0, 0], glowSource(light, glow), glow)
      expect(g / r).toBeCloseTo(0.4, 5)
      expect(b / r).toBeCloseTo(0.13, 5)
    }
  })

  it('goes from yellow to red, or from cool to warm, with Warmth', () => {
    const around: Vector = [0.4, 0.4, 0.4]
    const shown = (style: GlowLook['style'], warmth: number) =>
      applyGlow(GRAY, around, glowOf({ style, warmth, range: 1 }))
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
