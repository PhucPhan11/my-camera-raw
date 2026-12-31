import type { PhotoInfo } from '../photo/info'
import { PANELS, type Range } from '../xmp/panels'
import type { Setting } from '../xmp/values'
import { formatNumber } from './numbers'

export const EXPOSURE = 'Exposure2012'

type Capture = Pick<PhotoInfo, 'exposureTime' | 'aperture' | 'iso'>

const RANGE: Range = PANELS.flatMap(({ groups }) => groups)
  .flatMap(({ settings }) => settings)
  .find(({ name }) => name === EXPOSURE)?.range ?? { min: -5, max: 5, decimals: 2 }

/** Cameras write this if the real value is larger, and it is not stored elsewhere. */
const UNKNOWN_ISO = 65535

/** What a photo does not say, but is needed to compare its light with another one. */
export function missingCapture({ exposureTime, aperture, iso }: Capture): string[] {
  return [
    ...(exposureTime ? [] : ['shutter speed']),
    ...(aperture ? [] : ['aperture']),
    ...(iso && iso !== UNKNOWN_ISO ? [] : ['ISO'])
  ]
}

/** How bright the camera made the photo. Only the ratio between two photos means something. */
function brightnessOf(capture: Capture): number | undefined {
  const { exposureTime, aperture, iso } = capture
  if (!exposureTime || !aperture || !iso || missingCapture(capture).length > 0) return undefined
  return (exposureTime * iso) / aperture ** 2
}

export interface MatchedExposure {
  /** As text for the file. */
  value: string
  /** Whether the photo would need more than the slider can do. */
  isLimited: boolean
}

/**
 * The Exposure that makes a photo as bright as the reference, if both show the same light. It
 * cannot know about a flash, or light that changed. `undefined` if a photo does not say enough.
 */
export function matchExposure(
  reference: Capture & { settings: readonly Setting[] },
  photo: Capture
): MatchedExposure | undefined {
  const [wanted, actual] = [brightnessOf(reference), brightnessOf(photo)]
  if (wanted === undefined || actual === undefined) return undefined
  const setting = reference.settings.find(({ name }) => name === EXPOSURE)
  const start = setting?.value.kind === 'number' ? setting.value.number : 0
  const exposure = start + Math.log2(wanted / actual)
  // Rounded first, so that 5.001 does not count as limited.
  const rounded = Number(exposure.toFixed(RANGE.decimals ?? 0))
  return {
    value: formatNumber(exposure, RANGE),
    isLimited: rounded > RANGE.max || rounded < RANGE.min
  }
}
