import { describe, expect, it } from 'vitest'
import { cameraProfile } from './camera'
import { baseCurve } from './curves'
import { developPixel, localStops, NEUTRAL, prepareDevelop, type Look } from './develop'
import type { Vector } from './matrix'
import { decodeSrgb, encodeSrgb } from './spaces'

/** The camera of the example photo. */
const profile = cameraProfile({
  fromXyz: [
    [0.7657, -0.2847, -0.0607],
    [-0.4083, 1.1966, 0.2389],
    [-0.0684, 0.1418, 0.5844]
  ],
  asShot: [2864 / 1024, 1, 1968 / 1024]
})
if (!profile) throw new Error('No profile')

const show = (camera: Vector, change: Partial<Look> = {}, area?: number): Vector =>
  developPixel(camera, prepareDevelop({ ...NEUTRAL, ...change }, profile), area)

/** The brightness of gray on the screen, from 0 to 1. */
const gray = (light: number, change: Partial<Look> = {}): number =>
  show([light, light, light], change)[1]

const [DARK, SHADOW, MIDDLE, BRIGHT, LIGHT] = [0.004, 0.02, 0.12, 0.4, 0.8]
const TONES = [DARK, SHADOW, MIDDLE, BRIGHT, LIGHT]

describe('without edits', () => {
  it('shows gray as gray, with the brightness of the base curve', () => {
    for (const light of [0.001, 0.02, 0.18, 0.5, 0.9]) {
      const [r, g, b] = show([light, light, light])
      expect(r).toBeCloseTo(g, 3)
      expect(b).toBeCloseTo(g, 3)
      expect(g).toBeCloseTo(encodeSrgb(baseCurve(light)), 2)
    }
  })

  it('shows black as black and too much light as white', () => {
    for (const light of [0, -0.01]) {
      for (const value of show([light, light, light])) expect(value).toBeCloseTo(0, 5)
    }
    for (const value of show([3, 3, 3])) expect(value).toBeCloseTo(1, 3)
  })

  it('keeps the order of the colors', () => {
    const [r, g, b] = show([0.5, 0.2, 0.1])
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(b)
  })
})

describe('light and tone', () => {
  it('doubles the light with each stop of Exposure', () => {
    for (const light of TONES) {
      expect(gray(light, { exposure: 1 })).toBeCloseTo(gray(light * 2), 4)
      expect(gray(light, { exposure: -2 })).toBeCloseTo(gray(light / 4), 4)
    }
  })

  /** How much a setting changes each of the tones. */
  const effect = (change: Partial<Look>) => TONES.map((t) => gray(t, change) - gray(t))

  it('changes bright tones with Highlights and Whites, and dark ones with Shadows and Blacks', () => {
    for (const name of ['highlights', 'whites'] as const) {
      const [dark = 0, shadow = 0, , bright = 0] = effect({ [name]: -1 })
      expect(bright, name).toBeLessThan(-0.05)
      expect(Math.abs(dark) + Math.abs(shadow), name).toBeLessThan(0.02)
    }
    for (const name of ['shadows', 'blacks'] as const) {
      const [dark = 0, shadow = 0, , , light = 0] = effect({ [name]: 1 })
      expect(Math.max(dark, shadow), name).toBeGreaterThan(0.02)
      expect(Math.abs(light), name).toBeLessThan(0.01)
      expect(effect({ [name]: -1 })[1], name).toBeLessThan(-0.02)
    }
  })

  it('brings back details that are brighter than white', () => {
    expect(gray(1.2)).toBeCloseTo(1, 3)
    expect(gray(1.2, { highlights: -1 })).toBeLessThan(0.97)
    expect(gray(1.6, { exposure: -1 })).toBeLessThan(0.99)
  })

  it('makes dark tones darker and bright ones brighter with Contrast', () => {
    const [dark = 0, shadow = 0, , bright = 0] = effect({ contrast: 1 })
    expect(dark).toBeLessThan(0)
    expect(shadow).toBeLessThan(-0.03)
    expect(bright).toBeGreaterThan(0.01)
    expect(effect({ contrast: -1 })[1]).toBeGreaterThan(0.03)
  })

  it('never makes a brighter place darker than a darker one', () => {
    const lights = Array.from({ length: 300 }, (_, i) => 2 ** (-12 + i / 22))
    const ends = [-1, 0, 1]
    for (const contrast of ends)
      for (const highlights of ends)
        for (const shadows of ends)
          for (const whites of ends)
            for (const blacks of ends) {
              const look = { ...NEUTRAL, contrast, highlights, shadows, whites, blacks }
              const develop = prepareDevelop(look, profile)
              let last = 0
              for (const light of lights) {
                const [, value] = developPixel([light, light, light], develop)
                const text = JSON.stringify({ ...look, light })
                if (value < last - 1e-4) expect.fail(`${value} after ${last}: ${text}`)
                last = value
              }
            }
  })

  it('is about as strong as Camera Raw', () => {
    const lights = Array.from({ length: 1000 }, (_, i) => 2 ** (-9 + i / 111))
    /** The brightness of each light for the eye, from 0 to 100. */
    const lightness = (change: Partial<Look> = {}) => {
      const develop = prepareDevelop({ ...NEUTRAL, ...change }, profile)
      return lights.map((light) => {
        const y = decodeSrgb(developPixel([light, light, light], develop)[1])
        return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : y * 903.3
      })
    }
    const before = lightness()
    /** Changes measured in Camera Raw 18.6, for places with these brightnesses before the change. */
    const places = [25, 45, 65, 85]
    const measured = {
      contrast: { up: [-9.7, -1, 8.8, 8.3], down: [8.2, 0.8, -7.1, -8.4] },
      highlights: { up: [1.7, 3.8, 8.6, 9.5], down: [-1.6, -3.7, -9.3, -16.2] },
      shadows: { up: [12.9, 6.4, 2.3, 1.1], down: [-10.2, -6, -2.4, -1.2] },
      whites: { up: [2.4, 6.7, 10.6, 11.5], down: [-0.8, -2.3, -5, -8.4] },
      blacks: { up: [10.2, 9.1, 5, 1.6], down: [-22.2, -16.8, -9.1, -3] }
    }
    for (const [name, { up, down }] of Object.entries(measured)) {
      for (const [value, expected] of [
        [1, up],
        [-1, down]
      ] as const) {
        // prettier-ignore
        const after = lightness({ [name]: value })
        places.forEach((place, i) => {
          const at = before.findIndex((brightness) => brightness >= place)
          const change = (after[at] ?? 0) - (before[at] ?? 0)
          expect(
            Math.abs(change - (expected[i] ?? 0)),
            `${name} ${value} at ${place}`
          ).toBeLessThan(4)
        })
      }
    }
  })

  it('uses the brightness around a pixel for Highlights and Shadows', () => {
    // A dark detail in a bright area changes like the area, so it keeps its contrast to it.
    expect(show([0.05, 0.05, 0.05], { shadows: 1 }, 0)[1]).toBeCloseTo(gray(0.05), 4)
    expect(localStops(0, -1, 0)).toBeLessThan(-1)
    expect(localStops(-12, -1, 0)).toBeCloseTo(0, 5)
  })
})

describe('tone curve', () => {
  const curves = (all: [number, number][]) => ({ curves: { ...NEUTRAL.curves, all } })
  const eye = (value: number) => decodeSrgb(value) ** (1 / 2.2)

  it('goes through its points', () => {
    const light = 0.12
    const before = eye(gray(light))
    const curve: [number, number][] = [
      [0, 0],
      [before, before + 0.1],
      [1, 1]
    ]
    expect(eye(gray(light, curves(curve)))).toBeCloseTo(before + 0.1, 2)
  })

  it('accepts points in any order, and ignores ones that make no curve', () => {
    const ordered = gray(0.1, curves([[0, 0.2], [0.5, 0.3], [1, 1]])) // prettier-ignore
    expect(gray(0.1, curves([[1, 1], [0, 0.2], [0.5, 0.3], [0.5, 0.9]]))).toBeCloseTo(ordered, 6) // prettier-ignore
    expect(gray(0.1, curves([[0.5, 0.1], [0.5, 0.9]]))).toBeCloseTo(gray(0.1), 6) // prettier-ignore
  })

  it('changes a single color', () => {
    const red = { curves: { ...NEUTRAL.curves, red: [[0, 0], [1, 0.5]] as const } } // prettier-ignore
    const [r, g] = show([0.2, 0.2, 0.2], red)
    expect(r).toBeLessThan(g - 0.1)
  })

  it('moves the parts of the parametric curve', () => {
    const { parametric } = NEUTRAL
    const change = (name: 'shadows' | 'darks' | 'lights' | 'highlights') =>
      TONES.map((tone) => gray(tone, { parametric: { ...parametric, [name]: 1 } }) - gray(tone))
    for (const name of ['shadows', 'darks', 'lights', 'highlights'] as const) {
      expect(Math.min(...change(name)), name).toBeGreaterThan(-1e-4)
      expect(Math.max(...change(name)), name).toBeGreaterThan(0.01)
    }
    expect(change('shadows')[4]).toBeCloseTo(0, 3)
    expect(change('highlights')[0]).toBeCloseTo(0, 3)
  })
})

describe('color', () => {
  const spread = (color: Vector) => Math.max(...color) - Math.min(...color)

  it('removes all color with Saturation at -100, and keeps gray gray', () => {
    expect(spread(show([0.3, 0.15, 0.08], { saturation: -1 }))).toBeLessThan(0.01)
    expect(gray(0.2, { saturation: 1, vibrance: 1 })).toBeCloseTo(gray(0.2), 3)
  })

  it('changes pale colors more than strong ones with Vibrance', () => {
    const pale: Vector = [0.22, 0.2, 0.17]
    const strong: Vector = [0.4, 0.06, 0.02]
    const gain = (color: Vector) => spread(show(color, { vibrance: 1 })) / spread(show(color))
    expect(gain(pale)).toBeGreaterThan(1.3)
    expect(gain(strong)).toBeLessThan(gain(pale))
    expect(spread(show(pale, { vibrance: -1 }))).toBeLessThan(spread(show(pale)))
  })

  it('strengthens red and orange less than other colors with Vibrance', () => {
    const gain = (color: Vector, change: Partial<Look>) =>
      spread(show(color, change)) / spread(show(color)) - 1
    /** Compared with Saturation, because the screen limits each color differently. */
    const share = (color: Vector) => gain(color, { vibrance: 1 }) / gain(color, { saturation: 1 })
    const skin: Vector = [0.3, 0.17, 0.12]
    const sky: Vector = [0.12, 0.17, 0.25]
    expect(share(skin)).toBeGreaterThan(0.2)
    expect(share(skin)).toBeLessThan(share(sky) - 0.1)
    // The first half of the slider does less than the second one.
    expect(gain(sky, { vibrance: 0.5 })).toBeLessThan(gain(sky, { vibrance: 1 }) / 2)
  })

  it('makes the photo warmer with a higher temperature', () => {
    const { temperature, tint } = profile.asShot
    const warm = show([0.2, 0.2, 0.2], { light: { temperature: temperature + 2000, tint } })
    expect(warm[0]).toBeGreaterThan(warm[2] + 0.03)
    const magenta = show([0.2, 0.2, 0.2], { light: { temperature, tint: tint + 40 } })
    expect(magenta[1]).toBeLessThan(Math.min(magenta[0], magenta[2]))
  })
})
