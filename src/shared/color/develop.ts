import type { CameraProfile } from './camera'
import { baseCurve, pointCurve, type Curve, type Points } from './curves'
import { applyGlow, glowSource, NO_GLOW, prepareGlow, type Glow, type GlowLook } from './glow'
import { clamp, dot, LUMA, mapVector, MAX_LIGHT, smoothstep, toStops } from './light'
import { apply, transpose, type Matrix, type Vector } from './matrix'
import { convert, encodeSrgb, PRO_PHOTO, SRGB } from './spaces'
import type { WhitePoint } from './temperature'

/**
 * The settings that change the picture, as plain numbers. All sliders go from -1 to 1, except
 * `exposure`, which is in stops. Curves go from 0 to 1.
 */
export interface Look {
  /** Missing for the light that the camera assumed. */
  light?: WhitePoint
  exposure: number
  contrast: number
  highlights: number
  shadows: number
  whites: number
  blacks: number
  vibrance: number
  saturation: number
  /** The part of the tone curve that has sliders. */
  parametric: ParametricCurve
  curves: Readonly<Record<'all' | 'red' | 'green' | 'blue', Points | undefined>>
  glow: GlowLook
}

export interface ParametricCurve {
  shadows: number
  darks: number
  lights: number
  highlights: number
  /** Where one part ends and the next one starts. */
  splits: Vector
}

export const NEUTRAL: Look = {
  exposure: 0,
  contrast: 0,
  highlights: 0,
  shadows: 0,
  whites: 0,
  blacks: 0,
  vibrance: 0,
  saturation: 0,
  parametric: { shadows: 0, darks: 0, lights: 0, highlights: 0, splits: [0.25, 0.5, 0.75] },
  curves: { all: undefined, red: undefined, green: undefined, blue: undefined },
  glow: NO_GLOW
}

/**
 * How to turn the colors of the camera into those of the screen. The graphics card does the same
 * calculation in `src/renderer/src/render/shaders.ts`, so change both together.
 */
export interface Develop {
  /** From white balanced camera colors to linear ProPhoto RGB. */
  toProPhoto: Matrix
  /** The brightness of white balanced camera colors. */
  toLuma: Vector
  /** In stops. */
  exposure: number
  highlights: number
  shadows: number
  /** Missing if there is none. */
  glow?: Glow
  tone: ToneTables
  vibrance: number
  saturation: number
}

/** A curve as a table. Its steps are even for the eye, so that dark tones get enough of them. */
export type ToneTable = Float32Array<ArrayBuffer>

/** `all` is applied first and includes the look before any edits. */
export type ToneTables = Readonly<Record<'all' | 'red' | 'green' | 'blue', ToneTable>>

export const TONE_STEPS = 4096
/** Between light and brightness for the eye. */
export const TONE_POWER = 2.2

const toEye = (light: number): number => light ** (1 / TONE_POWER)

/** `curve` goes from light to brightness for the eye. */
function toneTable(curve: Curve): ToneTable {
  return Float32Array.from({ length: TONE_STEPS }, (_, i) =>
    clamp(curve((i / (TONE_STEPS - 1)) ** TONE_POWER * MAX_LIGHT))
  )
}

function lookUp(table: ToneTable, light: number): number {
  const at = toEye(clamp(light / MAX_LIGHT)) * (TONE_STEPS - 1)
  const index = Math.min(TONE_STEPS - 2, Math.floor(at))
  const [from, to] = [table[index] ?? 0, table[index + 1] ?? 0]
  return (from + (to - from) * (at - index)) ** TONE_POWER
}

/*
 * The strengths of the sliders are close to those of Camera Raw 18.6, which was measured. See "The
 * strengths of the sliders" in docs/decisions/rendering.md before changing them.
 */

/** How many stops Highlights and Shadows change a part of the photo, by its brightness. */
export const LOCAL = {
  highlights: { stops: 1.6, from: -5.7, to: 2 },
  shadows: { stops: 3.2, from: -12, to: -1.7 }
} as const

/** How many stops Whites changes a tone, by its brightness. Brightening is stronger. */
const WHITES = { brighter: 1.4, darker: 0.9, from: -6, to: 2 }

/** Vibrance changes strong colors less, and strengthens red and orange less, which protects skin. */
export const VIBRANCE_LOSS = { strong: 0.2, red: 0.8 } as const

/** `area` is the brightness around a pixel, in stops. 0 is the light that is just white. */
export function localStops(area: number, highlights: number, shadows: number): number {
  const { highlights: high, shadows: low } = LOCAL
  return (
    highlights * high.stops * smoothstep(high.from, high.to, area) +
    shadows * low.stops * (1 - smoothstep(low.from, low.to, area))
  )
}

/** The steps that only depend on the brightness, as one curve from light to the eye. */
function toneCurve(look: Look): Curve {
  const points = look.curves.all && pointCurve(look.curves.all)
  const whites = look.whites * (look.whites > 0 ? WHITES.brighter : WHITES.darker)
  return (light) => {
    const area = toStops(light)
    const stops = whites * smoothstep(WHITES.from, WHITES.to, area)
    let value = toEye(baseCurve(light * 2 ** stops))
    value = applyBlacks(value, look.blacks)
    // Around a middle that stays the same. Up to 1.8, the curve never goes down.
    value += look.contrast * 1.8 * value * (1 - value) * (value - 0.45)
    value = applyParametric(value, look.parametric)
    return points ? points(value) : value
  }
}

function applyBlacks(value: number, blacks: number): number {
  if (blacks > 0) {
    // Brightens dark tones most, but keeps black black.
    return value + (blacks * 0.24 * (1 - value) ** 1.3 * value) / (value + 0.22)
  }
  // Moves the point where black starts, so that dark tones become black. It begins gently.
  const black = 0.2 * (-blacks) ** 1.5
  return Math.max(0, (value - black) / (1 - black))
}

/** Each slider moves its own part of the curve most, and the parts beside it a little. */
function applyParametric(value: number, { splits, ...amounts }: ParametricCurve): number {
  const [dark, middle, light] = splits
  const bump = (from: number, top: number, to: number) =>
    value < top ? smoothstep(from, top, value) : 1 - smoothstep(top, to, value)
  const change =
    amounts.shadows * dark * bump(0, dark * 0.6, middle) +
    amounts.darks * (middle - dark * 0.5) * bump(0, (dark + middle) / 2, light) +
    amounts.lights * (light - middle * 0.5) * 0.6 * bump(dark, (middle + light) / 2, 1) +
    amounts.highlights * (1 - light) * bump(middle, 1 - (1 - light) * 0.6, 1)
  return clamp(value + change * 0.3)
}

const channelTable = (points: Points | undefined): ToneTable => {
  const curve = points && pointCurve(points)
  return toneTable((light) => {
    const value = toEye(clamp(light))
    return curve ? curve(value) : value
  })
}

/** Prepares the calculation for all pixels. */
export function prepareDevelop(look: Look, profile: CameraProfile): Develop {
  const { curves } = look
  return {
    toProPhoto: profile.toProPhoto(look.light ?? profile.asShot),
    toLuma: lumaOf(profile),
    exposure: look.exposure,
    highlights: look.highlights,
    shadows: look.shadows,
    glow: prepareGlow(look.glow),
    tone: {
      all: toneTable(toneCurve(look)),
      red: channelTable(curves.red),
      green: channelTable(curves.green),
      blue: channelTable(curves.blue)
    },
    // Strengthening colors begins gently.
    vibrance: look.vibrance > 0 ? look.vibrance ** 1.6 : look.vibrance,
    saturation: look.saturation
  }
}

/** The brightness of white balanced camera colors. It stays the same when settings change. */
export const lumaOf = (profile: CameraProfile): Vector =>
  apply(transpose(profile.toProPhoto(profile.asShot)), LUMA)

/** Applies a curve to the strongest and weakest color. The third keeps its place between them. */
function applyTone(color: Vector, table: ToneTable): Vector {
  const high = Math.max(...color)
  const low = Math.min(...color)
  const [newHigh, newLow] = [lookUp(table, high), lookUp(table, low)]
  const scale = high > low ? (newHigh - newLow) / (high - low) : 0
  return mapVector(color, (value) => newLow + (value - low) * scale)
}

function applySaturation(color: Vector, { vibrance, saturation }: Develop): Vector {
  const [r, g, b] = color
  const high = Math.max(r, g, b)
  const current = high > 0 ? 1 - Math.min(r, g, b) / high : 0
  const red = high > 0 && vibrance > 0 ? Math.max(0, r - Math.max(g, b)) / high : 0
  const reach = 1 - VIBRANCE_LOSS.strong * current - VIBRANCE_LOSS.red * red
  const factor = (1 + saturation) * (1 + vibrance * reach)
  const gray = dot(color, LUMA)
  return mapVector(color, (value) => Math.max(0, gray + (value - gray) * factor))
}

/** The light of a pixel in linear ProPhoto RGB, after the steps that work like a camera. */
export function lightOf(
  camera: Vector,
  { toProPhoto, toLuma, exposure, highlights, shadows }: Develop,
  area = toStops(dot(camera, toLuma))
): Vector {
  const gain = 2 ** (exposure + localStops(area + exposure, highlights, shadows))
  return mapVector(apply(toProPhoto, camera), (value) => Math.max(0, value * gain))
}

const TO_SCREEN = convert(PRO_PHOTO, SRGB)

/** The color on an sRGB screen, with values from 0 to 1. */
export function developPixel(
  camera: Vector,
  develop: Develop,
  /** The brightness around the pixel, in stops and without edits. By default its own. */
  area?: number,
  /** The blurred light of the places around that glow. By default its own. */
  around?: Vector
): Vector {
  const { glow, tone } = develop
  const own = lightOf(camera, develop, area)
  const light = glow ? applyGlow(own, around ?? glowSource(own, glow), glow) : own
  const [r, g, b] = applyTone(light, tone.all)
  const curved: Vector = [lookUp(tone.red, r), lookUp(tone.green, g), lookUp(tone.blue, b)]
  const screen = apply(TO_SCREEN, applySaturation(curved, develop))
  return mapVector(screen, (value) => encodeSrgb(clamp(value)))
}
