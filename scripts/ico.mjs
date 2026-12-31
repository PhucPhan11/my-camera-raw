import { Buffer } from 'node:buffer'

const HEADER = 6
const ENTRY = 16

/**
 * Packs PNG pictures of the same icon into one `.ico` file.
 *
 * @param {{ size: number, png: Uint8Array }[]} images Square pictures, up to 256 pixels wide.
 * @returns {Buffer}
 */
export function packIco(images) {
  const header = Buffer.alloc(HEADER + ENTRY * images.length)
  header.writeUInt16LE(1, 2) // An icon, not a cursor
  header.writeUInt16LE(images.length, 4)

  let offset = header.length
  images.forEach(({ size, png }, index) => {
    if (size < 1 || size > 256) throw new Error(`An icon cannot be ${size} pixels wide`)
    const entry = HEADER + ENTRY * index
    // One byte each, where 0 stands for 256.
    header.writeUInt8(size % 256, entry)
    header.writeUInt8(size % 256, entry + 1)
    header.writeUInt16LE(1, entry + 4) // Color planes
    header.writeUInt16LE(32, entry + 6) // Bits per pixel
    header.writeUInt32LE(png.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...images.map(({ png }) => png)])
}
