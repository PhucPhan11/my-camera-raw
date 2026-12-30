import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  addToJpeg,
  buildRaw,
  buildTiff,
  fakeJpeg,
  rational,
  short
} from '../../tests/support/photo-files'
import { DEFAULT_EXPORT, type ExportOptions } from '../shared/export/options'
import { readPhoto } from '../shared/photo/read'
import { sourceFromBytes } from '../shared/photo/source'
import type { ExportPlace } from '../shared/api'
import { checkOptions, checkPicture, checkPlace, ExportFolder, exportName } from './export'
import { Photos } from './photos'

let root: string
let photoFolder: string
let target: string
const photos = new Photos()

const JPEG = { bytes: fakeJpeg(), width: 60, height: 40 }
const PIXELS = { bytes: new Uint8Array(60 * 40 * 6).fill(7), width: 60, height: 40 }

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'export-'))
  photoFolder = join(root, 'photos')
  target = join(root, 'target')
  await mkdir(photoFolder)
  await mkdir(target)
  const gps = { 2: rational([10, 1], [20, 1], [30, 1]), 4: rational([106, 1], [1, 1], [0, 1]) }
  const light = () => [0.5, 0.5, 0.5] as const
  const raw = buildRaw({ width: 60, height: 40, light, preview: fakeJpeg(), gps })
  await writeFile(join(photoFolder, 'IMG_1.ARW'), raw)
  await writeFile(join(photoFolder, 'IMG_1.JPG'), 'the photo of the camera')
})

afterEach(() => rm(root, { recursive: true, force: true }))

/** Opens the folder, and returns what an export needs to know about one of its photos. */
async function sourceOf(name: string) {
  const opened = await photos.openFolder(photoFolder)
  if (opened.status !== 'opened') throw new Error('Not opened')
  return photos.exportSource(opened.photos.find(({ fileName }) => fileName === name)?.id ?? '')
}

/** Exports a photo. An `ExportFolder` is one export, and a path starts a new one. */
async function save(
  folder: string | ExportFolder,
  options: Partial<ExportOptions> = {},
  { name = 'IMG_1.ARW', place = { index: 0, count: 1 }, light = 0 } = {}
) {
  const all = { ...DEFAULT_EXPORT, ...options }
  const picture = all.format === 'jpeg' ? { ...JPEG, bytes: jpegOf(light) } : PIXELS
  const into = typeof folder === 'string' ? new ExportFolder(folder) : folder
  return into.save(await sourceOf(name), picture, all, place, (path) => photos.isOpen(path))
}

/** A JPEG that ends with a number, to know which one it is. */
function jpegOf(light: number): Uint8Array {
  const bytes = fakeJpeg(24)
  bytes[18] = light
  return bytes
}

/** Which picture an exported file is. */
const lightOf = async (fileName: string) => (await readFile(join(target, fileName))).at(-6)

describe('ExportFolder', () => {
  it('writes a JPEG or a TIFF named after the photo, and leaves nothing else behind', async () => {
    expect(await save(target)).toEqual({ status: 'saved', fileName: 'IMG_1.jpg' })
    expect(await save(target, { format: 'tiff' })).toEqual({
      status: 'saved',
      fileName: 'IMG_1.tif'
    })
    expect(await readdir(target)).toEqual(['IMG_1.jpg', 'IMG_1.tif'])
    const tiff = await readFile(join(target, 'IMG_1.tif'))
    expect(tiff.subarray(-PIXELS.bytes.length).every((value) => value === 7)).toBe(true)
  })

  it('leaves out the location, unless it was chosen', async () => {
    const hasLocation = async (options: Partial<ExportOptions>) => {
      await save(target, { ...options, existing: 'replace' })
      const file = new Uint8Array(await readFile(join(target, 'IMG_1.jpg')))
      return (await readPhoto(sourceFromBytes(file))).info.hasLocation
    }
    expect(await hasLocation({})).toBe(false)
    expect(await hasLocation({ includeLocation: true })).toBe(true)
    expect(await hasLocation({ includeLocation: true, metadata: 'copyright' })).toBe(false)
  })

  it('adds a number, skips or replaces, as the user chose', async () => {
    await writeFile(join(target, 'IMG_1.jpg'), 'old')
    expect(await save(target, { existing: 'skip' })).toEqual({ status: 'skipped' })
    expect(await save(target)).toMatchObject({ fileName: 'IMG_1-2.jpg' })
    expect(await save(target)).toMatchObject({ fileName: 'IMG_1-3.jpg' })
    expect(await readFile(join(target, 'IMG_1.jpg'), 'utf8')).toBe('old')
    expect(await save(target, { existing: 'replace' })).toMatchObject({ fileName: 'IMG_1.jpg' })
    expect(await readFile(join(target, 'IMG_1.jpg'), 'utf8')).not.toBe('old')
  })

  it('never replaces a photo of the open folder, even if replacing was chosen', async () => {
    // Windows and macOS see "IMG_1.jpg" and "IMG_1.JPG" as the same file.
    const isSame = await readFile(join(photoFolder, 'IMG_1.jpg')).then(
      () => true,
      () => false
    )
    const result = await save(photoFolder, { existing: 'replace' })
    if (isSame) expect(result).toMatchObject({ fileName: 'IMG_1-2.jpg' })
    expect(await readFile(join(photoFolder, 'IMG_1.JPG'), 'utf8')).toBe('the photo of the camera')
  })

  it('exports JPEG photos with the same rules for metadata', async () => {
    const gps = { 2: rational([10, 1], [20, 1], [30, 1]), 4: rational([106, 1], [1, 1], [0, 1]) }
    const exif = buildTiff({
      tags: { 0x10f: 'SONY', 0x112: short(6), 0x10e: 'Old' },
      exif: { 0x9003: '2026:12:27 14:23:17', 0xa431: 'serial 12345' },
      gps
    })
    const xmp =
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="10,20.5N"><dc:description><rdf:Alt><rdf:li xml:lang="x-default">Giáng sinh</rdf:li></rdf:Alt></dc:description></rdf:Description></rdf:RDF></x:xmpmeta>'
    await writeFile(join(photoFolder, 'phone.jpg'), addToJpeg(fakeJpeg(), { exif, xmp }))
    const options = { namePattern: '{name}_{date}', existing: 'replace' } as const
    const infoOf = async (more: Partial<ExportOptions>) => {
      const result = await save(target, { ...options, ...more }, { name: 'phone.jpg' })
      expect(result).toEqual({ status: 'saved', fileName: 'phone_2026-12-27.jpg' })
      const file = await readFile(join(target, 'phone_2026-12-27.jpg'))
      for (const secret of ['serial', 'GPSLatitude']) expect(file.includes(secret)).toBe(false)
      return readPhoto(sourceFromBytes(new Uint8Array(file)))
    }
    const { info, orientation } = await infoOf({})
    expect(info).toMatchObject({ camera: 'SONY', caption: 'Giáng sinh', hasLocation: false })
    expect(orientation).toBe(1)
    expect((await infoOf({ includeLocation: true })).info.hasLocation).toBe(true)

    // A photo without any EXIF data.
    await writeFile(join(photoFolder, 'plain.jpg'), fakeJpeg())
    expect(await save(target, {}, { name: 'plain.jpg' })).toMatchObject({ status: 'saved' })
  })

  it('never loses a picture when photos of one export get the same name', async () => {
    const [first, second, third] = [1, 2, 3].map((light) => ({ light }))
    for (const existing of ['number', 'skip', 'replace'] as const) {
      const options = { existing, namePattern: 'Same' }
      const folder = new ExportFolder(target)
      const names = []
      for (const photo of [first, second, third]) names.push(await save(folder, options, photo))
      expect(names, existing).toEqual([
        { status: 'saved', fileName: 'Same.jpg' },
        { status: 'saved', fileName: 'Same-2.jpg' },
        { status: 'saved', fileName: 'Same-3.jpg' }
      ])
      expect(await Promise.all(['Same.jpg', 'Same-2.jpg', 'Same-3.jpg'].map(lightOf))).toEqual([1, 2, 3]) // prettier-ignore
      await rm(target, { recursive: true })
      await mkdir(target)
    }
  })

  it('replaces and skips only files from before this export', async () => {
    await save(target, { namePattern: 'same' }, { light: 1 })
    const replacing = new ExportFolder(target)
    // Windows sees "Same" and "same" as one name.
    const replace = { existing: 'replace', namePattern: 'Same' } as const
    await save(replacing, { ...replace, namePattern: 'same' }, { light: 2 })
    expect(await save(replacing, replace, { light: 3 })).toMatchObject({ fileName: 'Same-2.jpg' })
    expect([await lightOf('same.jpg'), await lightOf('Same-2.jpg')]).toEqual([2, 3])
    // The numbered file from before is not replaced either.
    const again = new ExportFolder(target)
    await save(again, { ...replace, namePattern: 'same' }, { light: 4 })
    expect(await save(again, replace, { light: 5 })).toMatchObject({ fileName: 'Same-3.jpg' })
    expect(await lightOf('Same-2.jpg')).toBe(3)

    const skip = { existing: 'skip', namePattern: 'same' } as const
    expect(await save(new ExportFolder(target), skip, { light: 6 })).toEqual({ status: 'skipped' })
    expect(await lightOf('same.jpg')).toBe(4)
  })

  it('replaces nothing if the file was opened as a photo in the meantime', async () => {
    await writeFile(join(target, 'IMG_1.jpg'), 'just opened')
    let checks = 0
    const isProtected = () => Promise.resolve(checks++ > 0)
    const options = { ...DEFAULT_EXPORT, existing: 'replace' } as const
    const place = { index: 0, count: 1 }
    const source = await sourceOf('IMG_1.ARW')
    expect(await new ExportFolder(target).save(source, JPEG, options, place, isProtected)).toEqual({
      status: 'saved',
      fileName: 'IMG_1-2.jpg'
    })
    expect(await readFile(join(target, 'IMG_1.jpg'), 'utf8')).toBe('just opened')
  })

  it('stays in its folder, whatever the pattern is', async () => {
    const result = await save(target, { namePattern: '..\\../{folder}/{name}' })
    expect(result).toEqual({ status: 'saved', fileName: '_.._photos_IMG_1.jpg' })
    expect(await save(target, { namePattern: 'CON' })).toMatchObject({ fileName: '_CON.jpg' })
    expect((await readdir(root)).sort()).toEqual(['photos', 'target'])
  })

  it('reports a folder that cannot be written to', async () => {
    const missing = join(root, 'missing')
    expect(await save(missing)).toEqual({ status: 'failed', error: 'unwritable' })
  })
})

describe('exportName', () => {
  const PATTERN = '{folder}_{date}_{time}_{n}'
  const nameOf = async (options: Partial<ExportOptions>, place: ExportPlace) =>
    exportName(await sourceOf('IMG_1.ARW'), { ...DEFAULT_EXPORT, ...options }, place)

  it('uses the capture time, or else the time of the file', async () => {
    const path = join(photoFolder, 'IMG_1.ARW')
    await utimes(path, new Date(2025, 0, 2, 3, 4, 5), new Date(2025, 0, 2, 3, 4, 5))
    const place = { index: 0, count: 1 }
    expect(await nameOf({ namePattern: PATTERN }, place)).toBe('photos_2025-01-02_030405_001.jpg')
    const exif = { 0x9003: '2026:12:27 14:23:17' }
    const options = { width: 60, height: 40, light: () => [0, 0, 0] as const, preview: fakeJpeg() }
    await writeFile(path, buildRaw({ ...options, exif }))
    expect(await nameOf({ namePattern: PATTERN }, place)).toBe('photos_2026-12-27_142317_001.jpg')
  })

  it('counts from the first number to the last photo', async () => {
    const options = { namePattern: '{n}', firstNumber: 998, format: 'tiff' } as const
    expect(await nameOf(options, { index: 0, count: 2 })).toBe('998.tif')
    expect(await nameOf(options, { index: 0, count: 3 })).toBe('0998.tif')
    expect(await nameOf(options, { index: 2, count: 3 })).toBe('1000.tif')
  })
})

describe('checks of what the page sends', () => {
  it('accept only complete pictures', () => {
    const tiff = { ...DEFAULT_EXPORT, format: 'tiff' } as const
    expect(checkPicture(JPEG, DEFAULT_EXPORT)).toEqual(JPEG)
    expect(checkPicture(PIXELS, tiff)).toEqual(PIXELS)
    const wrong: [unknown, ExportOptions][] = [
      [undefined, DEFAULT_EXPORT],
      [{}, DEFAULT_EXPORT],
      [PIXELS, DEFAULT_EXPORT],
      [{ ...PIXELS, height: 41 }, tiff],
      [{ ...PIXELS, width: -60, height: -40 }, tiff],
      [{ ...JPEG, width: 1e9 }, DEFAULT_EXPORT]
    ]
    for (const [picture, options] of wrong) expect(() => checkPicture(picture, options)).toThrow()
  })

  it('accept only options and places that make sense', () => {
    expect(checkOptions(DEFAULT_EXPORT)).toEqual(DEFAULT_EXPORT)
    for (const wrong of [undefined, {}, { ...DEFAULT_EXPORT, namePattern: '{path}' }]) {
      expect(() => checkOptions(wrong)).toThrow()
    }
    expect(checkPlace({ index: 2, count: 3 })).toEqual({ index: 2, count: 3 })
    for (const [index, count] of [
      [3, 3],
      [-1, 3],
      [0, 0],
      [0.5, 3],
      [0, 1e9],
      ['0', 3],
      [0, NaN]
    ]) {
      // prettier-ignore
      expect(() => checkPlace({ index, count })).toThrow()
    }
    expect(() => checkPlace(undefined)).toThrow()
  })
})
