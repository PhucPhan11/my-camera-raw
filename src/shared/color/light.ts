import type { Vector } from './matrix'
import { PRO_PHOTO } from './spaces'

/** Light above 1 is white, but Highlights, Whites and Exposure can bring its details back. */
export const MAX_LIGHT = 4

/** How much each color of linear ProPhoto RGB adds to the brightness. */
export const LUMA: Vector = PRO_PHOTO.toXyz[1]

export const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value))

export function smoothstep(from: number, to: number, value: number): number {
  const t = clamp((value - from) / (to - from))
  return t * t * (3 - 2 * t)
}

/** Light in stops. 0 is the light that is just white. */
export const toStops = (light: number): number => Math.log2(Math.max(1e-6, light))

export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export const mapVector = ([x, y, z]: Vector, map: (value: number) => number): Vector => [
  map(x),
  map(y),
  map(z)
]
