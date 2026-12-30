/** Writes the directories of TIFF files, which EXIF data uses too. Always little-endian. */

/** A value as it is stored in the file. `type` is the number of the TIFF type. */
export interface RawTag {
  type: number
  count: number
  data: Uint8Array
}

export type RawTags = ReadonlyMap<number, RawTag>

export const TYPE = { byte: 1, ascii: 2, short: 3, long: 4, rational: 5, undefined: 7 } as const

export function shorts(...values: number[]): RawTag {
  const view = new DataView(new ArrayBuffer(values.length * 2))
  values.forEach((value, index) => view.setUint16(index * 2, value, true))
  return { type: TYPE.short, count: values.length, data: new Uint8Array(view.buffer) }
}

export function longs(...values: number[]): RawTag {
  const view = new DataView(new ArrayBuffer(values.length * 4))
  values.forEach((value, index) => view.setUint32(index * 4, value, true))
  return { type: TYPE.long, count: values.length, data: new Uint8Array(view.buffer) }
}

export const rational = (numerator: number, denominator: number): RawTag => ({
  ...longs(numerator, denominator),
  type: TYPE.rational,
  count: 1
})

/** Text with the zero at its end. The standard only knows ASCII, but UTF-8 is common. */
export function ascii(text: string): RawTag {
  const data = new TextEncoder().encode(`${text}\0`)
  return { type: TYPE.ascii, count: data.length, data }
}

export const bytes = (data: Uint8Array): RawTag => ({
  type: TYPE.undefined,
  count: data.length,
  data
})

/** The size of a directory with its values. */
export function directorySize(tags: RawTags): number {
  let size = 2 + tags.size * 12 + 4
  for (const { data } of tags.values()) if (data.length > 4) size += even(data.length)
  return size
}

/** `offset` is where the directory will be in the file, counted from the start of the header. */
export function writeDirectory(tags: RawTags, offset: number): Uint8Array {
  const result = new Uint8Array(directorySize(tags))
  const view = new DataView(result.buffer)
  view.setUint16(0, tags.size, true)
  let valueAt = 2 + tags.size * 12 + 4
  // Readers may rely on the order of the numbers.
  const sorted = [...tags].sort(([a], [b]) => a - b)
  sorted.forEach(([tag, { type, count, data }], index) => {
    const at = 2 + index * 12
    view.setUint16(at, tag, true)
    view.setUint16(at + 2, type, true)
    view.setUint32(at + 4, count, true)
    if (data.length <= 4) {
      result.set(data, at + 8)
    } else {
      view.setUint32(at + 8, offset + valueAt, true)
      result.set(data, valueAt)
      valueAt += even(data.length)
    }
  })
  return result
}

export const HEADER_SIZE = 8
export const HEADER = new Uint8Array([0x49, 0x49, 42, 0, HEADER_SIZE, 0, 0, 0])

const EXIF_POINTER = 0x8769
const GPS_POINTER = 0x8825

export interface Directories {
  main: RawTags
  exif?: RawTags
  gps?: RawTags
}

/** The header with all directories. In a TIFF file, the picture follows. */
export function writeDirectories({ main, exif, gps }: Directories): Uint8Array {
  const pointers = new Map(main)
  const others = [
    { pointer: EXIF_POINTER, tags: exif },
    { pointer: GPS_POINTER, tags: gps }
  ].filter((other): other is { pointer: number; tags: RawTags } => (other.tags?.size ?? 0) > 0)
  // The size does not depend on where the others are, so it can be known before.
  for (const { pointer } of others) pointers.set(pointer, longs(0))
  let end = HEADER_SIZE + directorySize(pointers)
  const parts: Uint8Array[] = []
  for (const { pointer, tags } of others) {
    pointers.set(pointer, longs(end))
    parts.push(writeDirectory(tags, end))
    end += directorySize(tags)
  }
  return join([HEADER, writeDirectory(pointers, HEADER_SIZE), ...parts])
}

export function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const part of parts) {
    result.set(part, at)
    at += part.length
  }
  return result
}

const even = (value: number): number => value + (value % 2)
