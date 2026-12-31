import { describe, expect, it } from 'vitest'
import {
  ANCHORS,
  blendMarks,
  DEFAULT_WATERMARK,
  findWatermarkProblem,
  hasMarks,
  letterSize,
  logoSize,
  placeMarks,
  toWatermark,
  type DrawnMark,
  type Watermark
} from './watermark'

const change = (logo: object, text: object = {}): Watermark => ({
  logo: { ...DEFAULT_WATERMARK.logo, ...logo },
  text: { ...DEFAULT_WATERMARK.text, ...text }
})

describe('settings', () => {
  it('are off at first', () => {
    expect(hasMarks(DEFAULT_WATERMARK)).toBe(false)
    expect(findWatermarkProblem(DEFAULT_WATERMARK)).toBeUndefined()
  })

  it('need something to draw for each mark that is on', () => {
    expect(findWatermarkProblem(change({ isOn: true }))).toContain('Choose a logo')
    expect(findWatermarkProblem(change({ isOn: true, id: 'a' }))).toBeUndefined()
    expect(findWatermarkProblem(change({}, { isOn: true, value: '  ' }))).toContain('Type the text')
    expect(findWatermarkProblem(change({}, { isOn: true, value: 'Ann' }))).toBeUndefined()
    expect(findWatermarkProblem(change({ isOn: true, id: 'a' }, { isOn: true }))).toBeDefined()
  })

  it('stay the same when they are saved and read', () => {
    const watermark = change(
      { isOn: true, id: 'own:logo.png', size: 60, margin: 0, opacity: 5, anchor: 'top-left' },
      {
        isOn: true,
        value: '© Giáng sinh 2026',
        size: 0.5,
        color: '#12abEF',
        anchor: 'middle-center'
      }
    )
    expect(toWatermark(JSON.parse(JSON.stringify(watermark)))).toEqual(watermark)
  })

  it('get their default one by one if they are missing or wrong', () => {
    for (const data of [undefined, null, 'text', 5, [], {}, { logo: null, text: 'x' }]) {
      expect(toWatermark(data)).toEqual(DEFAULT_WATERMARK)
    }
    const wrong = {
      logo: { isOn: true, id: 5, size: 61, margin: '2', opacity: 50, anchor: 'top', path: 'C:' },
      text: { isOn: 1, value: 'two\nlines', color: 'red', size: null, margin: 20, opacity: NaN }
    }
    expect(toWatermark(wrong)).toEqual(change({ isOn: true, opacity: 50 }, { margin: 20 }))
    const text = (value: string) => toWatermark({ text: { value } }).text.value
    expect(text('a'.repeat(200))).toHaveLength(200)
    expect(text('a'.repeat(201))).toBe('')
  })
})

describe('sizes', () => {
  it('depend on the shorter side, so wide and upright pictures get the same mark', () => {
    const logo = { width: 40, height: 20 }
    expect(logoSize({ width: 1000, height: 500 }, logo, 20)).toEqual({ width: 100, height: 50 })
    expect(logoSize({ width: 500, height: 1000 }, logo, 20)).toEqual({ width: 100, height: 50 })
    const upright = { width: 20, height: 40 }
    expect(logoSize({ width: 500, height: 500 }, upright, 20)).toEqual({ width: 50, height: 100 })
    expect(letterSize({ width: 6000, height: 4000 }, 3.5)).toBe(140)
  })

  it('are never zero', () => {
    const tiny = { width: 3, height: 2 }
    expect(logoSize(tiny, { width: 5000, height: 10 }, 2)).toEqual({ width: 1, height: 1 })
    expect(letterSize(tiny, 0.5)).toBe(6)
  })
})

describe('places', () => {
  const picture = { width: 1000, height: 500 }
  const mark = { width: 100, height: 50, margin: 4 }

  it('are at the nine anchors', () => {
    const places = ANCHORS.map((anchor) => placeMarks(picture, [{ ...mark, anchor }])[0])
    // The same numbers as in the tests of dupimg, where the watermark comes from.
    const [xs, ys] = [
      [20, 450, 880],
      [20, 225, 430]
    ]
    expect(places).toEqual(ys.flatMap((y) => xs.map((x) => ({ x, y }))))
  })

  it('are below each other for the same anchor, with the margin of the first mark', () => {
    const text = { width: 60, height: 30, margin: 10 }
    // The space between them is 1% of the shorter side.
    const place = (anchor: (typeof ANCHORS)[number]) =>
      placeMarks(picture, [
        { ...mark, anchor },
        { ...text, anchor }
      ])
    expect(place('top-left')).toEqual([
      { x: 20, y: 20 },
      { x: 20, y: 75 }
    ])
    expect(place('bottom-right')).toEqual([
      { x: 880, y: 395 },
      { x: 920, y: 450 }
    ])
    expect(place('middle-center')).toEqual([
      { x: 450, y: 207 },
      { x: 470, y: 262 }
    ])
  })

  it('do not depend on each other for two anchors', () => {
    const places = placeMarks(picture, [
      { ...mark, anchor: 'top-left' },
      { width: 60, height: 30, margin: 10, anchor: 'bottom-right' }
    ])
    expect(places).toEqual([
      { x: 20, y: 20 },
      { x: 890, y: 420 }
    ])
  })

  it('can be outside of a picture that is smaller than the mark', () => {
    const small = { width: 60, height: 40 }
    expect(placeMarks(small, [{ ...mark, margin: 0, anchor: 'middle-center' }])).toEqual([
      { x: -20, y: -5 }
    ])
  })
})

describe('blending', () => {
  const solid = (
    color: readonly number[],
    place: { x: number; y: number; width: number; height: number },
    opacity = 1
  ): DrawnMark => {
    const pixels = new Uint8Array(place.width * place.height * 4)
    for (let at = 0; at < pixels.length; at += 4) pixels.set(color, at)
    return { ...place, opacity, pixels }
  }
  const red = [255, 0, 0, 255]

  it('mixes a mark with the picture by its opacity', () => {
    const place = { x: 0, y: 0, width: 1, height: 1 }
    const part = { width: 1, firstRow: 0, rows: 1 }
    const mix = (below: number[], ...marks: DrawnMark[]) => {
      const values = new Uint8Array(below)
      blendMarks(values, part, marks)
      return [...values]
    }
    // Also a number from the tests of dupimg.
    expect(mix([0, 0, 0, 255], solid(red, place, 0.5))).toEqual([128, 0, 0, 255])
    expect(mix([10, 20, 30, 255], solid(red, place))).toEqual([255, 0, 0, 255])
    expect(mix([10, 20, 30, 255], solid([255, 0, 0, 0], place))).toEqual([10, 20, 30, 255])
    expect(mix([200, 200, 200, 255], solid([0, 0, 0, 51], place, 0.5))).toEqual([
      180, 180, 180, 255
    ])
    // The second mark is drawn over the first one, each with its own opacity.
    const two = [solid(red, place), solid([0, 0, 255, 255], place, 0.2)]
    expect(mix([0, 0, 0, 255], ...two)).toEqual([204, 0, 51, 255])

    const numbers = new Float32Array([0.2, 0.4, 0.6, 1])
    blendMarks(numbers, part, [solid(red, place, 0.25)])
    ;[0.4, 0.3, 0.45, 1].forEach((value, index) => expect(numbers[index]).toBeCloseTo(value, 6))
  })

  /** A picture where every value is different from its neighbors. */
  const picture = (
    Kind: typeof Uint8Array | typeof Float32Array,
    width: number,
    height: number
  ) => {
    const values = new Kind(width * height * 4)
    const max = Kind === Uint8Array ? 1 : 251
    for (let at = 0; at < values.length; at++) values[at] = ((at * 7) % 251) / max
    return values
  }

  it('changes only what is under a mark', () => {
    const [width, height] = [20, 12]
    const place = { x: 5, y: 3, width: 6, height: 4 }
    for (const Kind of [Uint8Array, Float32Array]) {
      const before = picture(Kind, width, height)
      const after = before.slice()
      blendMarks(after, { width, firstRow: 0, rows: height }, [solid(red, place, 0.5)])
      after.forEach((value, index) => {
        const [x, y] = [Math.floor(index / 4) % width, Math.floor(index / 4 / width)]
        const isUnder = x >= 5 && x < 11 && y >= 3 && y < 7 && index % 4 < 3
        if (!isUnder) expect(value).toBe(before[index])
        else if (index % 4 === 0) expect(value).toBeGreaterThan(before[index] ?? 0)
      })
    }
  })

  it('gives the same picture in one part and in many', () => {
    const [width, height] = [16, 30]
    const pixels = picture(Uint8Array, 9, 22) as Uint8Array
    const marks: DrawnMark[] = [
      { x: 2, y: 4, width: 9, height: 22, opacity: 0.7, pixels },
      solid(red, { x: 0, y: 9, width: 16, height: 2 }, 0.3),
      solid(red, { x: 15, y: 29, width: 1, height: 1 })
    ]
    for (const Kind of [Uint8Array, Float32Array]) {
      const whole = picture(Kind, width, height)
      const parts = whole.slice()
      blendMarks(whole, { width, firstRow: 0, rows: height }, marks)
      const ROWS = 8
      for (let firstRow = 0; firstRow < height; firstRow += ROWS) {
        const rows = Math.min(ROWS, height - firstRow)
        const start = firstRow * width * 4
        blendMarks(
          parts.subarray(start, start + rows * width * 4),
          { width, firstRow, rows },
          marks
        )
      }
      expect(parts).toEqual(whole)
    }
  })
})
