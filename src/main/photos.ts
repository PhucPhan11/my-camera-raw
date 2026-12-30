import { randomUUID } from 'node:crypto'
import { readdir } from 'node:fs/promises'
import { basename, extname, join, parse } from 'node:path'
import type {
  ListedPhoto,
  OpenedFile,
  OpenError,
  OpenFolderResult,
  OpenResult,
  PhotoSummary,
  SaveResult,
  SettingsState
} from '../shared/api'
import type { PhotoInfo } from '../shared/photo/info'
import type { Orientation } from '../shared/photo/orientation'
import { readPhoto, type ByteRange, type Photo } from '../shared/photo/read'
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

/** JPEG photos are their own preview. Above this size, their embedded thumbnail is used. */
const MAX_THUMBNAIL_SOURCE_BYTES = 6 * 1024 * 1024

/** How many photos to read at the same time for `summaries`. */
const PARALLEL_READS = 4

interface Entry {
  path: string
  photo?: Photo
  /** Where to save settings. Missing for JPEG photos, because the app never writes photo files. */
  xmp?: { path: string; version: FileVersion; photoExtension?: string }
}

type Opened = Exclude<OpenResult, { status: 'cancelled' }>

/**
 * The open file, or the photos of the open folder. The page only knows their random IDs, so it
 * cannot ask for a file that the user did not choose.
 */
export class Photos {
  private entries = new Map<string, Entry>()
  private lastSave: Promise<unknown> = Promise.resolve()

  /** Opens a single file. The files that were open before are closed, unless this one fails. */
  async open(path: string): Promise<Opened> {
    const id = randomUUID()
    const entry: Entry = { path }
    const result = await this.load(id, entry)
    if (result.status === 'opened') this.entries = new Map([[id, entry]])
    return result
  }

  /** Lists the photos of a folder, without those in folders inside it. */
  async openFolder(path: string): Promise<Exclude<OpenFolderResult, { status: 'cancelled' }>> {
    const folderName = basename(path)
    let names: string[]
    try {
      const items = await readdir(path, { withFileTypes: true })
      names = items.filter((item) => !item.isDirectory()).map((item) => item.name)
    } catch {
      return { status: 'error', folderName, error: 'unreadable' }
    }
    const entries = new Map<string, Entry>()
    const photos: ListedPhoto[] = []
    for (const fileName of names) {
      // macOS adds files like "._photo.arw" on some drives. They are not photos.
      if (fileName.startsWith('.') || !PHOTO_EXTENSIONS.includes(extensionOf(fileName))) continue
      const id = randomUUID()
      entries.set(id, { path: join(path, fileName) })
      photos.push({ id, fileName })
    }
    if (photos.length === 0) return { status: 'error', folderName, error: 'no-photos' }
    this.entries = entries
    return { status: 'opened', folderName, photos }
  }

  /** Opens a photo of the open folder. */
  openById(id: string): Promise<Opened> {
    return this.load(id, this.entryOf(id))
  }

  /** The JPEG to show for an open photo. */
  async preview(id: string): Promise<Uint8Array> {
    const entry = this.entryOf(id)
    return readRange(entry.path, (await photoOf(entry)).preview)
  }

  async thumbnail(id: string): Promise<{ jpeg: Uint8Array; orientation: Orientation }> {
    const entry = this.entryOf(id)
    const { preview, thumbnail, orientation } = await photoOf(entry)
    const isLarge = preview.length > MAX_THUMBNAIL_SOURCE_BYTES
    const range = isLarge && thumbnail ? thumbnail : preview
    return { jpeg: await readRange(entry.path, range), orientation }
  }

  /** Reads what is needed to sort photos. Damaged ones have no details. */
  async summaries(ids: readonly string[]): Promise<PhotoSummary[]> {
    const summaries = ids.map((id): PhotoSummary => ({ id }))
    const waiting = summaries.values()
    const readNext = async () => {
      for (const summary of waiting) {
        const entry = this.entries.get(summary.id)
        const photo = entry && (await photoOf(entry).catch(() => undefined))
        summary.capturedAt = photo?.info.capturedAt
      }
    }
    await Promise.all(Array.from({ length: PARALLEL_READS }, readNext))
    return summaries
  }

  private entryOf(id: string): Entry {
    const entry = this.entries.get(id)
    if (!entry) throw new Error('This file is not open')
    return entry
  }

  private async load(id: string, entry: Entry): Promise<Opened> {
    const { path } = entry
    const fileName = basename(path)
    const extension = extensionOf(path)
    const fail = (error: OpenError) => ({ status: 'error' as const, fileName, error })
    const opened = (file: Omit<OpenedFile, 'id' | 'fileName'>) => ({
      status: 'opened' as const,
      file: { id, fileName, ...file }
    })

    if (extension === 'xmp') {
      const { result, version } = await readXmpFile(path)
      if (!result.ok) return fail(result.error === 'missing' ? 'unreadable' : result.error)
      if (result.settings.length === 0) return fail('no-camera-raw-settings')
      entry.xmp = { path, version }
      return opened({ kind: 'xmp', settings: toState(result, fileName) })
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
      entry.photo = photo
      entry.xmp = file && { path: sidecar, version: file.version, photoExtension: extension }
      return opened({
        kind: photo.format,
        photo: {
          orientation: photo.orientation,
          size: photo.previewSize,
          fileSize,
          info: addXmpInfo(photo.info, xmp)
        },
        settings: toState(xmp, isJpeg ? fileName : basename(sidecar))
      })
    } catch (error) {
      return fail(error instanceof InvalidPhotoError ? 'invalid-photo' : 'unreadable')
    }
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
}

/** Reads where things are in a photo, once. */
async function photoOf(entry: Entry): Promise<Photo> {
  if (!PHOTO_EXTENSIONS.includes(extensionOf(entry.path))) throw new Error('This is not a photo')
  entry.photo ??= await withFileSource(entry.path, readPhoto)
  return entry.photo
}

function readRange(path: string, { offset, length }: ByteRange): Promise<Uint8Array> {
  if (length > MAX_PREVIEW_BYTES) throw new Error('The preview is too large')
  return withFileSource(path, (source) => source.read(offset, length), 0)
}

const extensionOf = (path: string): string => extname(path).slice(1).toLowerCase()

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
