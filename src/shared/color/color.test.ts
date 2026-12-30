import { describe, expect, it } from 'vitest'
import { cameraProfile, type CameraColors } from './camera'
import { baseCurve, monotoneCurve } from './curves'
import { apply, invert, multiply, type Matrix, type Vector } from './matrix'
import {
  adapt,
  convert,
  D50,
  D65,
  decodeSrgb,
  DISPLAY_P3,
  encodeSrgb,
  PRO_PHOTO,
  SRGB,
  toXyz
} from './spaces'
import { fromWhite, toWhite } from './temperature'

const close = (actual: readonly number[], expected: readonly number[], digits = 4) =>
  actual.forEach((value, index) => expect(value).toBeCloseTo(expected[index] ?? NaN, digits))

/** The Sony ILCE-6400, as LibRaw reports it for the example. */
const EXAMPLE: CameraColors = {
  fromXyz: [
    [0.7657, -0.2847, -0.0607],
    [-0.4083, 1.1966, 0.2389],
    [-0.0684, 0.1418, 0.5844]
  ],
  asShot: [2864 / 1024, 1, 1968 / 1024]
}

describe('matrices', () => {
  it('inverts', () => {
    const inverse = invert(EXAMPLE.fromXyz)
    if (!inverse) throw new Error('No inverse')
    const identity = multiply(EXAMPLE.fromXyz, inverse)
    identity.forEach((row, i) =>
      close(
        row,
        [0, 1, 2].map((j) => (i === j ? 1 : 0)),
        9
      )
    )
    expect(
      invert([
        [1, 2, 3],
        [2, 4, 6],
        [1, 1, 1]
      ])
    ).toBeUndefined()
  })
})

describe('color spaces', () => {
  it('has the published sRGB and ProPhoto values', () => {
    close(SRGB.toXyz[0], [0.4124, 0.3576, 0.1805], 3)
    close(SRGB.toXyz[1], [0.2126, 0.7152, 0.0722], 3)
    close(PRO_PHOTO.toXyz[1], [0.288, 0.7119, 0.0001], 3)
  })

  it('keeps white white in every conversion', () => {
    for (const [from, to] of [
      [PRO_PHOTO, SRGB],
      [PRO_PHOTO, DISPLAY_P3],
      [SRGB, DISPLAY_P3]
    ] as const) {
      close(apply(convert(from, to), [1, 1, 1]), [1, 1, 1], 6)
    }
    close(apply(adapt(D65, D50), toXyz(D65)), toXyz(D50), 9)
  })

  it('converts red like other programs do', () => {
    // sRGB red in Display P3 is about (234, 51, 35) of 255.
    const red = apply(convert(SRGB, DISPLAY_P3), [1, 0, 0]).map(encodeSrgb)
    close(
      red.map((value) => value * 255),
      [233.8, 51.2, 35.1],
      0
    )
  })

  it('encodes and decodes', () => {
    expect(encodeSrgb(0.18) * 255).toBeCloseTo(117.7, 0)
    for (const value of [0, 0.002, 0.18, 1])
      expect(decodeSrgb(encodeSrgb(value))).toBeCloseTo(value, 9)
  })
})

describe('temperature', () => {
  it('knows standard lights', () => {
    expect(fromWhite(D65).temperature).toBeCloseTo(6504, -2)
    expect(fromWhite(D50).temperature).toBeCloseTo(5003, -2)
    // Illuminant A, a light bulb.
    const bulb = fromWhite([0.44757, 0.40745])
    expect(bulb.temperature).toBeCloseTo(2856, -1.5)
    expect(Math.abs(bulb.tint)).toBeLessThan(1)
  })

  it('goes back and forth over the whole range of the sliders', () => {
    for (const temperature of [2000, 2850, 4000, 5900, 10000, 25000, 50000]) {
      for (const tint of [-150, -20, 0, 40, 150]) {
        const result = fromWhite(toWhite({ temperature, tint }))
        expect(result.temperature / temperature).toBeCloseTo(1, 2)
        expect(result.tint).toBeCloseTo(tint, 0)
      }
    }
  })
})

describe('cameraProfile', () => {
  const profile = cameraProfile(EXAMPLE)
  if (!profile) throw new Error('No profile')

  it('finds a plausible light for the example, and shows gray as gray', () => {
    expect(profile.asShot.temperature).toBeGreaterThan(4500)
    expect(profile.asShot.temperature).toBeLessThan(7000)
    const [r, g, b] = apply(profile.toProPhoto(profile.asShot), [0.5, 0.5, 0.5])
    expect(r).toBeCloseTo(g, 4)
    expect(b).toBeCloseTo(g, 4)
  })

  it('makes the photo warmer with a higher temperature, and pinker with a higher tint', () => {
    const { temperature, tint } = profile.asShot
    const gray = (light: typeof profile.asShot): Vector =>
      apply(profile.toProPhoto(light), [0.5, 0.5, 0.5])
    const warm = gray({ temperature: temperature + 2000, tint })
    expect(warm[0]).toBeGreaterThan(warm[2])
    const pink = gray({ temperature, tint: tint + 40 })
    expect(pink[1]).toBeLessThan((pink[0] + pink[2]) / 2)
  })

  it('refuses values that make no sense', () => {
    const zero: Matrix = [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0]
    ]
    expect(cameraProfile({ ...EXAMPLE, fromXyz: zero })).toBeUndefined()
    expect(cameraProfile({ ...EXAMPLE, asShot: [0, 1, 1] })).toBeUndefined()
    expect(cameraProfile({ ...EXAMPLE, asShot: [NaN, 1, 1] })).toBeUndefined()
  })
})

describe('curves', () => {
  it('goes through its points without overshooting', () => {
    const curve = monotoneCurve([
      [0, 0],
      [0.2, 0.7],
      [0.5, 0.7],
      [1, 1]
    ])
    expect(curve(0.2)).toBeCloseTo(0.7)
    expect(curve(0.35)).toBeCloseTo(0.7)
    expect([curve(-1), curve(2)]).toEqual([0, 1])
  })

  it('has a base curve that only rises, and keeps black and white', () => {
    expect([baseCurve(0), baseCurve(1), baseCurve(5)]).toEqual([0, 1, 1])
    let last = -1
    for (let light = 0; light <= 1; light += 0.001) {
      expect(baseCurve(light)).toBeGreaterThan(last)
      last = baseCurve(light)
    }
  })
})
