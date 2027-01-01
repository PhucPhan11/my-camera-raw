import { GLOW, GLOW_STYLE_NAMES } from '../xmp/names'
import type { CurvePoint, Setting } from '../xmp/values'
import type { Points } from './curves'
import { NEUTRAL, type Look } from './develop'
import { NO_GLOW, type GlowLook } from './glow'
import type { WhitePoint } from './temperature'

/** Reads the settings that change the picture. `PREVIEWED` in `panels.ts` lists the same ones. */
export function lookOf(settings: readonly Setting[], asShot: WhitePoint): Look {
  const byName = new Map(settings.map((setting) => [setting.name, setting]))
  const number = (name: string): number | undefined => {
    const value = byName.get(name)?.value
    return value?.kind === 'number' ? value.number : undefined
  }
  // A file can have any number, but the calculation is only made for those of the sliders.
  const slider = (name: string): number => clamp((number(name) ?? 0) / 100, -1, 1)
  // Camera Raw ignores such numbers for its glow, instead of using the nearest one.
  const glow = (name: string, fallback: number, min = 0): number => {
    const value = number(name)
    return value !== undefined && value >= min && value <= 100 ? value / 100 : fallback
  }
  const curve = (name: string): Points | undefined => {
    const value = byName.get(name)?.value
    return value?.kind === 'curve' && !isLinear(value.points)
      ? value.points.map(([x, y]) => [clamp(x / 255, 0, 1), clamp(y / 255, 0, 1)] as const)
      : undefined
  }
  const split = (name: string, fallback: number): number =>
    clamp((number(name) ?? fallback) / 100, 0.05, 0.95)

  const dark = Math.min(0.7, split('ParametricShadowSplit', 25))
  const middle = Math.max(dark + 0.05, split('ParametricMidtoneSplit', 50))
  const light = Math.max(middle + 0.05, split('ParametricHighlightSplit', 75))

  return {
    ...NEUTRAL,
    light: lightOf(byName.get('WhiteBalance')?.raw, number('Temperature'), number('Tint'), asShot),
    exposure: clamp(number('Exposure2012') ?? 0, -10, 10),
    contrast: slider('Contrast2012'),
    highlights: slider('Highlights2012'),
    shadows: slider('Shadows2012'),
    whites: slider('Whites2012'),
    blacks: slider('Blacks2012'),
    vibrance: slider('Vibrance'),
    saturation: slider('Saturation'),
    parametric: {
      shadows: slider('ParametricShadows'),
      darks: slider('ParametricDarks'),
      lights: slider('ParametricLights'),
      highlights: slider('ParametricHighlights'),
      splits: [dark, middle, Math.min(0.99, light)]
    },
    curves: {
      all: curve('ToneCurvePV2012'),
      red: curve('ToneCurvePV2012Red'),
      green: curve('ToneCurvePV2012Green'),
      blue: curve('ToneCurvePV2012Blue')
    },
    glow: {
      ...styleOf(byName.get(GLOW.style)?.raw, glow(GLOW.amount, 0)),
      range: glow(GLOW.range, NO_GLOW.range),
      spread: glow(GLOW.spread, NO_GLOW.spread),
      warmth: glow(GLOW.warmth, 0, -100),
      direction: clamp(number(GLOW.direction) ?? 0, -180, 180),
      softness: glow(GLOW.softness, NO_GLOW.softness)
    }
  }
}

/** A newer version can have more styles. They are not shown, instead of looking like another one. */
function styleOf(raw: string | undefined, amount: number): Pick<GlowLook, 'style' | 'amount'> {
  const style = Object.entries(GLOW_STYLE_NAMES).find(([value]) => value === raw)?.[1]
  const isUnknown = raw !== undefined && style === undefined
  return { style: style ?? NO_GLOW.style, amount: isUnknown ? 0 : amount }
}

/** With "As Shot", the numbers in the file are only for information. */
function lightOf(
  name: string | undefined,
  temperature: number | undefined,
  tint: number | undefined,
  asShot: WhitePoint
): WhitePoint | undefined {
  if (name === 'As Shot' || (temperature === undefined && tint === undefined)) return undefined
  return {
    temperature: clamp(temperature ?? asShot.temperature, 2000, 50000),
    tint: clamp(tint ?? asShot.tint, -150, 150)
  }
}

const isLinear = (points: readonly CurvePoint[]): boolean => points.every(([x, y]) => x === y)

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))
