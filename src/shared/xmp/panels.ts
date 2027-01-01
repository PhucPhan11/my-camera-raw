import { GLOW_STYLES, TRAIL_STYLES } from '../color/glow'
import { GLOW } from './names'
import type { Setting } from './values'

export interface Range {
  min: number
  max: number
  /** Temperature spans a wide range, so its slider uses a logarithmic scale. */
  log?: boolean
  /** Digits after the decimal point. None by default. */
  decimals?: number
  /** One step with the arrow keys. By default, the smallest one that `decimals` allows. */
  step?: number
  /** Whether positive numbers get a plus sign. By default, if the range includes negative ones. */
  signed?: boolean
  /** Where the slider starts when the setting is not set. By default at 0, or at `min`. */
  start?: number
}

export interface SettingDefinition {
  name: string
  label: string
  range?: Range
  /** Display names for coded values, for example `1` for "On". */
  names?: Readonly<Record<string, string>>
  /** Hidden when missing, instead of being listed as "Not set". */
  optional?: boolean
  /** Only shown, because the app cannot set it correctly. */
  readOnly?: boolean
  /** Hidden unless another setting has one of these values, because it does nothing then. */
  onlyWith?: { name: string; values: readonly string[] }
}

export interface GroupDefinition {
  title?: string
  /** What the user should know about these settings. */
  note?: string
  /** Settings of this app itself. They are hidden when they are missing and cannot be added. */
  isOwn?: boolean
  settings: SettingDefinition[]
}

export interface PanelDefinition {
  title: string
  groups: GroupDefinition[]
}

export interface PanelRow extends SettingDefinition {
  setting?: Setting
}

export interface Panel {
  title: string
  groups: { title?: string; note?: string; rows: PanelRow[] }[]
}

const SIGNED: Range = { min: -100, max: 100 }
const PERCENT: Range = { min: 0, max: 100 }
const DOUBLE: Range = { min: 0, max: 200, start: 100 }
const HALF: Range = { ...PERCENT, start: 50 }
const QUARTER: Range = { ...PERCENT, start: 25 }
const DEGREES: Range = { min: 0, max: 360 }
const ON_OFF = { '0': 'Off', '1': 'On' }
const TRAILS = { name: GLOW.style, values: TRAIL_STYLES }

const COLORS = ['Red', 'Orange', 'Yellow', 'Green', 'Aqua', 'Blue', 'Purple', 'Magenta']

function slider(name: string, label: string, range: Range): SettingDefinition {
  return { name, label, range }
}

function optional(name: string, label: string, range?: Range): SettingDefinition {
  return { name, label, range, optional: true }
}

function colorMixerGroup(title: string): GroupDefinition {
  return {
    title,
    settings: COLORS.map((color) => slider(`${title}Adjustment${color}`, color, SIGNED))
  }
}

/**
 * The settings that change the picture. `lookOf` in `src/shared/color/look.ts` reads them. All
 * others are marked, so that nobody wonders why the picture stays the same.
 */
export const PREVIEWED: ReadonlySet<string> = new Set([
  'WhiteBalance',
  'Temperature',
  'Tint',
  'Exposure2012',
  'Contrast2012',
  'Highlights2012',
  'Shadows2012',
  'Whites2012',
  'Blacks2012',
  'Vibrance',
  'Saturation',
  'ToneCurveName2012',
  'ToneCurvePV2012',
  'ToneCurvePV2012Red',
  'ToneCurvePV2012Green',
  'ToneCurvePV2012Blue',
  'ParametricHighlights',
  'ParametricLights',
  'ParametricDarks',
  'ParametricShadows',
  'ParametricShadowSplit',
  'ParametricMidtoneSplit',
  'ParametricHighlightSplit',
  ...Object.values(GLOW)
])

/** These only describe the file. They would not change the picture anywhere. */
const DESCRIPTIONS: ReadonlySet<string> = new Set([
  'ProcessVersion',
  'Version',
  'CompatibleVersion',
  'CameraProfileDigest',
  'HasSettings',
  'AlreadyApplied',
  'RawFileName'
])

/** Whether the picture ignores a setting that Camera Raw would use. */
export const isIgnored = (name: string): boolean => !PREVIEWED.has(name) && !DESCRIPTIONS.has(name)

/** Every known setting and where it is shown. Settings not listed here go to "Other". */
export const PANELS: readonly PanelDefinition[] = [
  {
    title: 'Basic',
    groups: [
      {
        title: 'White Balance',
        settings: [
          { name: 'WhiteBalance', label: 'White Balance' },
          slider('Temperature', 'Temperature', {
            min: 2000,
            max: 50000,
            log: true,
            step: 50,
            start: 5500
          }),
          slider('Tint', 'Tint', { min: -150, max: 150 })
        ]
      },
      {
        title: 'Tone',
        settings: [
          slider('Exposure2012', 'Exposure', { min: -5, max: 5, decimals: 2, step: 0.05 }),
          slider('Contrast2012', 'Contrast', SIGNED),
          slider('Highlights2012', 'Highlights', SIGNED),
          slider('Shadows2012', 'Shadows', SIGNED),
          slider('Whites2012', 'Whites', SIGNED),
          slider('Blacks2012', 'Blacks', SIGNED)
        ]
      },
      {
        title: 'Presence',
        settings: [
          slider('Texture', 'Texture', SIGNED),
          slider('Clarity2012', 'Clarity', SIGNED),
          slider('Dehaze', 'Dehaze', SIGNED),
          slider('Vibrance', 'Vibrance', SIGNED),
          slider('Saturation', 'Saturation', SIGNED)
        ]
      }
    ]
  },
  {
    title: 'HDR',
    groups: [
      {
        settings: [
          { name: 'HDREditMode', label: 'HDR editing', names: ON_OFF, optional: true },
          optional('HDRMaxValue', 'Limit')
        ]
      },
      {
        title: 'Preview for SDR Display',
        settings: [
          optional('SDRBrightness', 'Brightness'),
          optional('SDRContrast', 'Contrast'),
          optional('SDRHighlights', 'Highlights'),
          optional('SDRShadows', 'Shadows'),
          optional('SDRWhites', 'Whites'),
          optional('SDRBlend', 'Blend')
        ]
      }
    ]
  },
  {
    title: 'Tone Curve',
    groups: [
      {
        settings: [
          { name: 'ToneCurveName2012', label: 'Curve' },
          { name: 'ToneCurvePV2012', label: 'Points' },
          optional('ToneCurvePV2012Red', 'Red points'),
          optional('ToneCurvePV2012Green', 'Green points'),
          optional('ToneCurvePV2012Blue', 'Blue points'),
          optional('CurveRefineSaturation', 'Refine saturation'),
          optional('ParametricHighlights', 'Highlights', SIGNED),
          optional('ParametricLights', 'Lights', SIGNED),
          optional('ParametricDarks', 'Darks', SIGNED),
          optional('ParametricShadows', 'Shadows', SIGNED),
          optional('ParametricShadowSplit', 'Shadow split', { min: 10, max: 70, start: 25 }),
          optional('ParametricMidtoneSplit', 'Midtone split', { min: 20, max: 80, start: 50 }),
          optional('ParametricHighlightSplit', 'Highlight split', { min: 30, max: 90, start: 75 })
        ]
      }
    ]
  },
  {
    title: 'Color Mixer',
    groups: [colorMixerGroup('Hue'), colorMixerGroup('Saturation'), colorMixerGroup('Luminance')]
  },
  {
    title: 'Point Color',
    groups: [
      {
        settings: [optional('PointColors', 'Colors'), optional('ColorVariance', 'Variance')]
      }
    ]
  },
  {
    title: 'Color Grading',
    groups: [
      {
        // Camera Raw still stores these under their older Split Toning names.
        title: 'Shadows',
        settings: [
          slider('SplitToningShadowHue', 'Hue', DEGREES),
          slider('SplitToningShadowSaturation', 'Saturation', PERCENT),
          slider('ColorGradeShadowLum', 'Luminance', SIGNED)
        ]
      },
      {
        title: 'Midtones',
        settings: [
          slider('ColorGradeMidtoneHue', 'Hue', DEGREES),
          slider('ColorGradeMidtoneSat', 'Saturation', PERCENT),
          slider('ColorGradeMidtoneLum', 'Luminance', SIGNED)
        ]
      },
      {
        title: 'Highlights',
        settings: [
          slider('SplitToningHighlightHue', 'Hue', DEGREES),
          slider('SplitToningHighlightSaturation', 'Saturation', PERCENT),
          slider('ColorGradeHighlightLum', 'Luminance', SIGNED)
        ]
      },
      {
        title: 'Global',
        settings: [
          slider('ColorGradeGlobalHue', 'Hue', DEGREES),
          slider('ColorGradeGlobalSat', 'Saturation', PERCENT),
          slider('ColorGradeGlobalLum', 'Luminance', SIGNED),
          slider('ColorGradeBlending', 'Blending', HALF),
          slider('SplitToningBalance', 'Balance', SIGNED)
        ]
      }
    ]
  },
  {
    title: 'Detail',
    groups: [
      {
        title: 'Sharpening',
        settings: [
          slider('Sharpness', 'Amount', { min: 0, max: 150 }),
          slider('SharpenRadius', 'Radius', {
            min: 0.5,
            max: 3,
            decimals: 1,
            signed: true,
            start: 1
          }),
          slider('SharpenDetail', 'Detail', QUARTER),
          slider('SharpenEdgeMasking', 'Masking', PERCENT)
        ]
      },
      {
        title: 'Noise Reduction',
        settings: [
          slider('LuminanceSmoothing', 'Luminance', PERCENT),
          slider('LuminanceNoiseReductionDetail', 'Luminance detail', HALF),
          slider('LuminanceNoiseReductionContrast', 'Luminance contrast', PERCENT),
          slider('ColorNoiseReduction', 'Color', PERCENT),
          slider('ColorNoiseReductionDetail', 'Color detail', HALF),
          slider('ColorNoiseReductionSmoothness', 'Color smoothness', HALF)
        ]
      }
    ]
  },
  {
    title: 'Optics',
    groups: [
      {
        title: 'Profile',
        settings: [
          { name: 'LensProfileEnable', label: 'Profile corrections', names: ON_OFF },
          { name: 'LensProfileSetup', label: 'Setup' },
          optional('LensProfileName', 'Profile'),
          optional('LensProfileFilename', 'Profile file'),
          slider('LensProfileDistortionScale', 'Distortion', DOUBLE),
          slider('LensProfileVignettingScale', 'Vignetting', DOUBLE),
          { name: 'AutoLateralCA', label: 'Remove chromatic aberration', names: ON_OFF }
        ]
      },
      {
        title: 'Manual',
        settings: [
          slider('LensManualDistortionAmount', 'Distortion', SIGNED),
          slider('VignetteAmount', 'Vignetting', SIGNED),
          optional('VignetteMidpoint', 'Vignetting midpoint', HALF),
          slider('DefringePurpleAmount', 'Defringe purple', { min: 0, max: 20 }),
          optional('DefringePurpleHueLo', 'Purple hue from'),
          optional('DefringePurpleHueHi', 'Purple hue to'),
          slider('DefringeGreenAmount', 'Defringe green', { min: 0, max: 20 }),
          optional('DefringeGreenHueLo', 'Green hue from'),
          optional('DefringeGreenHueHi', 'Green hue to')
        ]
      }
    ]
  },
  {
    title: 'Transform',
    groups: [
      {
        settings: [
          {
            name: 'PerspectiveUpright',
            label: 'Upright',
            names: {
              '0': 'Off',
              '1': 'Auto',
              '2': 'Full',
              '3': 'Level',
              '4': 'Vertical',
              '5': 'Guided'
            },
            optional: true,
            // Camera Raw also stores what it found in the photo.
            readOnly: true
          },
          optional('PerspectiveVertical', 'Vertical'),
          optional('PerspectiveHorizontal', 'Horizontal'),
          optional('PerspectiveRotate', 'Rotate'),
          optional('PerspectiveAspect', 'Aspect'),
          optional('PerspectiveScale', 'Scale'),
          optional('PerspectiveX', 'X offset'),
          optional('PerspectiveY', 'Y offset')
        ]
      }
    ]
  },
  {
    title: 'Lens Blur',
    groups: [{ settings: [optional('LensBlur', 'Lens Blur')] }]
  },
  {
    title: 'Effects',
    groups: [
      {
        title: 'Grain',
        settings: [
          slider('GrainAmount', 'Amount', PERCENT),
          optional('GrainSize', 'Size', QUARTER),
          optional('GrainFrequency', 'Roughness', HALF)
        ]
      },
      {
        title: 'Vignette',
        settings: [
          slider('PostCropVignetteAmount', 'Amount', SIGNED),
          slider('PostCropVignetteMidpoint', 'Midpoint', HALF),
          slider('PostCropVignetteRoundness', 'Roundness', SIGNED),
          slider('PostCropVignetteFeather', 'Feather', HALF),
          slider('PostCropVignetteHighlightContrast', 'Highlights', PERCENT),
          {
            name: 'PostCropVignetteStyle',
            label: 'Style',
            names: { '1': 'Highlight Priority', '2': 'Color Priority', '3': 'Paint Overlay' }
          }
        ]
      },
      {
        // The names and styles are those that Camera Raw 18.6 writes. See `docs/decisions/glow.md`.
        title: 'Glow in Camera Raw',
        settings: [
          {
            name: 'GlowStyle',
            label: 'Style',
            names: { '0': 'Diffusion', '1': 'Bloom', '2': 'Halation' },
            optional: true,
            readOnly: true
          },
          optional('Glow', 'Amount'),
          optional('GlowRange', 'Range'),
          optional('GlowSpread', 'Spread'),
          optional('GlowWarmth', 'Warmth')
        ]
      },
      {
        title: 'Glow',
        note: 'Only this app knows these settings. Camera Raw and Lightroom ignore them.',
        isOwn: true,
        settings: [
          {
            name: GLOW.style,
            label: 'Style',
            names: Object.fromEntries(GLOW_STYLES.map((style) => [style, style]))
          },
          slider(GLOW.amount, 'Amount', PERCENT),
          slider(GLOW.range, 'Range', HALF),
          slider(GLOW.spread, 'Spread', HALF),
          slider(GLOW.warmth, 'Warmth', SIGNED),
          { ...slider(GLOW.direction, 'Direction', { min: -180, max: 180 }), onlyWith: TRAILS },
          { ...slider(GLOW.softness, 'Softness', HALF), onlyWith: TRAILS }
        ]
      }
    ]
  },
  {
    title: 'Masks and Retouching',
    groups: [
      {
        settings: [
          optional('MaskGroupBasedCorrections', 'Masks'),
          // Older versions stored each kind of mask separately.
          optional('GradientBasedCorrections', 'Linear gradients'),
          optional('CircularGradientBasedCorrections', 'Radial gradients'),
          optional('PaintBasedCorrections', 'Brushes'),
          optional('RetouchAreas', 'Spots')
        ]
      }
    ]
  },
  {
    title: 'Profile and Calibration',
    groups: [
      {
        title: 'Profile',
        settings: [
          { name: 'CameraProfile', label: 'Profile' },
          optional('Look', 'Look'),
          optional('ConvertToGrayscale', 'Black and white'),
          { name: 'ProcessVersion', label: 'Process version' },
          { name: 'Version', label: 'Camera Raw version' }
        ]
      },
      {
        title: 'Calibration',
        settings: [
          slider('ShadowTint', 'Shadows tint', SIGNED),
          slider('RedHue', 'Red hue', SIGNED),
          slider('RedSaturation', 'Red saturation', SIGNED),
          slider('GreenHue', 'Green hue', SIGNED),
          slider('GreenSaturation', 'Green saturation', SIGNED),
          slider('BlueHue', 'Blue hue', SIGNED),
          slider('BlueSaturation', 'Blue saturation', SIGNED)
        ]
      }
    ]
  }
]

/**
 * How to name a setting outside of its panel. Labels that exist several times, such as "Amount",
 * get the name of their group.
 */
export function fullLabel(name: string): string {
  return FULL_LABELS.get(name) ?? name
}

const ALL_LABELS = PANELS.flatMap((panel) =>
  panel.groups.flatMap((group) =>
    group.settings.map(({ name, label }) => ({ name, label, group: group.title ?? panel.title }))
  )
)

const FULL_LABELS: ReadonlyMap<string, string> = new Map(
  ALL_LABELS.map(({ name, label, group }) => {
    const isUnique = ALL_LABELS.filter((other) => other.label === label).length === 1
    return [name, isUnique ? label : `${group}: ${label}`]
  })
)

/**
 * Arranges settings into panels. Every setting appears exactly once, except for those that do
 * nothing because of another one. Empty panels are left out.
 * If the settings can be edited, optional ones with a range are listed too, so they can be added.
 */
export function buildPanels(
  settings: readonly Setting[],
  canEdit = false,
  /** Where sliders start for this photo, by name. */
  starts: Readonly<Record<string, number>> = {}
): Panel[] {
  const all = new Map(settings.map((setting) => [setting.name, setting]))
  const remaining = new Map(all)

  const panels: Panel[] = PANELS.map((panel) => ({
    title: panel.title,
    groups: panel.groups
      .filter(
        ({ isOwn, settings }) =>
          !isOwn || canEdit || settings.some(({ name }) => remaining.has(name))
      )
      .map((group) => ({
        title: group.title,
        note: group.note,
        rows: group.settings.flatMap((definition): PanelRow[] => {
          const setting = remaining.get(definition.name)
          remaining.delete(definition.name)
          const { onlyWith } = definition
          if (onlyWith && !onlyWith.values.includes(all.get(onlyWith.name)?.raw ?? '')) return []
          return setting || !definition.optional || (canEdit && definition.range)
            ? [{ ...definition, range: rangeOf(definition, starts), setting }]
            : []
        })
      }))
      .filter((group) => group.rows.length > 0)
  }))

  if (remaining.size > 0) {
    const rows = [...remaining.values()].map((setting) => ({
      name: setting.name,
      label: setting.name,
      setting
    }))
    panels.push({ title: 'Other', groups: [{ rows }] })
  }
  return panels.filter((panel) => panel.groups.length > 0)
}

function rangeOf(
  { name, range }: SettingDefinition,
  starts: Readonly<Record<string, number>>
): Range | undefined {
  const start = starts[name]
  return range && start !== undefined ? { ...range, start } : range
}
