import { clamp, dot, mapVector, MAX_LIGHT, smoothstep } from './light'
import type { Vector } from './matrix'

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
 * What a place does with the light around it. `haze`: it is replaced by soft light with more
 * contrast. `light`: light is added. `halo`: light is added that has a color of its own.
 */
export type GlowKind = 'haze' | 'light' | 'halo'

/**
 * How light spreads to the places around it. The graphics card does the same calculation in
 * `src/renderer/src/render/shaders.ts`, so change both together.
 */
export interface Glow {
  kind: GlowKind
  /** What light is multiplied with for the calculation. All numbers below are for that light. */
  gain: number
  /**
   * Places below `from` do not glow, and those above `to` glow fully. These are square roots of
   * light, which are closer to what the eye sees.
   */
  from: number
  to: number
  /** Brighter light does not glow more. */
  limit: number
  /** How much the brightest places glow in addition, as a multiple of their light. */
  boost: number
  /** What the light from around is multiplied with, in linear ProPhoto RGB. */
  color: Vector
  /** The part of its own light that a place loses to a haze. */
  loss: number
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

/*
 * The numbers for Diffusion, Bloom and Halation follow Camera Raw 18.6, which was measured. See
 * "How close it is to Camera Raw" in docs/decisions/glow.md before changing them. Those for Motion
 * and Streak are our own.
 */

/**
 * Camera Raw makes RAW photos this much brighter before its glow. In this app, the base curve does
 * that later. Measured with gray places of the example: 0.34 stops.
 */
const CAMERA_RAW_GAIN = 1.27

/** Which tones glow: the middle of the change from dark to light, and how far Range moves it. */
const TONES: Record<GlowStyle, { middle: number; range: number }> = {
  Diffusion: { middle: 0.55, range: 0.37 },
  Bloom: { middle: 0.95, range: 0.75 },
  Halation: { middle: 0.98, range: 0.435 },
  Motion: { middle: 0.84, range: 0.74 },
  Streak: { middle: 0.84, range: 0.74 }
}
/** How far this change reaches to both sides of its middle. */
const TONES_WIDTH = 0.18

/** How much each color of linear ProPhoto RGB counts for this. */
export const GLOW_LUMA: Vector = [0.22, 0.52, 0.26]

/** From this light on, places glow more than their light alone would. */
export const GLOW_BOOST_FROM = 0.709

/** The light of a lamp becomes weak when it is spread over a long trail. */
const STRENGTH: Record<GlowStyle, number> = {
  Diffusion: 1,
  Bloom: 1,
  Halation: 1,
  Motion: 1.2,
  Streak: 1.8
}

/** What light is multiplied with at the ends of Warmth, in linear ProPhoto RGB. */
const TINTS = { cool: [0.7, 0.91, 1.3], warm: [1.4, 1.12, 0.6] } as const satisfies Record<
  string,
  Vector
>
/** A haze lies over the whole picture, and gets a weaker tint. */
const HAZE_TINT = 0.79

/** The part of a haze that comes from around a place. The rest is its own light. */
export const HAZE_AROUND = 0.72
/** How a haze changes the contrast. See `hazeLight`. */
export const HAZE_CURVE = [-0.0443, -3.3445, 12.361, -8.4181] as const

/** Returns `undefined` if there is no glow. */
export function prepareGlow(look: GlowLook): Glow | undefined {
  const { style, amount, range, warmth, softness } = look
  const isTrail = TRAIL_STYLES.includes(style)
  if (amount <= 0) return undefined
  const kind = style === 'Diffusion' ? 'haze' : style === 'Halation' ? 'halo' : 'light'
  const middle = TONES[style].middle - TONES[style].range * range
  // The amount of a haze says how much of it replaces the light of a place.
  const strength = kind === 'haze' ? 1 : STRENGTH[style] * amount
  return {
    kind,
    gain: isTrail ? 1 : CAMERA_RAW_GAIN,
    from: middle - TONES_WIDTH,
    to: middle + TONES_WIDTH,
    limit: isTrail ? MAX_LIGHT : 1,
    boost: kind === 'haze' || isTrail ? 0 : 4,
    color: mapVector(tintOf(kind, warmth), (value) => value * strength),
    loss: kind === 'haze' ? amount : 0,
    // Each step of the slider makes it larger by the same factor.
    reach: isTrail ? 0.001 * 12 ** softness : reachOf(look),
    trail: isTrail ? trailOf(look) : undefined
  }
}

/** Each step of Spread makes the glow larger, and the last steps more than the first ones. */
function reachOf({ style, spread }: GlowLook): number {
  if (style === 'Halation') return Math.exp(-1.28 + 1.747 * spread) / 100
  // A haze only goes half as far on this scale.
  const part = style === 'Diffusion' ? spread / 2 : spread
  return Math.exp(-0.585 + 1.223 * part + 1.762 * part ** 2) / 100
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

function tintOf(kind: GlowKind, warmth: number): Vector {
  // From orange to red. Only green changes.
  if (kind === 'halo') return [1, 0.4 - 0.18 * warmth, 0.13]
  const end = warmth < 0 ? TINTS.cool : TINTS.warm
  const part = Math.abs(warmth) * (kind === 'haze' ? HAZE_TINT : 1)
  return mapVector(end, (value) => 1 + (value - 1) * part)
}

/** Otherwise a lamp would be endlessly bright after raising Exposure. */
function limitLight(light: Vector, { gain, limit }: Glow): Vector {
  const scale = Math.min(gain, limit / Math.max(1e-6, ...light))
  return mapVector(light, (value) => value * scale)
}

/** How much a place with this brightness glows, from 0 to 1. */
const shareOf = (level: number, { from, to }: Glow): number =>
  smoothstep(from, to, Math.sqrt(level))

/** The light of a haze: dark tones are darker than before, and the others brighter. */
function hazeLight(light: number): number {
  const x = Math.sqrt(clamp(light))
  const [a, b, c, d] = HAZE_CURVE
  return Math.max(0, x + x * (1 - x) * (a + x * (b + x * (c + x * d)))) ** 2
}

/** The light that a place gives to the places around it. */
export function glowSource(light: Vector, glow: Glow): Vector {
  const limited = limitLight(light, glow)
  if (glow.kind === 'haze') return mapVector(limited, hazeLight)
  const level = dot(limited, GLOW_LUMA)
  const weight = shareOf(level, glow) * (1 + glow.boost * smoothstep(GLOW_BOOST_FROM, 1, level))
  // Film has its halo in one layer, which only sees how bright the light is.
  return glow.kind === 'halo'
    ? [level * weight, level * weight, level * weight]
    : mapVector(limited, (value) => value * weight)
}

/** Adds the glow. `around` is what `glowSource` gives for the places around, blurred. */
export function applyGlow(light: Vector, around: Vector, glow: Glow): Vector {
  const [r, g, b] = mapVector(glow.color, (value) => value / glow.gain)
  if (glow.kind !== 'haze') {
    return [light[0] + around[0] * r, light[1] + around[1] * g, light[2] + around[2] * b]
  }
  const limited = limitLight(light, glow)
  const own = glowSource(light, glow)
  const share = glow.loss * shareOf(dot(limited, GLOW_LUMA), glow)
  const change = (color: 0 | 1 | 2, tint: number) => {
    const haze = own[color] + (around[color] - own[color]) * HAZE_AROUND
    return light[color] + share * (haze * tint - limited[color] / glow.gain)
  }
  return [change(0, r), change(1, g), change(2, b)]
}

/** How often the average of a square is taken. Three times is close to a round, soft blur. */
export const GLOW_PASSES = 3

/** How far each of these squares goes to each side, in pixels of an image with this longer side. */
export const glowRadius = ({ reach }: Glow, longerSide: number): number =>
  (Math.sqrt((12 / GLOW_PASSES) * (reach * longerSide) ** 2 + 1) - 1) / 2
