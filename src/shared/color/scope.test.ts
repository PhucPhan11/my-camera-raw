import { describe, expect, it } from 'vitest'
import {
  clippedChannels,
  countColors,
  countPlaces,
  histogramPath,
  histogramTop,
  paintPlaces,
  regionAt,
  scopePlace
} from './scope'

type Color = [number, number, number]

/** A picture with a number of pixels of each color. */
const picture = (...parts: [color: Color, count: number][]): Uint8Array =>
  new Uint8Array(
    parts.flatMap(([color, count]) => Array.from({ length: count }, () => [...color, 255]).flat())
  )

describe('histogram', () => {
  const pixels = picture([[10, 20, 30], 5], [[10, 200, 0], 3], [[255, 255, 255], 2])
  const histogram = countColors(pixels)

  it('counts every pixel once for each color', () => {
    expect(histogram.pixels).toBe(10)
    expect([histogram.red[10], histogram.red[255]]).toEqual([8, 2])
    expect([histogram.green[20], histogram.green[200], histogram.green[255]]).toEqual([5, 3, 2])
    expect([histogram.blue[30], histogram.blue[0]]).toEqual([5, 3])
    for (const counts of [histogram.red, histogram.green, histogram.blue]) {
      expect(counts.reduce((sum, count) => sum + count)).toBe(10)
    }
  })

  it('finds the colors that reach the ends, but not for a few pixels', () => {
    expect(clippedChannels(histogram, 'bright')).toEqual(['red', 'green', 'blue'])
    expect(clippedChannels(histogram, 'dark')).toEqual(['blue'])
    const few = countColors(picture([[9, 9, 9], 5000], [[0, 0, 0], 1]))
    expect(clippedChannels(few, 'dark')).toEqual([])
  })

  it('fits the chart to the highest count that is not at an end', () => {
    const top = histogramTop(histogram)
    expect(top).toBe(8)
    const path = histogramPath(histogram.red, top)
    expect(path).toContain('L10 0.0L11 100.0')
    expect(path).toContain('L255 75.0L255 100Z')
    expect(histogramTop(countColors(picture([[0, 0, 0], 9])))).toBe(1)
  })

  it('has a region for every place, in the order of the brightness', () => {
    const names = [0, 0.2, 0.4, 0.5, 0.8, 0.95, 1].map((place) => regionAt(place).label)
    expect(names).toEqual([
      'Blacks',
      'Shadows',
      'Contrast',
      'Exposure',
      'Highlights',
      'Whites',
      'Whites'
    ])
  })
})

describe('vectorscope', () => {
  /** The direction of a color in degrees, counted from 3 o'clock to the left. */
  const angle = (color: Color, isRedRight = false) => {
    const [x, y] = scopePlace(color, isRedRight)
    return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360)
  }

  it('has gray in the middle and pure colors in their usual directions', () => {
    for (const value of [0, 90, 255]) {
      const [x, y] = scopePlace([value, value, value], false)
      expect(Math.hypot(x, y)).toBeCloseTo(0, 5)
    }
    // Between blue on the right and red at the top.
    expect(angle([255, 0, 0])).toBe(103)
    expect(angle([0, 0, 255])).toBe(355)
    expect(angle([0, 255, 0])).toBe(230)
    // Opposite colors are across from each other.
    expect(angle([0, 255, 255])).toBe(283)
  })

  it('can turn red to 3 o’clock, and everything else with it', () => {
    expect(angle([255, 0, 0], true) % 360).toBe(0)
    expect(angle([0, 255, 255], true)).toBe(180)
    expect(angle([0, 255, 0], true)).toBe(127)
  })

  it('counts every pixel at the place of its color', () => {
    const size = 65
    const pixels = picture([[255, 0, 0], 7], [[128, 128, 128], 4], [[0, 255, 255], 2])
    const counts = countPlaces(pixels, size, true)
    const middle = 32 * size
    expect([counts[middle + 64], counts[middle + 32], counts[middle]]).toEqual([7, 4, 2])
    expect(counts.reduce((sum, count) => sum + count)).toBe(13)
  })

  it('paints places in their own color, and leaves the others transparent', () => {
    const size = 65
    for (const isRedRight of [false, true]) {
      const counts = countPlaces(picture([[230, 30, 30], 3]), size, isRedRight)
      const image = paintPlaces(counts, size, isRedRight)
      const at = counts.findIndex((count) => count > 0) * 4
      const [r = 0, g = 0, b = 0, alpha = 0] = image.slice(at, at + 4)
      expect(r).toBeGreaterThan(Math.max(g, b) + 80)
      expect(alpha).toBe(255)
      expect(image.reduce((sum, value) => sum + value)).toBe(r + g + b + alpha)
    }
  })
})
