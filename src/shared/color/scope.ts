/** Charts that show the colors of a picture. They get pixels as red, green, blue and alpha bytes. */

export interface Histogram {
  /** How many pixels have each value from 0 to 255. */
  red: Uint32Array
  green: Uint32Array
  blue: Uint32Array
  pixels: number
}

export const CHANNELS = ['red', 'green', 'blue'] as const
export type Channel = (typeof CHANNELS)[number]

export function countColors(pixels: Uint8Array): Histogram {
  const [red, green, blue] = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)]
  const count = (counts: Uint32Array, value = 0) => {
    counts[value] = (counts[value] ?? 0) + 1
  }
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    count(red, pixels[at])
    count(green, pixels[at + 1])
    count(blue, pixels[at + 2])
  }
  return { red, green, blue, pixels: Math.floor(pixels.length / 4) }
}

/** Fewer clipped pixels than this are not worth a warning. */
const CLIPPED_PART = 0.0005

/** The colors that reach the end of the scale, where details are lost. */
export function clippedChannels(histogram: Histogram, end: 'dark' | 'bright'): Channel[] {
  const value = end === 'dark' ? 0 : 255
  return CHANNELS.filter(
    (channel) => (histogram[channel][value] ?? 0) > histogram.pixels * CLIPPED_PART
  )
}

/**
 * The height that fills the chart. The ends are left out, because a black or white background
 * would make everything else flat.
 */
export function histogramTop({ red, green, blue }: Histogram): number {
  let top = 1
  for (let value = 2; value < 254; value++) {
    top = Math.max(top, red[value] ?? 0, green[value] ?? 0, blue[value] ?? 0)
  }
  return top
}

/** An SVG path of 256 by 100 units. */
export function histogramPath(counts: Uint32Array, top: number): string {
  const line = Array.from(counts, (count, value) => {
    const y = 100 - Math.min(100, (count / top) * 100)
    return `L${value} ${y.toFixed(1)}`
  })
  return `M0 100${line.join('')}L255 100Z`
}

/** The parts of the histogram that can be dragged. Each one ends at `to`, from 0 to 1. */
export const REGIONS = [
  { name: 'Blacks2012', label: 'Blacks', to: 0.1 },
  { name: 'Shadows2012', label: 'Shadows', to: 0.3 },
  { name: 'Contrast2012', label: 'Contrast', to: 0.45 },
  { name: 'Exposure2012', label: 'Exposure', to: 0.7 },
  { name: 'Highlights2012', label: 'Highlights', to: 0.9 },
  { name: 'Whites2012', label: 'Whites', to: 1 }
] as const

export type Region = (typeof REGIONS)[number]

export const regionAt = (place: number): Region =>
  REGIONS.find(({ to }) => place < to) ?? REGIONS[REGIONS.length - 1] ?? REGIONS[0]

/** Where a region starts, from 0 to 1. */
export const regionStart = (region: Region): number => REGIONS[REGIONS.indexOf(region) - 1]?.to ?? 0

/** How far red is turned from 3 o'clock on a usual vectorscope. */
const RED_ANGLE = Math.atan2(0.5, -0.114572)

/**
 * The place of a color on a vectorscope, from -1 to 1 with y pointing up. Gray is in the middle,
 * and strong colors are far away from it. The strongest possible ones are at a distance of 1.
 */
export function scopePlace(
  [r, g, b]: readonly [number, number, number],
  isRedRight: boolean
): [x: number, y: number] {
  // The color differences of video (BT.709), as on the devices this chart comes from.
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
  const x = ((b - luma) / 1.8556 / 255) * SCOPE_SCALE
  const y = ((r - luma) / 1.5748 / 255) * SCOPE_SCALE
  if (!isRedRight) return [x, y]
  const [cos, sin] = [Math.cos(RED_ANGLE), Math.sin(RED_ANGLE)]
  return [x * cos + y * sin, y * cos - x * sin]
}

/** The farthest colors, red and cyan, are then just at the edge. */
const SCOPE_SCALE = 1 / Math.hypot(0.5, 0.114572)

/** Counts how many pixels are at each place of a square chart, row by row from the top. */
export function countPlaces(pixels: Uint8Array, size: number, isRedRight: boolean): Uint32Array {
  const counts = new Uint32Array(size * size)
  // The place is a sum of one part for each color, so the parts are only calculated once.
  const parts = [0, 1, 2].map((channel) => {
    const table = new Float32Array(512)
    for (let value = 0; value < 256; value++) {
      const color: [number, number, number] = [0, 0, 0]
      color[channel] = value
      table.set(scopePlace(color, isRedRight), value * 2)
    }
    return table
  })
  const [red, green, blue] = parts as [Float32Array, Float32Array, Float32Array]
  const half = (size - 1) / 2
  for (let at = 0; at + 3 < pixels.length; at += 4) {
    const [r, g, b] = [(pixels[at] ?? 0) * 2, (pixels[at + 1] ?? 0) * 2, (pixels[at + 2] ?? 0) * 2]
    const x = (red[r] ?? 0) + (green[g] ?? 0) + (blue[b] ?? 0)
    const y = (red[r + 1] ?? 0) + (green[g + 1] ?? 0) + (blue[b + 1] ?? 0)
    const index = Math.round(half - y * half) * size + Math.round(half + x * half)
    counts[index] = (counts[index] ?? 0) + 1
  }
  return counts
}

/**
 * Turns the counts into a picture with transparent places. Each place has the color it stands for,
 * and a few pixels are already visible.
 */
export function paintPlaces(
  counts: Uint32Array,
  size: number,
  isRedRight: boolean
): Uint8ClampedArray<ArrayBuffer> {
  const image = new Uint8ClampedArray(size * size * 4)
  const top = Math.log1p(counts.reduce((most, count) => Math.max(most, count), 1))
  const half = (size - 1) / 2
  const angle = isRedRight ? RED_ANGLE : 0
  counts.forEach((count, index) => {
    if (count === 0) return
    const x = (index % size) - half
    const y = half - Math.floor(index / size)
    // Back to the color differences, and to a color of medium brightness.
    const strength = 200 / half
    const cb = (x * Math.cos(angle) - y * Math.sin(angle)) * strength
    const cr = (x * Math.sin(angle) + y * Math.cos(angle)) * strength
    const color = [150 + 1.5748 * cr, 150 - 0.1873 * cb - 0.4681 * cr, 150 + 1.8556 * cb]
    image.set([...color, 60 + (195 * Math.log1p(count)) / top], index * 4)
  })
  return image
}
