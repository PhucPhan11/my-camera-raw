import { readInfo, type PhotoInfo } from './info'
import { toOrientation, type Orientation } from './orientation'
import { InvalidPhotoError, sourceSlice, type ByteSource } from './source'
import { Tiff, viewOf, type Directory } from './tiff'

const TAG = {
  compression: 0x103,
  orientation: 0x112,
  subdirectories: 0x14a,
  jpegOffset: 0x201,
  jpegLength: 0x202
} as const

const EXIF_HEADER = 'Exif\0\0'
const XMP_HEADER = 'http://ns.adobe.com/xap/1.0/\0'

export interface ByteRange {
  offset: number
  length: number
}

export interface PixelSize {
  width: number
  height: number
}

export interface Photo {
  format: 'raw' | 'jpeg'
  orientation: Orientation
  /** The largest JPEG in the file. For a JPEG photo, this is the whole file. */
  preview: ByteRange
  /** Size of the preview in pixels, as stored: before it is turned upright. */
  previewSize: PixelSize
  /** A small JPEG, if the file has one. */
  thumbnail?: ByteRange
  info: PhotoInfo
  /** XMP stored inside a JPEG. RAW files keep their settings in a sidecar instead. */
  embeddedXmp?: ByteRange
  /** The EXIF data of a JPEG, which has the structure of a TIFF file. A RAW file is one itself. */
  exif?: ByteRange
}

/**
 * Finds the preview images and the orientation of a JPEG or a TIFF-based RAW file.
 *
 * @throws {InvalidPhotoError} if the file is damaged, not supported, or has no preview.
 */
export async function readPhoto(source: ByteSource): Promise<Photo> {
  return (await isJpeg(source, { offset: 0, length: source.size }))
    ? readJpeg(source)
    : readRaw(source)
}

async function readRaw(source: ByteSource): Promise<Photo> {
  const tiff = await Tiff.open(source)
  const main = await tiff.directories()
  const [first] = main
  if (!first) throw new InvalidPhotoError('No image in the file')

  const all: Directory[] = [...main]
  for (const directory of main) {
    all.push(...(await tiff.subdirectories(directory, TAG.subdirectories)))
  }

  const jpegs: ByteRange[] = []
  for (const directory of all) {
    const offset = await tiff.number(directory, TAG.jpegOffset)
    const length = await tiff.number(directory, TAG.jpegLength)
    if (offset && length && (await isJpeg(source, { offset, length }))) {
      jpegs.push({ offset, length })
    }
  }
  jpegs.sort((a, b) => b.length - a.length)
  const preview = jpegs[0]
  if (!preview) throw new InvalidPhotoError('No preview in the file')

  return {
    format: 'raw',
    info: await tolerant(() => readInfo(tiff, first), { hasLocation: false }),
    orientation: toOrientation(await tiff.number(first, TAG.orientation)),
    preview,
    previewSize: await readJpegSize(sourceSlice(source, preview.offset, preview.length)),
    thumbnail: jpegs.length > 1 ? jpegs.at(-1) : undefined
  }
}

async function readJpeg(source: ByteSource): Promise<Photo> {
  const photo: Photo = {
    format: 'jpeg',
    orientation: 1,
    preview: { offset: 0, length: source.size },
    previewSize: await readJpegSize(source),
    info: { hasLocation: false }
  }
  for await (const { marker, offset, length } of jpegSegments(source)) {
    if (marker !== 0xe1) continue
    const start = await source.read(offset, Math.min(length, XMP_HEADER.length))
    const header = String.fromCharCode(...start)
    if (header.startsWith(EXIF_HEADER)) {
      const exif = { offset: offset + EXIF_HEADER.length, length: length - EXIF_HEADER.length }
      Object.assign(photo, { exif }, await readExifOfJpeg(source, exif.offset, exif.length))
    } else if (header === XMP_HEADER) {
      photo.embeddedXmp = {
        offset: offset + XMP_HEADER.length,
        length: length - XMP_HEADER.length
      }
    }
  }
  // The size in the EXIF data can be outdated if another program cropped the photo.
  photo.info.size = photo.previewSize
  return photo
}

/**
 * The size comes from the file and not from the browser, because the browser may report it with
 * the orientation already applied.
 */
export async function readJpegSize(source: ByteSource): Promise<PixelSize> {
  for await (const { marker, offset, length } of jpegSegments(source)) {
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)
    if (!isFrame || length < 5) continue
    const view = viewOf(await source.read(offset, 5))
    const size = { width: view.getUint16(3), height: view.getUint16(1) }
    if (size.width > 0 && size.height > 0) return size
  }
  throw new InvalidPhotoError('The JPEG has no size')
}

async function readExifOfJpeg(
  source: ByteSource,
  start: number,
  length: number
): Promise<Pick<Photo, 'orientation' | 'thumbnail' | 'info'>> {
  const none = { orientation: 1 as const, info: { hasLocation: false } }
  return tolerant(async () => {
    const exif = sourceSlice(source, start, length)
    const tiff = await Tiff.open(exif)
    const [first, second] = await tiff.directories()
    if (!first) return none
    const offset = second && (await tiff.number(second, TAG.jpegOffset))
    const size = second && (await tiff.number(second, TAG.jpegLength))
    const thumbnail = offset && size ? { offset, length: size } : undefined
    return {
      orientation: toOrientation(await tiff.number(first, TAG.orientation)),
      info: await tolerant(() => readInfo(tiff, first), none.info),
      thumbnail:
        thumbnail && (await isJpeg(exif, thumbnail))
          ? { offset: start + thumbnail.offset, length: thumbnail.length }
          : undefined
    }
  }, none)
}

/** Damaged extra data does not stop a photo from being shown. */
async function tolerant<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (error instanceof InvalidPhotoError) return fallback
    throw error
  }
}

/** Lists the segments before the image data. `offset` and `length` cover the content only. */
async function* jpegSegments(
  source: ByteSource
): AsyncGenerator<{ marker: number; offset: number; length: number }> {
  let at = 2
  while (at + 4 <= source.size) {
    const view = viewOf(await source.read(at, 4))
    if (view.getUint8(0) !== 0xff) throw new InvalidPhotoError('Damaged JPEG')
    const marker = view.getUint8(1)
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (marker === 0xda || marker === 0xd9) return
    const length = view.getUint16(2)
    if (length < 2 || at + 2 + length > source.size) throw new InvalidPhotoError('Damaged JPEG')
    yield { marker, offset: at + 4, length: length - 2 }
    at += 2 + length
  }
  throw new InvalidPhotoError('The JPEG has no image data')
}

async function isJpeg(source: ByteSource, { offset, length }: ByteRange): Promise<boolean> {
  if (length < 4 || offset + length > source.size) return false
  const [first, second, third] = await source.read(offset, 3)
  return first === 0xff && second === 0xd8 && third === 0xff
}
