import { randomUUID } from 'node:crypto'
import { basename, extname, join, parse } from 'node:path'
import type { OpenedFile, OpenError, OpenResult, SaveResult, SettingsState } from '../shared/api'
import type { PhotoInfo } from '../shared/photo/info'
import { readPhoto, type Photo } from '../shared/photo/read'
import { InvalidPhotoError } from '../shared/photo/source'
import type { XmpChanges } from '../shared/xmp/write'
import { withFileSource } from './file-source'
import {
  parseXmpBytes,
  readXmpFile,
  saveXmpFile,
  type FileVersion,
  type SettingsResult
} from './xmp-file'

/** Larger previews than this are not from a real photo. */
const MAX_PREVIEW_BYTES = 200 * 1024 * 1024

export const PHOTO_EXTENSIONS = ['arw', 'jpg', 'jpeg']

interface Entry {
  photo?: { path: string; data: Photo }
  /** Where to save settings. Missing for JPEG photos, because the app never writes photo files. */
  xmp?: { path: string; version: FileVersion; photoExtension?: string }
}

/**
 * The files that are open. The page only knows their random IDs, so it cannot ask for a file
 * that the user did not choose.
 */
export class Photos {
  private readonly entries = new Map<string, Entry>()
  private lastSave: Promise<unknown> = Promise.resolve()

  async open(path: string): Promise<Exclude<OpenResult, { status: 'cancelled' }>> {
    const fileName = basename(path)
    const extension = extname(path).slice(1).toLowerCase()
    const fail = (error: OpenError) => ({ status: 'error' as const, fileName, error })

    if (extension === 'xmp') {
      const { result, version } = await readXmpFile(path)
      if (!result.ok) return fail(result.error === 'missing' ? 'unreadable' : result.error)
      if (result.settings.length === 0) return fail('no-camera-raw-settings')
      return this.opened(
        {
          fileName,
          kind: 'xmp',
          settings: { status: 'found', fileName, settings: result.settings }
        },
        { xmp: { path, version } }
      )
    }
    if (!PHOTO_EXTENSIONS.includes(extension)) return fail('unsupported')

    try {
      const { photo, embedded, fileSize } = await withFileSource(path, async (source) => {
        const photo = await readPhoto(source)
        const xmp = photo.embeddedXmp
        const embedded = xmp && parseXmpBytes(await source.read(xmp.offset, xmp.length))
        return { photo, embedded, fileSize: source.size }
      })
      const isJpeg = photo.format === 'jpeg'
      const sidecar = sidecarPath(path)
      const file = isJpeg ? undefined : await readXmpFile(sidecar)
      const xmp: SettingsResult = file?.result ?? embedded ?? { ok: false, error: 'missing' }
      return this.opened(
        {
          fileName,
          kind: photo.format,
          photo: {
            orientation: photo.orientation,
            size: photo.previewSize,
            fileSize,
            info: addXmpInfo(photo.info, xmp)
          },
          settings: toState(xmp, isJpeg ? fileName : basename(sidecar))
        },
        {
          photo: { path, data: photo },
          xmp: file && { path: sidecar, version: file.version, photoExtension: extension }
        }
      )
    } catch (error) {
      return fail(error instanceof InvalidPhotoError ? 'invalid-photo' : 'unreadable')
    }
  }

  /** The JPEG to show for an open photo. */
  async preview(id: string): Promise<Uint8Array> {
    const photo = this.entries.get(id)?.photo
    if (!photo) throw new Error('This photo is not open')
    const { offset, length } = photo.data.preview
    if (length > MAX_PREVIEW_BYTES) throw new Error('The preview is too large')
    return withFileSource(photo.path, (source) => source.read(offset, length))
  }

  /** Saves properties in the open XMP file, or in the sidecar of the open photo. */
  save(id: string, changes: XmpChanges, mergeOutsideChanges: boolean): Promise<SaveResult> {
    // One after the other, so that two saves cannot overtake each other.
    const save = this.lastSave.then(() => this.saveNow(id, changes, mergeOutsideChanges))
    this.lastSave = save.catch(() => undefined)
    return save
  }

  private async saveNow(
    id: string,
    changes: XmpChanges,
    mergeOutsideChanges: boolean
  ): Promise<SaveResult> {
    const xmp = this.entries.get(id)?.xmp
    if (!xmp) throw new Error('This file is not open, or cannot be saved')
    const result = await saveXmpFile(xmp.path, changes, {
      expected: xmp.version,
      mergeOutsideChanges,
      photoExtension: xmp.photoExtension
    })
    if (result.status !== 'saved') return result
    xmp.version = result.file.version
    return { status: 'saved', settings: toState(result.file.result, basename(xmp.path)) }
  }

  private opened(file: Omit<OpenedFile, 'id'>, entry: Entry): OpenResult & { status: 'opened' } {
    const id = randomUUID()
    // Only one file is open at a time.
    this.entries.clear()
    this.entries.set(id, entry)
    return { status: 'opened', file: { id, ...file } }
  }
}

/** Camera Raw names a sidecar after the photo, with the extension replaced. */
export function sidecarPath(photoPath: string): string {
  const { dir, name } = parse(photoPath)
  return join(dir, `${name}.xmp`)
}

/** The XMP data is newer than the EXIF data, because editing programs write it. */
function addXmpInfo(info: PhotoInfo, xmp: SettingsResult): PhotoInfo {
  if (!xmp.ok) return info
  return {
    ...info,
    caption: xmp.caption ?? info.caption,
    hasLocation: info.hasLocation || xmp.hasLocation
  }
}

function toState(result: SettingsResult, fileName: string): SettingsState {
  if (!result.ok) {
    return result.error === 'missing'
      ? { status: 'none' }
      : { status: 'error', fileName, error: result.error }
  }
  // A file without Camera Raw settings is normal, for example one that only has a rating.
  return result.settings.length > 0
    ? { status: 'found', fileName, settings: result.settings }
    : { status: 'none' }
}
