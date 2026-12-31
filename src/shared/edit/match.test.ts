import { describe, expect, it } from 'vitest'
import { convertText, type Setting } from '../xmp/values'
import { matchExposure, missingCapture } from './match'

const exposure = (raw: string): Setting[] => [
  { name: 'Exposure2012', raw, value: convertText(raw) }
]
const reference = { exposureTime: 1 / 100, aperture: 4, iso: 400, settings: exposure('+0.50') }
const match = (change: Partial<typeof reference>) =>
  matchExposure(reference, { ...reference, ...change })

describe('matchExposure', () => {
  it('gives an equal photo the exposure of the reference', () => {
    expect(match({})).toEqual({ value: '+0.50', isLimited: false })
  })

  it('brightens darker photos and darkens brighter ones', () => {
    expect(match({ exposureTime: 1 / 200 })?.value).toBe('+1.50')
    expect(match({ iso: 100 })?.value).toBe('+2.50')
    expect(match({ aperture: 5.6 })?.value).toBe('+1.47')
    expect(match({ exposureTime: 1 / 50 })?.value).toBe('-0.50')
    expect(match({ iso: 1600, aperture: 2.8 })?.value).toBe('-2.53')
    // Half the time with double the sensitivity is the same.
    expect(match({ exposureTime: 1 / 200, iso: 800 })?.value).toBe('+0.50')
  })

  it('stops at the ends of the slider, and says so', () => {
    expect(match({ iso: 400 / 2 ** 4.5 })).toEqual({ value: '+5.00', isLimited: false })
    expect(match({ iso: 6 })).toEqual({ value: '+5.00', isLimited: true })
    expect(match({ exposureTime: 1 })).toEqual({ value: '-5.00', isLimited: true })
  })

  it('starts at 0 if the reference has no exposure', () => {
    const settings = [[], exposure('text')]
    for (const own of settings) {
      expect(matchExposure({ ...reference, settings: own }, reference)?.value).toBe('0.00')
    }
  })

  it('says what is missing', () => {
    expect(missingCapture(reference)).toEqual([])
    expect(missingCapture({ iso: 100 })).toEqual(['shutter speed', 'aperture'])
    expect(match({ aperture: undefined })).toBeUndefined()
    expect(matchExposure({ ...reference, iso: undefined }, reference)).toBeUndefined()
    // The largest number that fits into the tag, so the real value is not known.
    expect(missingCapture({ ...reference, iso: 65535 })).toEqual(['ISO'])
    expect(match({ iso: 65535 })).toBeUndefined()
  })
})
