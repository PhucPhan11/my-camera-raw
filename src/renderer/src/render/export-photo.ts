import type { ExportedPicture, RawFile } from '../../../shared/api'
import { cameraProfile } from '../../../shared/color/camera'
import { lumaOf, prepareDevelop } from '../../../shared/color/develop'
import { lookOf } from '../../../shared/color/look'
import { EXPORT_SPACES } from '../../../shared/export/icc'
import { exportSize, type ExportOptions } from '../../../shared/export/options'
import type { Orientation } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'
import type { Setting } from '../../../shared/xmp/values'
import { decodeRaw } from './decode'
import { Renderer, uprightSize } from './renderer'

/** The picture is calculated in parts of this many rows, so that it needs little extra memory. */
const ROWS = 256

/** Exports photos with a renderer of its own, so that the open photo stays as it is. */
export class PhotoExporter {
  private readonly renderer = new Renderer(document.createElement('canvas'))

  async run(
    file: RawFile,
    orientation: Orientation,
    settings: readonly Setting[],
    options: ExportOptions,
    signal: AbortSignal
  ): Promise<ExportedPicture> {
    const sensor = await decodeRaw(file, signal)
    const profile = cameraProfile(sensor.colors)
    if (!profile) throw new Error('The colors of the camera make no sense')
    const { renderer } = this
    renderer.load(sensor, orientation, lumaOf(profile))
    try {
      const photo = uprightSize(sensor.crop, orientation)
      const size = exportSize(photo, options.longSide)
      const develop = prepareDevelop(lookOf(settings, profile.asShot), profile)
      const { space } = EXPORT_SPACES[options.colorSpace]

      /** Calculates all rows and gives them to `onPart`, a few at a time from the top. */
      const forEachPart = async (
        kind: 'bytes' | 'floats',
        onPart: (values: Uint8Array | Float32Array, firstRow: number, rows: number) => void
      ) => {
        for (let row = 0; row < size.height; row += ROWS) {
          signal.throwIfAborted()
          const rows = Math.min(ROWS, size.height - row)
          const scale = photo.height / size.height
          const region = { x: 0, y: row * scale, width: photo.width, height: rows * scale }
          const view = { region, size: { width: size.width, height: rows } }
          const values = renderer.read(view, develop, space, kind)
          renderer.check()
          onPart(values, row, rows)
          // Lets the page react, for example to "Cancel".
          await new Promise((resolve) => setTimeout(resolve))
        }
      }

      const bytes =
        options.format === 'jpeg'
          ? await toJpeg(size, options.quality, (onPart) => forEachPart('bytes', onPart))
          : await toPixels(size, (onPart) => forEachPart('floats', onPart))
      signal.throwIfAborted()
      return { bytes, ...size }
    } finally {
      renderer.unload()
    }
  }

  close(): void {
    this.renderer.close()
  }
}

type Parts = (
  onPart: (values: Uint8Array | Float32Array, firstRow: number, rows: number) => void
) => Promise<void>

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
