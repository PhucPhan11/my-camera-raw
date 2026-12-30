import { InvalidPhotoError, type ByteSource } from './source'

/** Sizes in bytes of the TIFF value types, by type number. */
const TYPE_SIZES: Readonly<Record<number, number>> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4
}

const MAX_ENTRIES = 4096
const MAX_VALUE_BYTES = 1024 * 1024
const MAX_CHAIN = 16

interface Entry {
  type: number
  count: number
  /** Position of the value itself, which is inside the entry if it is 4 bytes or less. */
  offset: number
}

export type Directory = ReadonlyMap<number, Entry>

/** Reads tags from TIFF data. EXIF, ARW and most other RAW formats use this structure. */
export class Tiff {
  private constructor(
    private readonly source: ByteSource,
    private readonly littleEndian: boolean,
    private readonly firstDirectory: number
  ) {}

  static async open(source: ByteSource): Promise<Tiff> {
    const header = await source.read(0, 8)
    const mark = String.fromCharCode(...header.subarray(0, 2))
    if (mark !== 'II' && mark !== 'MM') throw new InvalidPhotoError('Not TIFF data')
    const littleEndian = mark === 'II'
    const view = viewOf(header)
    if (view.getUint16(2, littleEndian) !== 42) throw new InvalidPhotoError('Not TIFF data')
    return new Tiff(source, littleEndian, view.getUint32(4, littleEndian))
  }

  /** The main directory and the ones linked after it. */
  async directories(): Promise<Directory[]> {
    const directories: Directory[] = []
    const seen = new Set<number>()
    let offset = this.firstDirectory
    while (offset !== 0 && !seen.has(offset) && directories.length < MAX_CHAIN) {
      seen.add(offset)
      const { directory, next } = await this.readDirectory(offset)
      directories.push(directory)
      offset = next
    }
    return directories
  }

  /** The directories that a tag of another directory points to. */
  async subdirectories(directory: Directory, tag: number): Promise<Directory[]> {
    const offsets = (await this.numbers(directory, tag)).slice(0, MAX_CHAIN)
    const result: Directory[] = []
    for (const offset of offsets) result.push((await this.readDirectory(offset)).directory)
    return result
  }

  async text(directory: Directory, tag: number): Promise<string | undefined> {
    const entry = directory.get(tag)
    if (entry?.type !== 2) return undefined
    const text = new TextDecoder().decode(await this.bytes(directory, tag))
    return text.replace(/\0.*$/s, '').trim() || undefined
  }

  async number(directory: Directory, tag: number): Promise<number | undefined> {
    return (await this.numbers(directory, tag))[0]
  }

  /** Numeric values. Fractions are divided; ones with a zero denominator are left out. */
  async numbers(directory: Directory, tag: number): Promise<number[]> {
    const entry = directory.get(tag)
    const bytes = await this.bytes(directory, tag)
    if (!entry || !bytes) return []
    const view = viewOf(bytes)
    const le = this.littleEndian
    const size = TYPE_SIZES[entry.type] ?? 1
    const values: number[] = []
    for (let at = 0; at + size <= bytes.length; at += size) {
      const value = readNumber(view, at, entry.type, le)
      if (value !== undefined) values.push(value)
    }
    return values
  }

  async bytes(directory: Directory, tag: number): Promise<Uint8Array | undefined> {
    const entry = directory.get(tag)
    if (!entry) return undefined
    const length = entry.count * (TYPE_SIZES[entry.type] ?? 1)
    if (length > MAX_VALUE_BYTES) throw new InvalidPhotoError(`Tag ${tag} is too large`)
    return this.source.read(entry.offset, length)
  }

  /** A value to be copied to another file: as stored, but always little-endian. */
  async raw(
    directory: Directory,
    tag: number,
    maxBytes: number
  ): Promise<{ type: number; count: number; data: Uint8Array } | undefined> {
    const entry = directory.get(tag)
    if (!entry || !(entry.type in TYPE_SIZES)) return undefined
    const { type, count } = entry
    if (count === 0 || count * (TYPE_SIZES[type] ?? 1) > maxBytes) return undefined
    const data = new Uint8Array((await this.bytes(directory, tag)) ?? [])
    if (!this.littleEndian) {
      // Fractions are two numbers of four bytes.
      const size = type === 5 || type === 10 ? 4 : (TYPE_SIZES[type] ?? 1)
      for (let at = 0; at < data.length; at += size) data.subarray(at, at + size).reverse()
    }
    return { type, count, data }
  }

  private async readDirectory(offset: number): Promise<{ directory: Directory; next: number }> {
    const le = this.littleEndian
    const count = viewOf(await this.source.read(offset, 2)).getUint16(0, le)
    if (count > MAX_ENTRIES) throw new InvalidPhotoError('Too many tags')
    const table = viewOf(await this.source.read(offset + 2, count * 12))
    const directory = new Map<number, Entry>()
    for (let at = 0; at < count * 12; at += 12) {
      const type = table.getUint16(at + 2, le)
      const valueCount = table.getUint32(at + 4, le)
      const isInline = valueCount * (TYPE_SIZES[type] ?? 1) <= 4
      directory.set(table.getUint16(at, le), {
        type,
        count: valueCount,
        offset: isInline ? offset + 2 + at + 8 : table.getUint32(at + 8, le)
      })
    }
    // Some files end right after the table, without the link to a next directory.
    const linkOffset = offset + 2 + count * 12
    const next =
      linkOffset + 4 <= this.source.size
        ? viewOf(await this.source.read(linkOffset, 4)).getUint32(0, le)
        : 0
    return { directory, next }
  }
}

function readNumber(view: DataView, at: number, type: number, le: boolean): number | undefined {
  switch (type) {
    case 3:
      return view.getUint16(at, le)
    case 4:
    case 13:
      return view.getUint32(at, le)
    case 5:
      return divide(view.getUint32(at, le), view.getUint32(at + 4, le))
    case 6:
      return view.getInt8(at)
    case 8:
      return view.getInt16(at, le)
    case 9:
      return view.getInt32(at, le)
    case 10:
      return divide(view.getInt32(at, le), view.getInt32(at + 4, le))
    case 11:
      return view.getFloat32(at, le)
    case 12:
      return view.getFloat64(at, le)
    default:
      return view.getUint8(at)
  }
}

function divide(numerator: number, denominator: number): number | undefined {
  return denominator === 0 ? undefined : numerator / denominator
}

export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
