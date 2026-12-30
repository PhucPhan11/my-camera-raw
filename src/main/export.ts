import { randomUUID } from 'node:crypto'
import { access, realpath } from 'node:fs/promises'
import { basename, join, parse } from 'node:path'
import type { ExportedPicture, ExportResult } from '../shared/api'
import { join as joinBytes } from '../shared/export/directory'
import { iccProfile } from '../shared/export/icc'
import { finishJpeg } from '../shared/export/jpeg'
import { readExportMetadata, type ExportInfo } from '../shared/export/metadata'
import { isExportOptions, type ExportOptions } from '../shared/export/options'
import { BYTES_PER_PIXEL, tiffStart } from '../shared/export/tiff'
import { withFileSource } from './file-source'
import { replaceFile } from './replace-file'

const EXTENSIONS = { jpeg: 'jpg', tiff: 'tif' } as const

/** After this many files with the same name, something else is wrong. */
const MAX_NUMBER = 9999

/** Larger sides than this are not from a photo. */
const MAX_SIDE = 65535

/** A photo to export, as the main process knows it. */
export interface ExportSource {
  path: string
  caption?: string
}

/** The folder that the user chose. The page only knows its random ID and its name. */
export class ExportFolder {
  readonly id = randomUUID()
  readonly name: string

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
    isProtected: (path: string) => Promise<boolean>
  ): Promise<ExportResult> {
    const { name } = parse(source.path)
    let data: Uint8Array
    try {
      data = await compose(source, picture, options)
    } catch {
      return { status: 'failed', error: 'unreadable' }
    }

    const first = join(this.path, `${name}.${EXTENSIONS[options.format]}`)
    try {
      if (options.existing === 'replace' && !(await isProtected(first))) {
        await replaceFile(first, data, async () => !(await isProtected(first)))
        return { status: 'saved', fileName: basename(first) }
      }
      if (options.existing === 'skip' && (await exists(first))) return { status: 'skipped' }
      for (let number = 1; number <= MAX_NUMBER; number++) {
        const path = number === 1 ? first : first.replace(/(\.\w+)$/, `-${number}$1`)
        // Checked again right before the file appears, in case another program was faster.
        const isFree = async () => !(await exists(path))
        if ((await isFree()) && (await replaceFile(path, data, isFree))) {
          return { status: 'saved', fileName: basename(path) }
        }
      }
      return { status: 'failed', error: 'unwritable' }
    } catch (error) {
      const isFull = (error as NodeJS.ErrnoException).code === 'ENOSPC'
      return { status: 'failed', error: isFull ? 'disk-full' : 'unwritable' }
    }
  }
}

/** Adds the metadata and the color profile. The place of a photo never leaves this process. */
async function compose(
  { path, caption }: ExportSource,
  { bytes, width, height }: ExportedPicture,
  options: ExportOptions
): Promise<Uint8Array> {
  const info: ExportInfo = { caption, size: { width, height } }
  const metadata = await withFileSource(path, (file) => readExportMetadata(file, options, info))
  const parts = { profile: iccProfile(options.colorSpace), metadata }
  return options.format === 'jpeg'
    ? finishJpeg(bytes, parts)
    : joinBytes([tiffStart({ width, height }, parts), bytes])
}

/** Checks what the page sent. */
export function checkPicture(
  picture: unknown,
  options: unknown
): { picture: ExportedPicture; options: ExportOptions } {
  if (!isExportOptions(options)) throw new Error('Not export options')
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
  return { picture: checked, options }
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
