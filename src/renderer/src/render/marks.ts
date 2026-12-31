import type { ColorSpaceName } from '../../../shared/export/options'
import {
  letterSize,
  logoSize,
  placeMarks,
  type DrawnMark,
  type MarkOptions,
  type Watermark
} from '../../../shared/export/watermark'
import type { PixelSize } from '../../../shared/photo/read'

/** Arial has the letters of most languages in Europe, and of Vietnamese. */
const FONT = 'Arial, "Liberation Sans", Helvetica, sans-serif'

/** A mark in its final size, before it is known where it goes. */
interface Mark extends PixelSize {
  options: MarkOptions
  draw: (context: OffscreenCanvasRenderingContext2D) => void
}

/** Draws the marks of one watermark. Photos of the same size and colors share them. */
export class Marker {
  private last?: { key: string; marks: DrawnMark[] }

  constructor(
    private readonly watermark: Watermark,
    private readonly logo?: ImageBitmap
  ) {}

  /** The marks for a picture, with colors for its color space. */
  marksFor(picture: PixelSize, colorSpace: ColorSpaceName): DrawnMark[] {
    const key = `${picture.width} ${picture.height} ${colorSpace}`
    if (this.last?.key !== key) this.last = { key, marks: this.draw(picture, colorSpace) }
    return this.last.marks
  }

  private draw(picture: PixelSize, colorSpace: ColorSpaceName): DrawnMark[] {
    const { logo, text } = this.watermark
    const marks: Mark[] = []
    // The logo is first, so it is above the text if both have the same place.
    if (logo.isOn && this.logo) marks.push(markOfLogo(picture, this.logo, logo))
    if (text.isOn && text.value.trim() !== '') marks.push(markOfText(picture, text))
    const places = placeMarks(
      picture,
      marks.map(({ width, height, options: { anchor, margin } }) => ({
        width,
        height,
        anchor,
        margin
      }))
    )
    return marks.flatMap((mark, index) => {
      const place = places[index]
      return (place && drawVisible(mark, place, picture, colorSpace)) ?? []
    })
  }
}

function markOfLogo(picture: PixelSize, logo: ImageBitmap, options: MarkOptions): Mark {
  const { width, height } = logoSize(picture, logo, options.size)
  return {
    width,
    height,
    options,
    draw: (context) => {
      context.imageSmoothingQuality = 'high'
      context.drawImage(logo, 0, 0, width, height)
    }
  }
}

function markOfText(picture: PixelSize, options: Watermark['text']): Mark {
  const text = options.value.trim()
  const font = `${letterSize(picture, options.size)}px ${FONT}`
  const context = newContext({ width: 1, height: 1 }, 'srgb')
  context.font = font
  // The box starts and ends at the letters themselves, except for the small space that every letter
  // has after it. dupimg does the same, so its marks and these are in the same place.
  const box = context.measureText(text)
  const left = Math.ceil(box.actualBoundingBoxLeft)
  const top = Math.ceil(box.actualBoundingBoxAscent)
  const right = Math.ceil(Math.max(box.width, box.actualBoundingBoxRight))
  return {
    width: Math.max(1, left + right),
    height: Math.max(1, top + Math.ceil(box.actualBoundingBoxDescent)),
    options,
    draw: (context) => {
      context.font = font
      context.fillStyle = options.color
      context.fillText(text, left, top)
    }
  }
}

/**
 * Draws the part of a mark that is inside the picture. A long text can be wider than any canvas,
 * which would then stay empty without an error.
 */
function drawVisible(
  mark: Mark,
  place: { x: number; y: number },
  picture: PixelSize,
  colorSpace: ColorSpaceName
): DrawnMark | undefined {
  const x = Math.max(0, place.x)
  const y = Math.max(0, place.y)
  const width = Math.min(picture.width, place.x + mark.width) - x
  const height = Math.min(picture.height, place.y + mark.height) - y
  if (width <= 0 || height <= 0) return undefined
  // Numbers of one color space mean other colors in another one, so the canvas has the right one.
  const context = newContext({ width, height }, colorSpace)
  context.translate(place.x - x, place.y - y)
  mark.draw(context)
  const { data } = context.getImageData(0, 0, width, height, { colorSpace })
  return { x, y, width, height, opacity: mark.options.opacity / 100, pixels: data }
}

function newContext(
  { width, height }: PixelSize,
  colorSpace: ColorSpaceName
): OffscreenCanvasRenderingContext2D {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { colorSpace, willReadFrequently: true })
  if (!context) throw new Error('No canvas')
  return context
}
