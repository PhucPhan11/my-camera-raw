import {
  bytes,
  longs,
  rational,
  shorts,
  writeDirectories,
  type Directories,
  type RawTag
} from './directory'

/** Three colors with two bytes each. */
export const BYTES_PER_PIXEL = 6

/** Programs read one strip at a time, so they should not be large. */
const ROWS_PER_STRIP = 256

/**
 * The start of a TIFF file with 16 bits per color. The pixels follow directly after it: red, green
 * and blue, little-endian, row by row from the top, not compressed.
 */
export function tiffStart(
  { width, height }: { width: number; height: number },
  { profile, metadata }: { profile: Uint8Array; metadata: Directories }
): Uint8Array {
  const rowBytes = width * BYTES_PER_PIXEL
  const strips = Array.from({ length: Math.ceil(height / ROWS_PER_STRIP) }, (_, index) => ({
    start: index * ROWS_PER_STRIP * rowBytes,
    length: Math.min(ROWS_PER_STRIP, height - index * ROWS_PER_STRIP) * rowBytes
  }))
  const build = (pixelsAt: number): Uint8Array => {
    const main = new Map<number, RawTag>([
      ...metadata.main,
      [0xfe, longs(0)],
      [0x100, longs(width)],
      [0x101, longs(height)],
      [0x102, shorts(16, 16, 16)],
      [0x103, shorts(1)],
      [0x106, shorts(2)],
      [0x111, longs(...strips.map(({ start }) => pixelsAt + start))],
      [0x112, shorts(1)],
      [0x115, shorts(3)],
      [0x116, longs(ROWS_PER_STRIP)],
      [0x117, longs(...strips.map(({ length }) => length))],
      [0x11a, rational(300, 1)],
      [0x11b, rational(300, 1)],
      [0x11c, shorts(1)],
      [0x128, shorts(2)],
      [0x8773, bytes(profile)]
    ])
    return writeDirectories({ ...metadata, main })
  }
  // The size does not depend on the offsets in it.
  return build(build(0).length)
}
