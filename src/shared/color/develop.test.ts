import { describe, expect, it } from 'vitest'
import { cameraProfile } from './camera'
import { baseCurve } from './curves'
import { developPixel, toneTable, type Develop } from './develop'
import { encodeSrgb } from './spaces'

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
const toProPhoto = profile.toProPhoto(profile.asShot)
const neutral: Develop = { toProPhoto, tone: toneTable() }
const flat: Develop = { toProPhoto, tone: toneTable((light) => light) }

describe('developPixel', () => {
  it('shows gray as gray, with the brightness of the base curve', () => {
    for (const light of [0.001, 0.02, 0.18, 0.5, 0.9]) {
      const [r, g, b] = developPixel([light, light, light], neutral)
      expect(r).toBeCloseTo(g, 3)
      expect(b).toBeCloseTo(g, 3)
      expect(g).toBeCloseTo(encodeSrgb(baseCurve(light)), 2)
    }
  })

  it('shows black as black and too much light as white', () => {
    expect(developPixel([0, 0, 0], neutral)).toEqual([0, 0, 0])
    expect(developPixel([-0.01, -0.01, -0.01], neutral)).toEqual([0, 0, 0])
    for (const value of developPixel([3, 3, 3], neutral)) expect(value).toBeCloseTo(1, 4)
  })

  it('changes nothing with a straight curve', () => {
    for (const light of [0.003, 0.1, 0.77]) {
      expect(developPixel([light, light, light], flat)[1]).toBeCloseTo(encodeSrgb(light), 3)
    }
  })

  it('keeps the order of the colors when a curve is applied', () => {
    const [r, g, b] = developPixel([0.5, 0.2, 0.1], neutral)
    expect(r).toBeGreaterThan(g)
    expect(g).toBeGreaterThan(b)
  })
})
