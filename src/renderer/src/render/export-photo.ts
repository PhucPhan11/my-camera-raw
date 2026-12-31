import type { ExportedPicture, RawFile } from '../../../shared/api'
import { cameraProfile } from '../../../shared/color/camera'
import { lumaOf, prepareDevelop } from '../../../shared/color/develop'
import { lookOf } from '../../../shared/color/look'
import { EXPORT_SPACES } from '../../../shared/export/icc'
import { exportSize, type ExportOptions } from '../../../shared/export/options'
import { blendMarks } from '../../../shared/export/watermark'
import type { Orientation } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'
import type { Setting } from '../../../shared/xmp/values'
import { decodeRaw } from './decode'
import type { Marker } from './marks'
import { Renderer, uprightSize } from './renderer'
import { decodeStored, drawUpright } from './upright'

/** The picture is calculated in parts of this many rows, so that it needs little extra memory. */
const ROWS = 256

/** How to export a photo. */
export interface ExportJob {
  options: ExportOptions
  /** Missing if there is no watermark. */
  marker?: Marker
  signal: AbortSignal
}

/** Red, green, blue and alpha of some rows, as bytes or as numbers from 0 to 1. */
type Values = Uint8Array | Float32Array

/** Exports RAW photos with a renderer of its own, so that the open photo stays as it is. */
export class PhotoExporter {
  private readonly renderer = new Renderer(document.createElement('canvas'))

  async run(
    file: RawFile,
    orientation: Orientation,
    settings: readonly Setting[],
    job: ExportJob
  ): Promise<ExportedPicture> {
    const sensor = await decodeRaw(file, job.signal)
    const profile = cameraProfile(sensor.colors)
    if (!profile) throw new Error('The colors of the camera make no sense')
    const { renderer } = this
    renderer.load(sensor, orientation, lumaOf(profile))
    try {
      const photo = uprightSize(sensor.crop, orientation)
      const size = exportSize(photo, job.options.longSide)
      const develop = prepareDevelop(lookOf(settings, profile.asShot), profile)
      const { space } = EXPORT_SPACES[job.options.colorSpace]
      return await encode(size, job, (kind, row, rows) => {
        const scale = photo.height / size.height
        const region = { x: 0, y: row * scale, width: photo.width, height: rows * scale }
        const view = { region, size: { width: size.width, height: rows } }
        const values = renderer.read(view, develop, space, kind)
        renderer.check()
        return values
      })
    } finally {
      renderer.unload()
    }
  }

  close(): void {
    this.renderer.close()
  }
}

/** Exports a JPEG photo without its Camera Raw settings, which only work for RAW photos here. */
export async function exportJpeg(
  jpeg: Uint8Array,
  orientation: Orientation,
  job: ExportJob
): Promise<ExportedPicture> {
  const image = await decodeStored(jpeg)
  const { colorSpace, longSide } = job.options
  const stored = exportSize(image, longSide)
  let drawn
  try {
    // The browser converts the colors from the profile of the photo.
    drawn = drawUpright(image, orientation, stored, colorSpace)
  } finally {
    image.close()
  }
  const { width, height } = drawn.canvas
  const { context } = drawn
  // A canvas that is too large stays empty without an error.
  if (context.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) {
    throw new Error('The photo is too large')
  }
  return encode({ width, height }, job, (kind, firstRow, rows) => {
    const { data } = context.getImageData(0, firstRow, width, rows, { colorSpace })
    if (kind === 'bytes') return new Uint8Array(data.buffer)
    const floats = new Float32Array(data.length)
    // `Float32Array.from` with a function took 30 seconds for a photo with 24 megapixels.
    for (let at = 0; at < data.length; at++) floats[at] = (data[at] ?? 0) / 255
    return floats
  })
}

/** Reads all rows of a picture, a few at a time from the top, and adds the watermark. */
async function encode(
  size: PixelSize,
  { options, marker, signal }: ExportJob,
  read: (kind: 'bytes' | 'floats', firstRow: number, rows: number) => Values
): Promise<ExportedPicture> {
  const marks = marker?.marksFor(size, options.colorSpace) ?? []
  const parts =
    (kind: 'bytes' | 'floats'): Parts =>
    async (onPart) => {
      for (let firstRow = 0; firstRow < size.height; firstRow += ROWS) {
        signal.throwIfAborted()
        const rows = Math.min(ROWS, size.height - firstRow)
        const values = read(kind, firstRow, rows)
        blendMarks(values, { width: size.width, firstRow, rows }, marks)
        onPart(values, firstRow, rows)
        // Lets the page react, for example to "Cancel".
        await new Promise((resolve) => setTimeout(resolve))
      }
    }
  const bytes =
    options.format === 'jpeg'
      ? await toJpeg(size, options.quality, parts('bytes'))
      : await toPixels(size, parts('floats'))
  signal.throwIfAborted()
  return { bytes, ...size }
}

type Parts = (onPart: (values: Values, firstRow: number, rows: number) => void) => Promise<void>

/** The browser compresses it. The numbers go in unchanged, and the profile is added later. */
async function toJpeg(size: PixelSize, quality: number, parts: Parts): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size.width, size.height)
  const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true })
  if (!context) throw new Error('No canvas')
  await parts((values, firstRow, rows) => {
    const image = new ImageData(new Uint8ClampedArray(values), size.width, rows)
    context.putImageData(image, 0, firstRow)
  })
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: quality / 100 })
  // The browser gives a PNG if it cannot make a JPEG of this size.
  if (blob.type !== 'image/jpeg') throw new Error('The JPEG could not be made')
  return new Uint8Array(await blob.arrayBuffer())
}

/** Red, green and blue with 16 bits each. All computers that Electron runs on store them as is. */
async function toPixels(size: PixelSize, parts: Parts): Promise<Uint8Array> {
  const pixels = new Uint16Array(size.width * size.height * 3)
  await parts((values, firstRow, rows) => {
    let to = firstRow * size.width * 3
    for (let from = 0; from < size.width * rows * 4; from += 4) {
      for (let color = 0; color < 3; color++) {
        pixels[to++] = Math.round((values[from + color] ?? 0) * 65535)
      }
    }
  })
  return new Uint8Array(pixels.buffer)
}
