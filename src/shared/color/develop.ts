import { baseCurve, type Curve } from './curves'
import { apply, type Matrix, type Vector } from './matrix'
import { convert, encodeSrgb, PRO_PHOTO, SRGB } from './spaces'

/**
 * How to turn the colors of the camera into those of the screen. The graphics card does the same
 * calculation in `src/renderer/src/render/shaders.ts`, so change both together.
 */
export interface Develop {
  /** From white balanced camera colors to linear ProPhoto RGB. */
  toProPhoto: Matrix
  tone: ToneTable
}

/** A curve as a table. Its steps are even for the eye, so that dark tones get enough of them. */
export type ToneTable = Float32Array<ArrayBuffer>

export const TONE_STEPS = 4096
export const TONE_POWER = 2.2

export function toneTable(curve: Curve = baseCurve): ToneTable {
  return Float32Array.from(
    { length: TONE_STEPS },
    (_, i) => curve((i / (TONE_STEPS - 1)) ** TONE_POWER) ** (1 / TONE_POWER)
  )
}

function lookUp(table: ToneTable, light: number): number {
  const at = Math.min(1, Math.max(0, light)) ** (1 / TONE_POWER) * (TONE_STEPS - 1)
  const index = Math.min(TONE_STEPS - 2, Math.floor(at))
  const [from, to] = [table[index] ?? 0, table[index + 1] ?? 0]
  return (from + (to - from) * (at - index)) ** TONE_POWER
}

/** Applies a curve to the strongest and weakest color. The third keeps its place between them. */
function applyTone(color: Vector, table: ToneTable): Vector {
  const high = Math.max(...color)
  const low = Math.min(...color)
  const [newHigh, newLow] = [lookUp(table, high), lookUp(table, low)]
  const scale = high > low ? (newHigh - newLow) / (high - low) : 0
  return mapVector(color, (value) => newLow + (value - low) * scale)
}

const TO_SCREEN = convert(PRO_PHOTO, SRGB)

/** The color on an sRGB screen, with values from 0 to 1. */
export function developPixel(camera: Vector, { toProPhoto, tone }: Develop): Vector {
  const light = mapVector(apply(toProPhoto, camera), (value) => Math.max(0, value))
  const screen = apply(TO_SCREEN, applyTone(light, tone))
  return mapVector(screen, (value) => encodeSrgb(Math.min(1, Math.max(0, value))))
}

const mapVector = ([x, y, z]: Vector, map: (value: number) => number): Vector => [
  map(x),
  map(y),
  map(z)
]
