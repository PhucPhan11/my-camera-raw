import { multiply, transpose } from '../color/matrix'
import { adapt, D65, DISPLAY_P3, SRGB, toChromaticity, type RgbSpace } from '../color/spaces'
import type { ColorSpaceName } from './options'
import { join } from './directory'

/** The white of all ICC profiles, a rounded D50. */
const PROFILE_WHITE = [0.9642, 1, 0.8249] as const

/** The spaces to export in. Both use the curve of sRGB. */
export const EXPORT_SPACES: Readonly<Record<ColorSpaceName, { name: string; space: RgbSpace }>> = {
  srgb: { name: 'sRGB', space: SRGB },
  'display-p3': { name: 'Display P3', space: DISPLAY_P3 }
}

/** Tells other programs what the numbers in the file mean. This is a small ICC profile, version 4. */
export function iccProfile(colorSpace: ColorSpaceName): Uint8Array {
  const { name, space } = EXPORT_SPACES[colorSpace]
  const adaptation = adapt(D65, toChromaticity(PROFILE_WHITE))
  const [red, green, blue] = transpose(multiply(adaptation, space.toXyz))
  const curve = parametricCurve()
  const tags: [string, Uint8Array][] = [
    ['desc', text(name)],
    ['cprt', text('CC0')],
    ['wtpt', xyz(PROFILE_WHITE)],
    ['chad', numbers('sf32', adaptation.flat())],
    ['rXYZ', xyz(red)],
    ['gXYZ', xyz(green)],
    ['bXYZ', xyz(blue)],
    ['rTRC', curve],
    ['gTRC', curve],
    ['bTRC', curve]
  ]

  const table = new DataView(new ArrayBuffer(4 + tags.length * 12))
  table.setUint32(0, tags.length)
  const parts: Uint8Array[] = []
  const places = new Map<Uint8Array, number>()
  let end = 128 + table.byteLength
  tags.forEach(([signature, data], index) => {
    // The three curves are the same, so they share one place.
    const at = places.get(data) ?? end
    if (at === end) {
      places.set(data, at)
      parts.push(data)
      end += data.length
    }
    setText(table, 4 + index * 12, signature)
    table.setUint32(8 + index * 12, at)
    table.setUint32(12 + index * 12, data.length)
  })

  const header = new DataView(new ArrayBuffer(128))
  header.setUint32(0, end)
  header.setUint32(8, 0x04300000)
  setText(header, 12, 'mntr')
  setText(header, 16, 'RGB ')
  setText(header, 20, 'XYZ ')
  ;[2026, 1, 1].forEach((value, index) => header.setUint16(24 + index * 2, value))
  setText(header, 36, 'acsp')
  PROFILE_WHITE.forEach((value, index) => header.setInt32(68 + index * 4, fixed(value)))
  return join([new Uint8Array(header.buffer), new Uint8Array(table.buffer), ...parts])
}

/** Numbers with 16 digits after the point, in binary. */
const fixed = (value: number): number => Math.round(value * 65536)

function numbers(type: string, values: readonly number[]): Uint8Array {
  const view = new DataView(new ArrayBuffer(8 + values.length * 4))
  setText(view, 0, type)
  values.forEach((value, index) => view.setInt32(8 + index * 4, fixed(value)))
  return new Uint8Array(view.buffer)
}

const xyz = (values: readonly number[]): Uint8Array => numbers('XYZ ', values)

/** The curve of sRGB: a power, with a straight line for dark values. */
function parametricCurve(): Uint8Array {
  const curve = numbers('para', [0, 2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045])
  // The first number is not a value, but says which kind of curve it is.
  new DataView(curve.buffer).setUint16(8, 3)
  return curve
}

function text(value: string): Uint8Array {
  const size = 28 + value.length * 2
  const view = new DataView(new ArrayBuffer(size + ((4 - (size % 4)) % 4)))
  setText(view, 0, 'mluc')
  view.setUint32(8, 1)
  view.setUint32(12, 12)
  setText(view, 16, 'enUS')
  view.setUint32(20, value.length * 2)
  view.setUint32(24, 28)
  ;[...value].forEach((letter, index) => view.setUint16(28 + index * 2, letter.charCodeAt(0)))
  return new Uint8Array(view.buffer)
}

function setText(view: DataView, at: number, value: string): void {
  ;[...value].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)))
}
