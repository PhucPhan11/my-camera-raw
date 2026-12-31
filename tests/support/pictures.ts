import { crc32, deflateSync } from 'node:zlib'
import { sourceFromBytes } from '../../src/shared/photo/source'
import { Tiff } from '../../src/shared/photo/tiff'
import { concat } from './photo-files'

/** Red, green, blue and alpha, from 0 to 255. */
export type Color = readonly [red: number, green: number, blue: number, alpha: number]

/** Builds a PNG file, which can be shown and has exactly these colors. */
export function buildPng(
  width: number,
  height: number,
  colorAt: (x: number, y: number) => Color
): Uint8Array {
  // Each row starts with the number of its filter. Zero is none.
  const rows = new Uint8Array(height * (1 + width * 4))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rows.set(colorAt(x, y), y * (1 + width * 4) + 1 + x * 4)
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6], 8)
  return concat(
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', new Uint8Array())
  )
}

function chunk(name: string, data: Uint8Array): Uint8Array {
  const content = concat(new TextEncoder().encode(name), data)
  const number = (value: number) => {
    const bytes = new Uint8Array(4)
    new DataView(bytes.buffer).setUint32(0, value)
    return bytes
  }
  return concat(number(data.length), content, number(crc32(content)))
}

/** The pixels of an exported TIFF file: red, green and blue, from 0 to 65535. */
export interface Pixels {
  width: number
  height: number
  values: Uint16Array
}

export async function readTiffPixels(file: Uint8Array): Promise<Pixels> {
  const tiff = await Tiff.open(sourceFromBytes(file))
  const [main = new Map()] = await tiff.directories()
  const number = async (tag: number) => (await tiff.number(main, tag)) ?? 0
  const [width, height, start] = [await number(0x100), await number(0x101), await number(0x111)]
  const values = new Uint16Array(file.slice(start).buffer)
  if (values.length !== width * height * 3) throw new Error('Not complete')
  return { width, height, values }
}

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** The smallest box around all pixels that are different. `right` and `bottom` are outside. */
export function changedBox(a: Pixels, b: Pixels): Box | undefined {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Not the same size')
  const box = { left: Infinity, top: Infinity, right: 0, bottom: 0 }
  a.values.forEach((value, index) => {
    if (value === b.values[index]) return
    const pixel = Math.floor(index / 3)
    const [x, y] = [pixel % a.width, Math.floor(pixel / a.width)]
    box.left = Math.min(box.left, x)
    box.top = Math.min(box.top, y)
    box.right = Math.max(box.right, x + 1)
    box.bottom = Math.max(box.bottom, y + 1)
  })
  return box.right === 0 ? undefined : box
}
