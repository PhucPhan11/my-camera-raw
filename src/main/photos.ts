import { randomUUID } from 'node:crypto'
import { basename, extname, join, parse } from 'node:path'
import type { OpenedFile, OpenError, OpenResult, SettingsState } from '../shared/api'
import { readPhoto, type Photo } from '../shared/photo/read'
import { InvalidPhotoError } from '../shared/photo/source'
import { withFileSource } from './file-source'
import { parseXmpBytes, readXmpFile, type SettingsResult } from './xmp-file'

/** Larger previews than this are not from a real photo. */
const MAX_PREVIEW_BYTES = 200 * 1024 * 1024

export const PHOTO_EXTENSIONS = ['arw', 'jpg', 'jpeg']

interface Entry {
  path: string
  photo: Photo
}

/**
 * The files that are open. The page only knows their random IDs, so it cannot ask for a file
 * that the user did not choose.
 */
export class Photos {
  private readonly entries = new Map<string, Entry>()

  async open(path: string): Promise<Exclude<OpenResult, { status: 'cancelled' }>> {
    const fileName = basename(path)
    const extension = extname(path).slice(1).toLowerCase()
    const fail = (error: OpenError) => ({ status: 'error' as const, fileName, error })

    if (extension === 'xmp') {
      const result = await readXmpFile(path)
      if (!result.ok) return fail(result.error === 'missing' ? 'unreadable' : result.error)
      return this.opened({
        fileName,
        kind: 'xmp',
        settings: { status: 'found', fileName, settings: result.settings }
      })
    }
    if (!PHOTO_EXTENSIONS.includes(extension)) return fail('unsupported')

    try {
      const { photo, embedded } = await withFileSource(path, async (source) => {
        const photo = await readPhoto(source)
        const xmp = photo.embeddedXmp
        const embedded = xmp && parseXmpBytes(await source.read(xmp.offset, xmp.length))
        return { photo, embedded }
      })
      const settings =
        photo.format === 'jpeg'
          ? toState(embedded ?? { ok: false, error: 'missing' }, fileName)
          : await readSidecar(path)
      return this.opened(
        {
          fileName,
          kind: photo.format,
          photo: { orientation: photo.orientation, size: photo.previewSize },
          settings
        },
        { path, photo }
      )
    } catch (error) {
      return fail(error instanceof InvalidPhotoError ? 'invalid-photo' : 'unreadable')
    }
  }

  /** The JPEG to show for an open photo. */
  async preview(id: string): Promise<Uint8Array> {
    const entry = this.entries.get(id)
    if (!entry) throw new Error('This photo is not open')
    const { offset, length } = entry.photo.preview
    if (length > MAX_PREVIEW_BYTES) throw new Error('The preview is too large')
    return withFileSource(entry.path, (source) => source.read(offset, length))
  }

  private opened(file: Omit<OpenedFile, 'id'>, entry?: Entry): OpenResult & { status: 'opened' } {
    const id = randomUUID()
    // Only one file is open at a time.
    this.entries.clear()
    if (entry) this.entries.set(id, entry)
    return { status: 'opened', file: { id, ...file } }
  }
}

/** Camera Raw names a sidecar after the photo, with the extension replaced. */
export function sidecarPath(photoPath: string): string {
  const { dir, name } = parse(photoPath)
  return join(dir, `${name}.xmp`)
}

async function readSidecar(photoPath: string): Promise<SettingsState> {
  const path = sidecarPath(photoPath)
  return toState(await readXmpFile(path), basename(path))
}

function toState(result: SettingsResult, fileName: string): SettingsState {
  if (result.ok) return { status: 'found', fileName, settings: result.settings }
  // A file without Camera Raw settings is normal, for example one that only has a rating.
  return result.error === 'missing' || result.error === 'no-camera-raw-settings'
    ? { status: 'none' }
    : { status: 'error', fileName, error: result.error }
}
