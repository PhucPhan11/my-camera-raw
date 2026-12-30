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
  RatingResult,
  RawFile,
  SaveResult,
  SettingsState
} from '../shared/api'
import type { RatingChange } from '../shared/library/rating'
import type { PhotoInfo } from '../shared/photo/info'
import type { Orientation } from '../shared/photo/orientation'
import { readPhoto, type ByteRange, type Photo } from '../shared/photo/read'
import { readSensorCrop } from '../shared/photo/sensor'
import { InvalidPhotoError } from '../shared/photo/source'
import type { XmpChanges } from '../shared/xmp/write'
import { isSameFile, type ExportSource } from './export'
import { withFileSource } from './file-source'
import {
  parseXmpBytes,
  readXmpFile,
  saveXmpFile,
  type FileVersion,
  type SettingsResult
} from './xmp-file'

/** Larger photos than this are not from a camera. */
const MAX_PHOTO_BYTES = 200 * 1024 * 1024

const RAW_EXTENSIONS = ['arw']

export const PHOTO_EXTENSIONS = [...RAW_EXTENSIONS, 'jpg', 'jpeg']

/** JPEG photos are their own preview. Above this size, their embedded thumbnail is used. */
const MAX_THUMBNAIL_SOURCE_BYTES = 6 * 1024 * 1024

/** How many photos of a folder to read or rate at the same time. */
const PARALLEL_JOBS = 4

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

  /** The whole file of an open RAW photo, to be decoded. */
  async raw(id: string): Promise<RawFile> {
    const { path } = this.entryOf(id)
    if (!isRaw(path)) throw new Error('This is not a RAW photo')
    return withFileSource(path, async (source) => {
      if (source.size > MAX_PHOTO_BYTES) throw new Error('The photo is too large')
      const crop = await readSensorCrop(source)
      return { bytes: await source.read(0, source.size), crop }
    })
  }

  async thumbnail(id: string): Promise<{ jpeg: Uint8Array; orientation: Orientation }> {
    const entry = this.entryOf(id)
    const { preview, thumbnail, orientation } = await photoOf(entry)
    const isLarge = preview.length > MAX_THUMBNAIL_SOURCE_BYTES
    const range = isLarge && thumbnail ? thumbnail : preview
    return { jpeg: await readRange(entry.path, range), orientation }
  }

  /** Reads what is needed to sort and filter photos. Damaged ones have no details. */
  summaries(ids: readonly string[]): Promise<PhotoSummary[]> {
    return inParallel(ids, async (id) => {
      const entry = this.entries.get(id)
      return entry ? summarize(id, entry) : { id }
    })
  }

  /** Saves a rating or a label for several photos. */
  rate(ids: readonly string[], change: RatingChange): Promise<RatingResult[]> {
    return this.afterOtherSaves(() =>
      inParallel([...new Set(ids)], async (id) => {
        const error = await rateOne(this.entryOf(id), change)
        return { summary: await summarize(id, this.entryOf(id)), error }
      })
    )
  }

  /** What the export needs to know about an open RAW photo. */
  async exportSource(id: string): Promise<ExportSource> {
    const entry = this.entryOf(id)
    if (!isRaw(entry.path)) throw new Error('This is not a RAW photo')
    const photo = await photoOf(entry)
    const xmp = await readXmpOf(entry, photo).catch(() => undefined)
    return {
      path: entry.path,
      caption: xmp?.ok ? xmp.caption : undefined,
      capturedAt: photo.info.capturedAt
    }
  }

  /** Whether a file is one of the open photos, which an export must never replace. */
  async isOpen(path: string): Promise<boolean> {
    // Only files with the same name can be the same, so this does not read hundreds of paths.
    const name = basename(path).toLowerCase()
    for (const entry of this.entries.values()) {
      if (basename(entry.path).toLowerCase() === name && (await isSameFile(entry.path, path))) {
        return true
      }
    }
    return false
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
    return this.afterOtherSaves(() => this.saveNow(id, changes, mergeOutsideChanges))
  }

  /** Saves one after the other, so that two of them cannot overtake each other. */
  private afterOtherSaves<T>(run: () => Promise<T>): Promise<T> {
    const save = this.lastSave.then(run)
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

async function summarize(id: string, entry: Entry): Promise<PhotoSummary> {
  const photo = await photoOf(entry).catch(() => undefined)
  if (!photo) return { id }
  const xmp = await readXmpOf(entry, photo).catch(() => undefined)
  return {
    id,
    capturedAt: photo.info.capturedAt,
    rating: xmp?.ok ? xmp.rating : undefined,
    label: xmp?.ok ? xmp.label : undefined
  }
}

async function readXmpOf({ path }: Entry, photo: Photo): Promise<SettingsResult | undefined> {
  if (photo.format === 'raw') return (await readXmpFile(sidecarPath(path))).result
  return photo.embeddedXmp && parseXmpBytes(await readRange(path, photo.embeddedXmp))
}

/** Returns what went wrong, if anything did. */
async function rateOne(entry: Entry, change: RatingChange): Promise<RatingResult['error']> {
  if (!isRaw(entry.path)) return 'jpeg'
  const { rating } = change
  const label = change.label?.trim() ?? change.label
  const path = sidecarPath(entry.path)
  // A rating does not depend on the rest of the file, so it is added to whatever is there now.
  const { version, result } = await readXmpFile(path)
  if (!result.ok && result.error !== 'missing') {
    return result.error === 'unreadable' ? 'unreadable' : 'unsafe'
  }
  const now = result.ok ? result : undefined
  const changes: Record<string, string | null> = {}
  if (rating !== undefined && rating !== (now?.rating ?? 0)) changes['Rating'] = String(rating)
  if (label !== undefined && label !== (now?.label ?? null)) changes['Label'] = label
  if (Object.keys(changes).length === 0) return undefined

  const saved = await saveXmpFile(
    path,
    { xmp: changes },
    { expected: version, photoExtension: extensionOf(entry.path) }
  )
  if (saved.status !== 'saved') return saved.status === 'failed' ? saved.error : saved.status
  // The settings of an open photo are still the ones that the page knows.
  if (entry.xmp?.version === version) entry.xmp.version = saved.file.version
  return undefined
}

/** Runs a few jobs at a time, and returns the results in the order of the items. */
async function inParallel<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  const waiting = items.entries()
  const work = async () => {
    for (const [index, item] of waiting) results[index] = await run(item)
  }
  await Promise.all(Array.from({ length: PARALLEL_JOBS }, work))
  return results
}

const isRaw = (path: string): boolean => RAW_EXTENSIONS.includes(extensionOf(path))

/** Reads where things are in a photo, once. */
async function photoOf(entry: Entry): Promise<Photo> {
  if (!PHOTO_EXTENSIONS.includes(extensionOf(entry.path))) throw new Error('This is not a photo')
  entry.photo ??= await withFileSource(entry.path, readPhoto)
  return entry.photo
}

function readRange(path: string, { offset, length }: ByteRange): Promise<Uint8Array> {
  if (length > MAX_PHOTO_BYTES) throw new Error('The photo is too large')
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
