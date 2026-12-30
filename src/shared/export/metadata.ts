import { InvalidPhotoError, sourceFromBytes, type ByteSource } from '../photo/source'
import { Tiff, type Directory } from '../photo/tiff'
import { ascii, bytes, longs, shorts, TYPE, type Directories, type RawTag } from './directory'
import type { ExportOptions } from './options'

const TAG = {
  description: 0x10e,
  orientation: 0x112,
  software: 0x131,
  artist: 0x13b,
  copyright: 0x8298,
  exif: 0x8769,
  gps: 0x8825,
  colorPosition: 0x213,
  exifVersion: 0x9000,
  components: 0x9101,
  flashpixVersion: 0xa000,
  colorSpace: 0xa001,
  width: 0xa002,
  height: 0xa003
} as const

const OWNER_TAGS = [TAG.artist, TAG.copyright]

/** Caption, camera and time. */
const MAIN_TAGS = [TAG.description, 0x10f, 0x110, 0x132, ...OWNER_TAGS]

/**
 * Exposure, time and lens. Only these tags are copied, so nothing private is included by accident.
 * Left out on purpose are serial numbers, the owner's name and the notes of the camera maker,
 * which can contain almost anything.
 */
const EXIF_TAGS = [
  0x829a, 0x829d, 0x8822, 0x8827, 0x8830, 0x8831, 0x8832, 0x9003, 0x9004, 0x9010, 0x9011, 0x9012,
  0x9201, 0x9202, 0x9203, 0x9204, 0x9205, 0x9206, 0x9207, 0x9208, 0x9209, 0x920a, 0xa402, 0xa403,
  0xa404, 0xa405, 0xa406, 0xa407, 0xa408, 0xa409, 0xa40a, 0xa40c, 0xa432, 0xa433, 0xa434
]

const GPS_TAGS = Array.from({ length: 0x20 }, (_, tag) => tag)

/** A single value this large is not one of those above. */
const MAX_VALUE_BYTES = 8 * 1024

export interface ExportInfo {
  /** The caption in the settings file, which is newer than the one in the photo. */
  caption?: string
  size: { width: number; height: number }
}

/** A TIFF file with one directory, which is empty. */
const NOTHING = new Uint8Array([0x49, 0x49, 42, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0])

/**
 * Collects the metadata for an exported file from the EXIF data of a JPEG photo. It can be missing
 * or damaged, which does not stop the app from showing the photo either.
 */
export async function readExportMetadataOfJpeg(
  exif: ByteSource | undefined,
  options: ExportOptions,
  info: ExportInfo
): Promise<Directories> {
  const empty = sourceFromBytes(NOTHING)
  try {
    return await readExportMetadata(exif ?? empty, options, info)
  } catch (error) {
    if (!(error instanceof InvalidPhotoError)) throw error
    return readExportMetadata(empty, options, info)
  }
}

/** Collects the metadata for an exported file from a RAW photo. */
export async function readExportMetadata(
  source: ByteSource,
  { format, metadata, includeLocation, colorSpace }: ExportOptions,
  { caption, size }: ExportInfo
): Promise<Directories> {
  if (metadata === 'none') return { main: new Map() }
  const tiff = await Tiff.open(source)
  const [first = new Map() as Directory] = await tiff.directories()
  if (metadata === 'copyright') return { main: await copy(tiff, first, OWNER_TAGS) }

  const main = await copy(tiff, first, MAIN_TAGS)
  if (caption) main.set(TAG.description, ascii(caption))
  main.set(TAG.software, ascii('My Camera Raw'))
  // The exported picture is already upright.
  main.set(TAG.orientation, shorts(1))

  const [photoExif = new Map() as Directory] = await tiff.subdirectories(first, TAG.exif)
  const exif = await copy(tiff, photoExif, EXIF_TAGS)
  exif.set(TAG.exifVersion, bytes(new TextEncoder().encode('0232')))
  // There is no number for Display P3, so this says to look at the profile.
  exif.set(TAG.colorSpace, shorts(colorSpace === 'srgb' ? 1 : 0xffff))
  exif.set(TAG.flashpixVersion, bytes(new TextEncoder().encode('0100')))
  if (format === 'jpeg') {
    // The standard asks for these. A TIFF file has the size elsewhere.
    main.set(TAG.colorPosition, shorts(1))
    exif.set(TAG.components, bytes(new Uint8Array([1, 2, 3, 0])))
    exif.set(TAG.width, longs(size.width))
    exif.set(TAG.height, longs(size.height))
  }

  const [photoGps] = includeLocation ? await tiff.subdirectories(first, TAG.gps) : []
  return { main, exif, gps: photoGps && (await copy(tiff, photoGps, GPS_TAGS)) }
}

const isBlankText = ({ type, data }: RawTag): boolean =>
  type === TYPE.ascii && data.every((letter) => letter === 0 || letter === 0x20)

async function copy(
  tiff: Tiff,
  directory: Directory,
  tags: readonly number[]
): Promise<Map<number, RawTag>> {
  const result = new Map<number, RawTag>()
  for (const tag of tags) {
    const value = await tiff.raw(directory, tag, MAX_VALUE_BYTES)
    // Many cameras fill texts that nobody entered with spaces.
    if (value && !isBlankText(value)) result.set(tag, value)
  }
  return result
}
