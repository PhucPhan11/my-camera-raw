import { GLOW, GLOW_STYLE_NAMES } from './names'
import type { Setting } from './values'

/**
 * What Camera Raw can do to a picture and this app cannot yet, with the settings that turn it on.
 * Zero, "False" and a missing setting mean that it is off, unless `NEUTRAL` says otherwise. When
 * the app learns one of them, the test for this list fails, as a reminder to remove it here.
 */
export const MISSING_EFFECTS: readonly { label: string; settings: readonly string[] }[] = [
  { label: 'Crop', settings: ['HasCrop'] },
  { label: 'Black and white', settings: ['ConvertToGrayscale'] },
  { label: 'Look', settings: ['Look'] },
  { label: 'Texture', settings: ['Texture'] },
  { label: 'Clarity', settings: ['Clarity2012'] },
  { label: 'Dehaze', settings: ['Dehaze'] },
  { label: 'HDR', settings: ['HDREditMode'] },
  { label: 'Refine saturation', settings: ['CurveRefineSaturation'] },
  {
    label: 'Color Mixer',
    settings: ['Hue', 'Saturation', 'Luminance'].flatMap((kind) =>
      ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta'].map(
        (color) => `${kind}Adjustment${color}`
      )
    )
  },
  { label: 'Point Color', settings: ['PointColors'] },
  {
    label: 'Color Grading',
    settings: [
      'SplitToningShadowSaturation',
      'SplitToningHighlightSaturation',
      'ColorGradeMidtoneSat',
      'ColorGradeGlobalSat',
      'ColorGradeShadowLum',
      'ColorGradeMidtoneLum',
      'ColorGradeHighlightLum',
      'ColorGradeGlobalLum'
    ]
  },
  { label: 'Sharpening', settings: ['Sharpness'] },
  { label: 'Noise Reduction', settings: ['LuminanceSmoothing', 'ColorNoiseReduction'] },
  {
    label: 'Lens corrections',
    settings: [
      'LensProfileEnable',
      'AutoLateralCA',
      'LensManualDistortionAmount',
      'VignetteAmount',
      'DefringePurpleAmount',
      'DefringeGreenAmount'
    ]
  },
  {
    label: 'Transform',
    settings: [
      'PerspectiveUpright',
      'PerspectiveVertical',
      'PerspectiveHorizontal',
      'PerspectiveRotate',
      'PerspectiveAspect',
      'PerspectiveScale',
      'PerspectiveX',
      'PerspectiveY'
    ]
  },
  { label: 'Lens Blur', settings: ['LensBlur'] },
  { label: 'Grain', settings: ['GrainAmount'] },
  { label: 'Vignette', settings: ['PostCropVignetteAmount'] },
  {
    label: 'Masks and Retouching',
    settings: [
      'MaskGroupBasedCorrections',
      'GradientBasedCorrections',
      'CircularGradientBasedCorrections',
      'PaintBasedCorrections',
      'RetouchAreas'
    ]
  },
  {
    label: 'Calibration',
    settings: [
      'ShadowTint',
      'RedHue',
      'RedSaturation',
      'GreenHue',
      'GreenSaturation',
      'BlueHue',
      'BlueSaturation'
    ]
  }
]

/** The effects that these settings turn on, but that the picture does not show. */
export function missingEffects(settings: readonly Setting[]): string[] {
  const active = new Set(settings.filter(isOn).map(({ name }) => name))
  const labels = MISSING_EFFECTS.filter((effect) =>
    effect.settings.some((name) => active.has(name))
  ).map(({ label }) => label)
  // A newer version can have more styles.
  const style = settings.find(({ name }) => name === GLOW.style)?.raw ?? '0'
  const isUnknown = !Object.hasOwn(GLOW_STYLE_NAMES, style)
  return isUnknown && active.has(GLOW.amount) ? [...labels, 'Glow'] : labels
}

/** Numbers that change nothing, if that is not zero. */
const NEUTRAL: Readonly<Record<string, number>> = {
  CurveRefineSaturation: 100,
  PerspectiveScale: 100
}

function isOn({ name, value }: Setting): boolean {
  switch (value.kind) {
    case 'number':
      return value.number !== (NEUTRAL[name] ?? 0)
    case 'boolean':
      return value.boolean
    case 'text':
      return false
    case 'curve':
      return true
    case 'list':
      // Camera Raw writes Point Color as a row of -1 when it is not used.
      return value.items.some((item) => item.split(',').some((part) => Number(part) !== -1))
    case 'structure':
      return value.entries.length > 0
  }
}
