import { apply, diagonal, invert, multiply, transpose, type Matrix, type Vector } from './matrix'

/** A color without its brightness, in the CIE 1931 diagram. */
export type Chromaticity = readonly [x: number, y: number]

export const D50: Chromaticity = [0.3457, 0.3585]
export const D65: Chromaticity = [0.3127, 0.329]

export const toXyz = ([x, y]: Chromaticity): Vector => [x / y, 1, (1 - x - y) / y]

export function toChromaticity([x, y, z]: Vector): Chromaticity {
  const sum = x + y + z
  return [x / sum, y / sum]
}

const BRADFORD: Matrix = [
  [0.8951, 0.2664, -0.1614],
  [-0.7502, 1.7135, 0.0367],
  [0.0389, -0.0685, 1.0296]
]

/** Changes colors seen under one light into those that look the same under another one. */
export function adapt(from: Chromaticity, to: Chromaticity): Matrix {
  const a = apply(BRADFORD, toXyz(from))
  const b = apply(BRADFORD, toXyz(to))
  const scale = diagonal([b[0] / a[0], b[1] / a[1], b[2] / a[2]])
  return multiply(inverse(BRADFORD), scale, BRADFORD)
}

export interface RgbSpace {
  /** From linear RGB to XYZ. White is (1, 1, 1) and has the brightness 1. */
  toXyz: Matrix
  white: Chromaticity
}

function rgbSpace(
  primaries: readonly [Chromaticity, Chromaticity, Chromaticity],
  white: Chromaticity
): RgbSpace {
  const [r, g, b] = primaries
  const columns = transpose([toXyz(r), toXyz(g), toXyz(b)])
  const scale = apply(inverse(columns), toXyz(white))
  return { toXyz: multiply(columns, diagonal(scale)), white }
}

export const SRGB = rgbSpace(
  [
    [0.64, 0.33],
    [0.3, 0.6],
    [0.15, 0.06]
  ],
  D65
)

export const DISPLAY_P3 = rgbSpace(
  [
    [0.68, 0.32],
    [0.265, 0.69],
    [0.15, 0.06]
  ],
  D65
)

/** Large enough for all colors that a camera records. All edits are calculated in it. */
export const PRO_PHOTO = rgbSpace(
  [
    [0.734699, 0.265301],
    [0.159597, 0.840403],
    [0.036598, 0.000105]
  ],
  D50
)

/** From one linear RGB space to another one. */
export const convert = (from: RgbSpace, to: RgbSpace): Matrix =>
  multiply(inverse(to.toXyz), adapt(from.white, to.white), from.toXyz)

/** The curve of sRGB and Display P3, from light to the stored value. */
export const encodeSrgb = (light: number): number =>
  light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055

export const decodeSrgb = (value: number): number =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4

function inverse(matrix: Matrix): Matrix {
  const result = invert(matrix)
  if (!result) throw new Error('The matrix has no inverse')
  return result
}
