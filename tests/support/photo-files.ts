import type { CameraColors } from '../../src/shared/color/camera'
import type { Vector } from '../../src/shared/color/matrix'
// Builds small photo files for tests, because CI does not download the 25 MB example.

export type TagValue =
  string | { type: 1 | 3 | 4; values: number[] } | { rationals: number[][]; isSigned?: boolean }
export type Tags = Record<number, TagValue>

export const byte = (...values: number[]): TagValue => ({ type: 1, values })
export const short = (...values: number[]): TagValue => ({ type: 3, values })
export const long = (...values: number[]): TagValue => ({ type: 4, values })
export const rational = (...rationals: number[][]): TagValue => ({ rationals })
export const signedRational = (...rationals: number[][]): TagValue => ({
  rationals,
  isSigned: true
})

export interface TiffOptions {
  bigEndian?: boolean
  /** Tags of the main directory. */
  tags?: Tags
  exif?: Tags
  gps?: Tags
  preview?: Uint8Array
  thumbnail?: Uint8Array
  /** Sensor data, with the tags that describe it. */
  sensor?: { tags: Tags; data: Uint8Array }
}

/** Builds TIFF data with the structure of an ARW file: the preview first, then the thumbnail. */
export function buildTiff(options: TiffOptions): Uint8Array {
  const le = !options.bigEndian
  const blocks: { offset: number; bytes: Uint8Array }[] = []
  let end = 8
  const place = (bytes: Uint8Array): number => {
    const offset = end
    blocks.push({ offset, bytes })
    end += bytes.length + (bytes.length % 2)
    return offset
  }

  const directory = (tags: Tags, next: number): number => {
    const entries = Object.entries(tags)
      .map(([tag, value]) => ({ tag: Number(tag), ...encode(value, le) }))
      .sort((a, b) => a.tag - b.tag)
    const table = new Uint8Array(2 + entries.length * 12 + 4)
    const view = new DataView(table.buffer)
    view.setUint16(0, entries.length, le)
    entries.forEach(({ tag, type, count, bytes }, index) => {
      const at = 2 + index * 12
      view.setUint16(at, tag, le)
      view.setUint16(at + 2, type, le)
      view.setUint32(at + 4, count, le)
      if (bytes.length <= 4) table.set(bytes, at + 8)
      else view.setUint32(at + 8, place(bytes), le)
    })
    view.setUint32(table.length - 4, next, le)
    return place(table)
  }

  const jpegTags = (bytes: Uint8Array | undefined): Tags =>
    bytes ? { 0x103: short(6), 0x201: long(place(bytes)), 0x202: long(bytes.length) } : {}

  const second = options.thumbnail ? directory(jpegTags(options.thumbnail), 0) : 0
  const pointers: Tags = {}
  if (options.exif) pointers[0x8769] = long(directory(options.exif, 0))
  if (options.gps) pointers[0x8825] = long(directory(options.gps, 0))
  if (options.sensor) {
    const { tags, data } = options.sensor
    const strip = { 0x111: long(place(data)), 0x117: long(data.length) }
    pointers[0x14a] = long(directory({ ...strip, ...tags }, 0))
  }
  const first = directory({ ...jpegTags(options.preview), ...options.tags, ...pointers }, second)

  const file = new Uint8Array(end)
  const header = new DataView(file.buffer)
  file.set(new TextEncoder().encode(le ? 'II' : 'MM'))
  header.setUint16(2, 42, le)
  header.setUint32(4, first, le)
  for (const { offset, bytes } of blocks) file.set(bytes, offset)
  return file
}

function encode(value: TagValue, le: boolean): { type: number; count: number; bytes: Uint8Array } {
  if (typeof value === 'string') {
    const bytes = new TextEncoder().encode(`${value}\0`)
    return { type: 2, count: bytes.length, bytes }
  }
  if ('rationals' in value) {
    const bytes = new Uint8Array(value.rationals.length * 8)
    const view = new DataView(bytes.buffer)
    value.rationals.flat().forEach((number, index) => {
      if (value.isSigned) view.setInt32(index * 4, number, le)
      else view.setUint32(index * 4, number, le)
    })
    return { type: value.isSigned ? 10 : 5, count: value.rationals.length, bytes }
  }
  const size = { 1: 1, 3: 2, 4: 4 }[value.type]
  const bytes = new Uint8Array(value.values.length * size)
  const view = new DataView(bytes.buffer)
  value.values.forEach((number, index) => {
    if (size === 1) view.setUint8(index, number)
    else if (size === 2) view.setUint16(index * 2, number, le)
    else view.setUint32(index * 4, number, le)
  })
  return { type: value.type, count: value.values.length, bytes }
}

export interface RawOptions extends Pick<TiffOptions, 'preview' | 'tags' | 'exif' | 'gps'> {
  width: number
  height: number
  /** Light from 0 to 1 that the red, green and blue sensor pixels measure at a place. */
  light: (x: number, y: number) => readonly [number, number, number]
  /** More tags for the sensor data, for example its crop. */
  sensorTags?: Tags
}

/** From XYZ to linear sRGB. */
const XYZ_TO_SRGB = [
  [3.2406, -1.5372, -0.4986],
  [-0.9689, 1.8758, 0.0415],
  [0.0557, -0.204, 1.057]
] as const

/** The colors of the camera in `buildRaw`: those of sRGB, but red and blue are weaker. */
export const TEST_CAMERA: CameraColors = {
  asShot: [2, 1, 1.5],
  fromXyz: [scaled(XYZ_TO_SRGB[0], 1 / 2), XYZ_TO_SRGB[1], scaled(XYZ_TO_SRGB[2], 1 / 1.5)]
}

function scaled([x, y, z]: Vector, factor: number): Vector {
  return [x * factor, y * factor, z * factor]
}

/**
 * Builds a RAW photo with known colors. It is a DNG, which has the same structure as an ARW file
 * and does not need a camera that LibRaw knows.
 */
export function buildRaw(options: RawOptions): Uint8Array {
  const { width, height, light, ...rest } = options
  const [red, , blue] = TEST_CAMERA.asShot
  const black = 512
  const white = 16383
  const data = new DataView(new ArrayBuffer(width * height * 2))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = light(x, y)
      const value = y % 2 === 0 ? (x % 2 === 0 ? r / red : g) : x % 2 === 0 ? g : b / blue
      data.setUint16((y * width + x) * 2, Math.round(black + value * (white - black)), true)
    }
  }
  const matrix = TEST_CAMERA.fromXyz.flat().map((value) => [Math.round(value * 10000), 10000])
  return buildTiff({
    ...rest,
    tags: {
      0x10f: 'Test',
      0x110: 'Test Camera',
      0xc612: byte(1, 4, 0, 0),
      0xc614: 'Test Camera',
      0xc621: signedRational(...matrix),
      0xc628: rational([Math.round(10000 / red), 10000], [1, 1], [Math.round(10000 / blue), 10000]),
      0xc65a: short(21),
      ...rest.tags
    },
    sensor: {
      data: new Uint8Array(data.buffer),
      tags: {
        0xfe: long(0),
        0x100: long(width),
        0x101: long(height),
        0x102: short(16),
        0x103: short(1),
        0x106: short(32803),
        0x115: short(1),
        0x116: long(height),
        0x11c: short(1),
        0x828d: short(2, 2),
        0x828e: byte(0, 1, 1, 2),
        0xc61a: short(black),
        0xc61d: long(white),
        ...options.sensorTags
      }
    }
  })
}

/** Adds EXIF data or XMP text to a JPEG. */
export function addToJpeg(jpeg: Uint8Array, add: { exif?: Uint8Array; xmp?: string }): Uint8Array {
  const text = new TextEncoder()
  const segments: Uint8Array[] = []
  if (add.exif) segments.push(app1(concat(text.encode('Exif\0\0'), add.exif)))
  if (add.xmp !== undefined) {
    segments.push(app1(concat(text.encode('http://ns.adobe.com/xap/1.0/\0'), text.encode(add.xmp))))
  }
  return concat(jpeg.subarray(0, 2), ...segments, jpeg.subarray(2))
}

function app1(content: Uint8Array): Uint8Array {
  const length = content.length + 2
  return concat(new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff]), content)
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}

/** The smallest data that has the structure of a 30 × 20 JPEG. It cannot be displayed. */
export function fakeJpeg(size = 20): Uint8Array {
  const bytes = new Uint8Array(size)
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 7, 8, 0, 20, 0, 30, 0xff, 0xda, 0, 2])
  bytes.set([0xff, 0xd9], size - 2)
  return bytes
}
