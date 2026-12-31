import type { ColorSpaceName } from '../../../shared/export/options'
import {
  hideExif,
  ORIENTATION_TRANSFORMS,
  swapsSides,
  type Orientation
} from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'

/** Decodes a JPEG as it is stored. Only `drawUpright` turns it, so that it is not turned twice. */
export const decodeStored = (jpeg: Uint8Array): Promise<ImageBitmap> =>
  createImageBitmap(new Blob([hideExif(jpeg)], { type: 'image/jpeg' }))

/**
 * Draws a picture upright on a new canvas. `size` is the size to draw it in, as stored: before it
 * is turned. The browser converts the colors to those of the canvas.
 */
export function drawUpright(
  image: ImageBitmap,
  orientation: Orientation,
  { width, height }: PixelSize,
  colorSpace: ColorSpaceName
): { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D } {
  const canvas = swapsSides(orientation)
    ? new OffscreenCanvas(height, width)
    : new OffscreenCanvas(width, height)
  // `willReadFrequently` keeps the canvas out of the graphics memory, which grew to 1 GB without it.
  const context = canvas.getContext('2d', { colorSpace, willReadFrequently: true })
  if (!context) throw new Error('No canvas')
  context.imageSmoothingQuality = 'high'
  context.translate(canvas.width / 2, canvas.height / 2)
  const { a, b, c, d } = new DOMMatrix(ORIENTATION_TRANSFORMS[orientation])
  context.transform(a, b, c, d, 0, 0)
  context.drawImage(image, -width / 2, -height / 2, width, height)
  return { canvas, context }
}
