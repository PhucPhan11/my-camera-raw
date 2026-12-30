import type { PixelSize } from './read'
import type { Directory, Tiff } from './tiff'

const TAG = {
  description: 0x10e,
  make: 0x10f,
  model: 0x110,
  copyright: 0x8298,
  exposureTime: 0x829a,
  aperture: 0x829d,
  exif: 0x8769,
  iso: 0x8827,
  gps: 0x8825,
  recommendedIso: 0x8832,
  capturedAt: 0x9003,
  focalLength: 0x920a,
  width: 0xa002,
  height: 0xa003,
  lens: 0xa434
} as const

/** The largest value that the ISO tag can hold. Higher ones are stored in another tag. */
const ISO_OVERFLOW = 65535

/** What a photo says about itself. Values that the file does not have are missing here. */
export interface PhotoInfo {
  camera?: string
  lens?: string
  /** In millimeters. */
  focalLength?: number
  /** The f-number. */
  aperture?: number
  /** In seconds. */
  exposureTime?: number
  iso?: number
  /** Local time where the photo was taken: `2026-12-27 14:23:17`. */
  capturedAt?: string
  /** Size of the full photo, as stored. The preview can be smaller. */
  size?: PixelSize
  copyright?: string
  caption?: string
  /** Whether the photo contains the place where it was taken. The place itself is not read. */
  hasLocation: boolean
}

/** Reads the info from EXIF data. `main` is the main directory of `tiff`. */
export async function readInfo(tiff: Tiff, main: Directory): Promise<PhotoInfo> {
  const [exif = new Map()] = await tiff.subdirectories(main, TAG.exif)
  const [gps] = await tiff.subdirectories(main, TAG.gps)
  const positive = async (tag: number) => {
    const value = await tiff.number(exif, tag)
    return value !== undefined && value > 0 ? value : undefined
  }

  const iso = await positive(TAG.iso)
  const width = await positive(TAG.width)
  const height = await positive(TAG.height)
  return {
    camera: cameraName(await tiff.text(main, TAG.make), await tiff.text(main, TAG.model)),
    lens: await tiff.text(exif, TAG.lens),
    focalLength: await positive(TAG.focalLength),
    aperture: await positive(TAG.aperture),
    exposureTime: await positive(TAG.exposureTime),
    iso: iso === ISO_OVERFLOW ? ((await positive(TAG.recommendedIso)) ?? iso) : iso,
    capturedAt: toDate(await tiff.text(exif, TAG.capturedAt)),
    size: width && height ? { width, height } : undefined,
    copyright: await tiff.text(main, TAG.copyright),
    caption: await tiff.text(main, TAG.description),
    hasLocation: gps !== undefined && hasCoordinates(gps)
  }
}

/** Some cameras write an empty GPS directory, or one with only a version. */
function hasCoordinates(gps: Directory): boolean {
  const latitude = 2
  const longitude = 4
  return gps.has(latitude) || gps.has(longitude)
}

/** Many models already start with the maker's name, for example "Canon EOS R6". */
function cameraName(make: string | undefined, model: string | undefined): string | undefined {
  if (!make || !model) return model ?? make
  const brand = make.split(' ')[0] ?? make
  return model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${make} ${model}`
}

function toDate(text: string | undefined): string | undefined {
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d:\d\d)/.exec(text ?? '')
  return match && match[1] !== '0000'
    ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}`
    : undefined
}
