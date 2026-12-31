import { dot, LUMA, mapVector, MAX_LIGHT, smoothstep, toStops } from './light'
import { apply, type Vector } from './matrix'
import { convert, PRO_PHOTO, SRGB } from './spaces'

export const GLOW_STYLES = ['Diffusion', 'Bloom', 'Halation', 'Motion', 'Streak'] as const
export type GlowStyle = (typeof GLOW_STYLES)[number]

/** These draw the light out in a direction. Only they use `direction` and `softness`. */
export const TRAIL_STYLES: readonly GlowStyle[] = ['Motion', 'Streak']

/** The settings of the glow. `warmth` goes from -1 to 1, and those without a unit from 0 to 1. */
export interface GlowLook {
  style: GlowStyle
  amount: number
  /** Which tones glow: only the brightest ones, or nearly all. */
  range: number
  /** How far the light goes. */
  spread: number
  warmth: number
  /** In degrees, against the clock. 0 is to the right of the upright photo, and 90 is up. */
  direction: number
  /** How wide and soft a trail is. */
  softness: number
}

export const NO_GLOW: GlowLook = {
  style: 'Diffusion',
  amount: 0,
  range: 0.5,
  spread: 0.5,
  warmth: 0,
  direction: 0,
  softness: 0.5
}

/**
 * How light spreads to the places around it. The graphics card does the same calculation in
 * `src/renderer/src/render/shaders.ts`, so change both together.
 */
export interface Glow {
  /** Places below `from` do not glow, and those above `to` glow fully. In stops, see `toStops`. */
  from: number
  to: number
  /** What the light from around is multiplied with, in linear ProPhoto RGB. */
  color: Vector
  /** The part of its own light that a place loses to the places around it. */
  loss: number
  /** Whether the light is only added where it is stronger than that of the place itself. */
  isHalo: boolean
  /** How far the light goes to all sides, as a part of the longer side of the photo. */
  reach: number
  /** Missing if the light goes to all sides only. */
  trail?: Trail
}

/** Light that is drawn out in a direction. */
export interface Trail {
  /** The direction in the upright photo, with a length of 1. `y` goes down. */
  x: number
  y: number
  /** As a part of the longer side of the photo. */
  length: number
  /** Whether it goes in the opposite direction too. */
  goesBothWays: boolean
}

/** The strongest effect of each style. */
const STRENGTH: Record<GlowStyle, number> = {
  Diffusion: 0.5,
  Bloom: 0.9,
  Halation: 0.8,
  // The light of a lamp becomes weak when it is spread over a long trail.
  Motion: 1.2,
  Streak: 1.8
}

/** Colors of the light in linear sRGB, for the ends and the middle of Warmth. */
const TINTS = {
  light: { cool: [0.55, 0.8, 1], middle: [1, 1, 1], warm: [1, 0.78, 0.5] },
  halo: { cool: [1, 0.65, 0.1], middle: [1, 0.32, 0.07], warm: [1, 0.09, 0.03] }
} as const satisfies Record<string, Record<'cool' | 'middle' | 'warm', Vector>>

const TO_PRO_PHOTO = convert(SRGB, PRO_PHOTO)

/** Returns `undefined` if there is no glow. */
export function prepareGlow(look: GlowLook): Glow | undefined {
  const { style, amount, spread, warmth, softness } = look
  const isTrail = TRAIL_STYLES.includes(style)
  if (amount <= 0) return undefined
  // A haze lies over the whole picture, so more tones are a part of it.
  const range = style === 'Diffusion' ? 0.5 + look.range / 2 : look.range
  const to = -4 * range ** 2
  const strength = STRENGTH[style] * amount
  return {
    from: to - 1 - 3 * range,
    to,
    color: mapVector(tintOf(style, warmth), (value) => value * strength),
    loss: style === 'Diffusion' ? strength : 0,
    isHalo: style === 'Halation',
    // Each step of the slider makes it larger by the same factor.
    reach: isTrail ? 0.001 * 12 ** softness : 0.004 * 16 ** spread,
    trail: isTrail ? trailOf(look) : undefined
  }
}

function trailOf({ style, direction, spread }: GlowLook): Trail {
  const angle = (direction * Math.PI) / 180
  return {
    x: Math.cos(angle),
    y: -Math.sin(angle),
    length: 0.02 * 16 ** spread,
    goesBothWays: style === 'Streak'
  }
}

/** How much light is left after a part of the trail, from 0 to 1. It ends softly. */
export const trailWeight = (part: number): number => Math.max(0, 1 - part) ** 2

function tintOf(style: GlowStyle, warmth: number): Vector {
  const { cool, middle, warm } = TINTS[style === 'Halation' ? 'halo' : 'light']
  const [r, g, b] = warmth < 0 ? cool : warm
  const part = Math.abs(warmth)
  const mixed: Vector = [
    middle[0] + (r - middle[0]) * part,
    middle[1] + (g - middle[1]) * part,
    middle[2] + (b - middle[2]) * part
  ]
  const tint = apply(TO_PRO_PHOTO, mixed)
  // Warmth changes the color of a haze, but not how bright it is.
  return style === 'Halation' ? tint : mapVector(tint, (value) => value / dot(tint, LUMA))
}

/** The light that a place gives to the places around it. */
export function glowSource(light: Vector, { from, to }: Glow): Vector {
  // Otherwise a lamp would be endlessly bright after raising Exposure.
  const limit = Math.min(1, MAX_LIGHT / Math.max(1e-6, ...light))
  const share = limit * smoothstep(from, to, toStops(dot(light, LUMA) * limit))
  return mapVector(light, (value) => value * share)
}

/** Adds the glow. `around` is what `glowSource` gives for the places around, blurred. */
export function applyGlow(light: Vector, around: Vector, glow: Glow): Vector {
  const { color, loss, isHalo } = glow
  const own = glowSource(light, glow)
  const halo = Math.max(0, dot(around, LUMA) - dot(own, LUMA))
  const [r, g, b] = isHalo ? [halo, halo, halo] : around
  return [
    light[0] - own[0] * loss + r * color[0],
    light[1] - own[1] * loss + g * color[1],
    light[2] - own[2] * loss + b * color[2]
  ]
}

/** How often the average of a square is taken. Three times is close to a round, soft blur. */
export const GLOW_PASSES = 3

/** How far each of these squares goes to each side, in pixels of an image with this longer side. */
export const glowRadius = ({ reach }: Glow, longerSide: number): number =>
  (Math.sqrt((12 / GLOW_PASSES) * (reach * longerSide) ** 2 + 1) - 1) / 2
