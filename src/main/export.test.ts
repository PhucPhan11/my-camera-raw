import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildRaw, fakeJpeg, rational } from '../../tests/support/photo-files'
import { DEFAULT_EXPORT, type ExportOptions } from '../shared/export/options'
import { readPhoto } from '../shared/photo/read'
import { sourceFromBytes } from '../shared/photo/source'
import { checkPicture, ExportFolder } from './export'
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

/** Exports the RAW photo of the open folder. */
async function save(folder: string, options: Partial<ExportOptions> = {}) {
  const opened = await photos.openFolder(photoFolder)
  if (opened.status !== 'opened') throw new Error('Not opened')
  const id = opened.photos.find(({ fileName }) => fileName === 'IMG_1.ARW')?.id ?? ''
  const all = { ...DEFAULT_EXPORT, ...options }
  const picture = all.format === 'jpeg' ? JPEG : PIXELS
  return new ExportFolder(folder).save(await photos.exportSource(id), picture, all, (path) =>
    photos.isOpen(path)
  )
}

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

  it('reports a folder that cannot be written to', async () => {
    const missing = join(root, 'missing')
    expect(await save(missing)).toEqual({ status: 'failed', error: 'unwritable' })
  })
})

describe('checkPicture', () => {
  it('accepts only complete pictures', () => {
    const tiff = { ...DEFAULT_EXPORT, format: 'tiff' }
    expect(checkPicture(JPEG, DEFAULT_EXPORT).picture).toEqual(JPEG)
    expect(checkPicture(PIXELS, tiff).picture).toEqual(PIXELS)
    const wrong = [
      [undefined, DEFAULT_EXPORT],
      [{}, DEFAULT_EXPORT],
      [PIXELS, DEFAULT_EXPORT],
      [{ ...PIXELS, height: 41 }, tiff],
      [{ ...PIXELS, width: -60, height: -40 }, tiff],
      [{ ...JPEG, width: 1e9 }, DEFAULT_EXPORT],
      [JPEG, {}]
    ]
    for (const [picture, options] of wrong) expect(() => checkPicture(picture, options)).toThrow()
  })
})
