import { describe, expect, it } from 'vitest'
import { PANELS, type Range } from '../xmp/panels'
import { formatNumber, fromPosition, parseNumber, startOf, stepOf, toPosition } from './numbers'

const RANGES = PANELS.flatMap((panel) =>
  panel.groups.flatMap((group) =>
    group.settings.flatMap(({ name, range }) => (range ? [[name, range] as const] : []))
  )
)
const rangeOf = (name: string): Range => {
  const range = RANGES.find(([other]) => other === name)?.[1]
  if (!range) throw new Error(`${name} has no range`)
  return range
}

describe('formatNumber', () => {
  it.each([
    ['Exposure2012', 0.63, '+0.63'],
    ['Exposure2012', 0, '0.00'],
    ['Exposure2012', -0.001, '0.00'],
    ['Exposure2012', 9, '+5.00'],
    ['Highlights2012', -60, '-60'],
    ['Shadows2012', 34, '+34'],
    ['Dehaze', -0.4, '0'],
    ['Temperature', 5900, '5900'],
    ['Sharpness', 40, '40'],
    ['SharpenRadius', 1, '+1.0']
  ])('writes %s %f as %s', (name, value, text) => {
    expect(formatNumber(value, rangeOf(name))).toBe(text)
  })
})

describe('parseNumber', () => {
  it.each([
    ['+0,5', 0.5],
    [' -60 ', -60],
    ['\u22125', -5],
    ['.5', 0.5]
  ])('reads %j', (text, number) => {
    expect(parseNumber(text)).toBe(number)
  })

  it.each(['', '-', 'abc', '1e5', '1 2', 'Infinity', '0x10'])('refuses %j', (text) => {
    expect(parseNumber(text)).toBeUndefined()
  })
})

describe('sliders', () => {
  it.each(RANGES)('%s has a range that works', (_name, range) => {
    expect(toPosition(range.min, range)).toBe(0)
    expect(toPosition(range.max, range)).toBe(1)
    expect(fromPosition(0, range)).toBe(range.min)
    expect(fromPosition(1, range)).toBe(range.max)
    const start = startOf(range)
    expect(start).toBeGreaterThanOrEqual(range.min)
    expect(start).toBeLessThanOrEqual(range.max)
    // A step must be visible in the text, or the arrow keys would do nothing.
    expect(formatNumber(start + stepOf(range, false), range)).not.toBe(formatNumber(start, range))
  })

  it('moves the temperature in steps of 50 on a logarithmic scale', () => {
    const range = rangeOf('Temperature')
    expect(fromPosition(0.5, range)).toBe(10000)
    expect(fromPosition(toPosition(5900, range), range)).toBe(5900)
    expect(stepOf(range, true)).toBe(500)
  })
})
