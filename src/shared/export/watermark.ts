import type { PixelSize } from '../photo/read'

export const ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-center',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
] as const

export type Anchor = (typeof ANCHORS)[number]

/** How a logo or a text is drawn. Sizes are in percent of the shorter side of the picture. */
export interface MarkOptions {
  isOn: boolean
  /** The longer side of the logo, or the size of the letters. */
  size: number
  /** From the edge of the picture. */
  margin: number
  /** In percent. */
  opacity: number
  anchor: Anchor
}

/** What is drawn on exported pictures. A setting of this app, which is never written to a photo. */
export interface Watermark {
  /** `id` is missing if no logo was chosen yet. */
  logo: MarkOptions & { id?: string }
  text: MarkOptions & { value: string; color: string }
}

export const DEFAULT_WATERMARK: Watermark = {
  logo: { isOn: false, size: 15, margin: 2, opacity: 80, anchor: 'bottom-right' },
  text: {
    isOn: false,
    size: 3.5,
    margin: 2,
    opacity: 80,
    anchor: 'bottom-right',
    value: '',
    color: '#ffffff'
  }
}

export const LOGO_SIZE = { min: 2, max: 60 }
export const TEXT_SIZE = { min: 0.5, max: 15 }
export const MARGIN = { min: 0, max: 20 }
export const OPACITY = { min: 5, max: 100 }
export const MAX_TEXT_LENGTH = 200

/** Smaller letters cannot be read, and look like dirt. */
const MIN_LETTER_PIXELS = 6

export const hasMarks = ({ logo, text }: Watermark): boolean => logo.isOn || text.isOn

/** Why the watermark cannot be drawn as asked, or `undefined` if it can. */
export function findWatermarkProblem({ logo, text }: Watermark): string | undefined {
  if (logo.isOn && logo.id === undefined) return 'Choose a logo, or turn it off.'
  if (text.isOn && text.value.trim() === '')
    return 'Type the text of the watermark, or turn it off.'
  return undefined
}

/** Reads data from a file or from the page. What is missing or wrong gets its default. */
export function toWatermark(data: unknown): Watermark {
  const { logo, text } = DEFAULT_WATERMARK
  const root = toRecord(data)
  const [savedLogo, savedText] = [toRecord(root['logo']), toRecord(root['text'])]
  const id = savedLogo['id']
  const { value, color } = savedText
  return {
    logo: {
      ...toMark(savedLogo, logo, LOGO_SIZE),
      ...(typeof id === 'string' && id !== '' && { id })
    },
    text: {
      ...toMark(savedText, text, TEXT_SIZE),
      value: isLine(value) ? value : text.value,
      color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : text.color
    }
  }
}

type Limits = typeof LOGO_SIZE

function toMark(data: Record<string, unknown>, normal: MarkOptions, size: Limits): MarkOptions {
  const number = (name: 'size' | 'margin' | 'opacity', { min, max }: Limits) => {
    const value = data[name]
    return typeof value === 'number' && value >= min && value <= max ? value : normal[name]
  }
  return {
    isOn: typeof data['isOn'] === 'boolean' ? data['isOn'] : normal.isOn,
    size: number('size', size),
    margin: number('margin', MARGIN),
    opacity: number('opacity', OPACITY),
    anchor: ANCHORS.find((anchor) => anchor === data['anchor']) ?? normal.anchor
  }
}

const toRecord = (data: unknown): Record<string, unknown> =>
  typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {}

const isLine = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MAX_TEXT_LENGTH && !/\p{Cc}/u.test(value)

/** The size of a logo on a picture. */
export function logoSize(picture: PixelSize, logo: PixelSize, percent: number): PixelSize {
  const scale = pixelsOf(picture, percent) / Math.max(logo.width, logo.height)
  return {
    width: Math.max(1, Math.round(logo.width * scale)),
    height: Math.max(1, Math.round(logo.height * scale))
  }
}

export const letterSize = (picture: PixelSize, percent: number): number =>
  Math.max(MIN_LETTER_PIXELS, pixelsOf(picture, percent))

const pixelsOf = ({ width, height }: PixelSize, percent: number): number =>
  Math.round((Math.min(width, height) * percent) / 100)

/**
 * Where to draw marks that have their final size, in the same order. Marks with the same anchor
 * are below each other, with the margin of the first one. A place can be outside the picture.
 */
export function placeMarks(
  picture: PixelSize,
  marks: readonly (PixelSize & Pick<MarkOptions, 'anchor' | 'margin'>)[]
): { x: number; y: number }[] {
  const gap = pixelsOf(picture, 1)
  return marks.map((mark, index) => {
    const isInGroup = ({ anchor }: { anchor: Anchor }) => anchor === mark.anchor
    const group = marks.filter(isInGroup)
    const above = marks.slice(0, index).filter(isInGroup)
    const height = (part: typeof group) => part.reduce((sum, { height }) => sum + height + gap, 0)
    const block = {
      width: Math.max(...group.map(({ width }) => width)),
      height: height(group) - gap
    }
    const margin = pixelsOf(picture, group[0]?.margin ?? 0)
    const [vertical, horizontal] = mark.anchor.split('-')
    return {
      x:
        place(horizontal, picture.width, block.width, margin) +
        place(horizontal, block.width, mark.width, 0),
      y: place(vertical, picture.height, block.height, margin) + height(above)
    }
  })
}

function place(where: string | undefined, space: number, size: number, margin: number): number {
  if (where === 'left' || where === 'top') return margin
  if (where === 'center' || where === 'middle') return Math.floor((space - size) / 2)
  return space - margin - size
}

/** A mark in its final size, in the color space of the picture. It is completely inside of it. */
export interface DrawnMark extends PixelSize {
  x: number
  y: number
  /** From 0 to 1. */
  opacity: number
  /** Red, green, blue and alpha, as bytes. */
  pixels: Uint8Array | Uint8ClampedArray
}

/**
 * Mixes marks into some rows of a picture: red, green, blue and alpha, as bytes or as numbers from
 * 0 to 1. Everything that is not under a mark stays exactly as it is.
 */
export function blendMarks(
  values: Uint8Array | Uint8ClampedArray | Float32Array,
  part: { width: number; firstRow: number; rows: number },
  marks: readonly DrawnMark[]
): void {
  const isBytes = !(values instanceof Float32Array)
  const scale = isBytes ? 1 : 1 / 255
  for (const { x, y, width, height, opacity, pixels } of marks) {
    const lastRow = Math.min(y + height, part.firstRow + part.rows)
    for (let row = Math.max(y, part.firstRow); row < lastRow; row++) {
      let from = (row - y) * width * 4
      let to = ((row - part.firstRow) * part.width + x) * 4
      for (let column = 0; column < width; column++, from += 4, to += 4) {
        const alpha = ((pixels[from + 3] ?? 0) / 255) * opacity
        if (alpha === 0) continue
        for (let color = 0; color < 3; color++) {
          const below = values[to + color] ?? 0
          const mixed = below + ((pixels[from + color] ?? 0) * scale - below) * alpha
          values[to + color] = isBytes ? Math.round(mixed) : mixed
        }
      }
    }
  }
}
