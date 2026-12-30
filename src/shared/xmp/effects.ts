import type { Setting } from './values'

/**
 * What Camera Raw can do to a picture and this app cannot yet, with the settings that turn it on.
 * Zero, "False" and a missing setting mean that it is off. When the app learns one of them, the
 * test for this list fails, as a reminder to remove it here.
 */
export const MISSING_EFFECTS: readonly { label: string; settings: readonly string[] }[] = [
  { label: 'Crop', settings: ['HasCrop'] },
  { label: 'Black and white', settings: ['ConvertToGrayscale'] },
  { label: 'Look', settings: ['Look'] },
  { label: 'Texture', settings: ['Texture'] },
  { label: 'Clarity', settings: ['Clarity2012'] },
  { label: 'Dehaze', settings: ['Dehaze'] },
  { label: 'HDR', settings: ['HDREditMode'] },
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
  return MISSING_EFFECTS.filter((effect) => effect.settings.some((name) => active.has(name))).map(
    ({ label }) => label
  )
}

function isOn({ value }: Setting): boolean {
  switch (value.kind) {
    case 'number':
      return value.number !== 0
    case 'boolean':
      return value.boolean
    case 'text':
      return false
    case 'curve':
      return true
    case 'list':
      return value.items.length > 0
    case 'structure':
      return value.entries.length > 0
  }
}
