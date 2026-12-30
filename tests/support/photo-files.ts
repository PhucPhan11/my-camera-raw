// Builds small photo files for tests, because CI does not download the 25 MB example.

export type TagValue = string | { type: 3 | 4; values: number[] } | { rationals: number[][] }
export type Tags = Record<number, TagValue>

export const short = (...values: number[]): TagValue => ({ type: 3, values })
export const long = (...values: number[]): TagValue => ({ type: 4, values })
export const rational = (...rationals: number[][]): TagValue => ({ rationals })

export interface TiffOptions {
  bigEndian?: boolean
  /** Tags of the main directory. */
  tags?: Tags
  exif?: Tags
  gps?: Tags
  preview?: Uint8Array
  thumbnail?: Uint8Array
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
    value.rationals.flat().forEach((number, index) => view.setUint32(index * 4, number, le))
    return { type: 5, count: value.rationals.length, bytes }
  }
  const size = value.type === 3 ? 2 : 4
  const bytes = new Uint8Array(value.values.length * size)
  const view = new DataView(bytes.buffer)
  value.values.forEach((number, index) => {
    if (size === 2) view.setUint16(index * 2, number, le)
    else view.setUint32(index * 4, number, le)
  })
  return { type: value.type, count: value.values.length, bytes }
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
