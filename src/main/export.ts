import { randomUUID } from 'node:crypto'
import { access, realpath, stat } from 'node:fs/promises'
import { basename, dirname, join, parse } from 'node:path'
import type { ExportedPicture, ExportPlace, ExportResult } from '../shared/api'
import { join as joinBytes } from '../shared/export/directory'
import { iccProfile } from '../shared/export/icc'
import { finishJpeg } from '../shared/export/jpeg'
import {
  readExportMetadata,
  readExportMetadataOfJpeg,
  type ExportInfo
} from '../shared/export/metadata'
import { makeName } from '../shared/export/names'
import { isExportOptions, type ExportOptions } from '../shared/export/options'
import { BYTES_PER_PIXEL, tiffStart } from '../shared/export/tiff'
import type { Photo } from '../shared/photo/read'
import { sourceSlice } from '../shared/photo/source'
import { withFileSource } from './file-source'
import { replaceFile } from './replace-file'

const EXTENSIONS = { jpeg: 'jpg', tiff: 'tif' } as const

/** After this many files with the same name, something else is wrong. */
const MAX_NUMBER = 9999

/** Larger sides than this are not from a photo. */
const MAX_SIDE = 65535

/** More photos than this are not in one folder. */
const MAX_COUNT = 1_000_000

/** A photo to export, as the main process knows it. */
export interface ExportSource extends Pick<Photo, 'format' | 'exif'> {
  path: string
  caption?: string
  /** Local time: `2026-12-27 14:23:17`. */
  capturedAt?: string
}

/**
 * One export to the folder that the user chose. The page only knows its random ID and the name of
 * the folder.
 */
export class ExportFolder {
  readonly id = randomUUID()
  readonly name: string
  /**
   * The files that this export wrote. They are pictures of other photos, so they are never replaced
   * and never a reason to skip a photo.
   */
  private readonly written = new Set<string>()

  constructor(private readonly path: string) {
    this.name = basename(path) || path
  }

  /**
   * Writes one exported picture. `isProtected` says whether a file must never be replaced, which
   * is true for the photos that are open in the app.
   */
  async save(
    source: ExportSource,
    picture: ExportedPicture,
    options: ExportOptions,
    place: ExportPlace,
    isProtected: (path: string) => Promise<boolean>
  ): Promise<ExportResult> {
    let data: Uint8Array
    let first: string
    try {
      data = await compose(source, picture, options)
      first = join(this.path, await exportName(source, options, place))
    } catch {
      return { status: 'failed', error: 'unreadable' }
    }

    const isOurs = this.written.has(keyOf(first))
    try {
      if (options.existing === 'replace' && !isOurs && !(await isProtected(first))) {
        // Does nothing if the photo was opened in the meantime. It then gets a number.
        const isAllowed = async () => !(await isProtected(first))
        if (await replaceFile(first, data, isAllowed)) return this.saved(first)
      }
      if (options.existing === 'skip' && !isOurs && (await exists(first))) {
        return { status: 'skipped' }
      }
      for (let number = 1; number <= MAX_NUMBER; number++) {
        const path = number === 1 ? first : first.replace(/(\.\w+)$/, `-${number}$1`)
        // Checked again right before the file appears, in case another program was faster.
        const isFree = async () => !(await exists(path))
        if ((await isFree()) && (await replaceFile(path, data, isFree))) {
          return this.saved(path)
        }
      }
      return { status: 'failed', error: 'unwritable' }
    } catch (error) {
      const isFull = (error as NodeJS.ErrnoException).code === 'ENOSPC'
      return { status: 'failed', error: isFull ? 'disk-full' : 'unwritable' }
    }
  }

  private saved(path: string): ExportResult {
    this.written.add(keyOf(path))
    return { status: 'saved', fileName: basename(path) }
  }
}

/** Windows and macOS see names as the same if only upper case or the form of accents differs. */
const keyOf = (path: string): string => basename(path).normalize('NFC').toLowerCase()

/** The name of an exported file, if there is no such file yet. */
export async function exportName(
  { path, capturedAt }: ExportSource,
  { format, namePattern, firstNumber }: ExportOptions,
  { index, count }: ExportPlace
): Promise<string> {
  const name = makeName(namePattern, {
    name: parse(path).name,
    folder: basename(dirname(path)),
    number: firstNumber + index,
    highest: firstNumber + count - 1,
    takenAt: capturedAt ?? localTime((await stat(path)).mtime)
  })
  return `${name}.${EXTENSIONS[format]}`
}

/** Writes a time like the capture time of a photo. */
function localTime(date: Date): string {
  const two = (value: number) => String(value).padStart(2, '0')
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-')
  return `${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')}`
}

/** Adds the metadata and the color profile. The place of a photo never leaves this process. */
async function compose(
  { path, format, exif, caption }: ExportSource,
  { bytes, width, height }: ExportedPicture,
  options: ExportOptions
): Promise<Uint8Array> {
  const info: ExportInfo = { caption, size: { width, height } }
  const metadata = await withFileSource(path, (file) => {
    if (format === 'raw') return readExportMetadata(file, options, info)
    const source = exif && sourceSlice(file, exif.offset, exif.length)
    return readExportMetadataOfJpeg(source, options, info)
  })
  const parts = { profile: iccProfile(options.colorSpace), metadata }
  return options.format === 'jpeg'
    ? finishJpeg(bytes, parts)
    : joinBytes([tiffStart({ width, height }, parts), bytes])
}

/** Checks what the page sent. */
export function checkOptions(options: unknown): ExportOptions {
  if (!isExportOptions(options)) throw new Error('Not export options')
  return options
}

export function checkPlace(place: unknown): ExportPlace {
  const { index, count } = (place ?? {}) as Partial<Record<keyof ExportPlace, unknown>>
  const isWhole = (value: unknown): value is number => Number.isInteger(value)
  if (!isWhole(index) || !isWhole(count) || index < 0 || index >= count || count > MAX_COUNT) {
    throw new Error('Not a place in the list')
  }
  return { index, count }
}

export function checkPicture(picture: unknown, options: ExportOptions): ExportedPicture {
  const { bytes, width, height } = (picture ?? {}) as Partial<ExportedPicture>
  const isSide = (value: unknown) =>
    Number.isInteger(value) && (value as number) > 0 && (value as number) <= MAX_SIDE
  if (!(bytes instanceof Uint8Array) || !isSide(width) || !isSide(height)) {
    throw new Error('Not a picture')
  }
  const checked = { bytes, width: width as number, height: height as number }
  const isComplete =
    options.format === 'jpeg'
      ? bytes[0] === 0xff && bytes[1] === 0xd8
      : bytes.length === checked.width * checked.height * BYTES_PER_PIXEL
  if (!isComplete) throw new Error('Not a complete picture')
  return checked
}

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => error.code !== 'ENOENT'
  )

/** Whether two paths are the same file, also through links or with other upper case letters. */
export async function isSameFile(a: string, b: string): Promise<boolean> {
  const real = (path: string) => realpath(path).catch(() => path)
  const [first, second] = await Promise.all([real(a), real(b)])
  return first === second
}
