import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addToJpeg,
  buildRaw,
  buildTiff,
  fakeJpeg,
  long,
  short
} from '../../tests/support/photo-files'
import { Photos } from './photos'

const PREVIEW = fakeJpeg(300 * 1024)
const EXAMPLE_XMP = 'example/PP_06598.xmp'
const EXAMPLE_PHOTO = 'example/PP_06598.ARW'

let folder: string
const photos = new Photos()

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'photos-'))
  await writeFile(join(folder, 'a.ARW'), buildTiff({ tags: { 0x112: short(6) }, preview: PREVIEW }))
  await copyFile(EXAMPLE_XMP, join(folder, 'a.xmp'))
  await writeFile(join(folder, 'alone.arw'), buildTiff({ preview: PREVIEW }))
  await writeFile(join(folder, 'broken.arw'), buildTiff({ preview: PREVIEW }))
  await writeFile(join(folder, 'broken.xmp'), '<x')
  await writeFile(join(folder, 'rated.arw'), buildTiff({ preview: PREVIEW }))
  await writeFile(join(folder, 'rated.xmp'), '<rating/>')
})

afterAll(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function open(name: string) {
  const result = await photos.open(join(folder, name))
  if (result.status !== 'opened') throw new Error(`Not opened: ${result.error}`)
  return result.file
}

describe('Photos', () => {
  it('opens a RAW photo with the settings beside it', async () => {
    const file = await open('a.ARW')
    expect(file).toMatchObject({
      fileName: 'a.ARW',
      kind: 'raw',
      photo: { orientation: 6, size: { width: 30, height: 20 } },
      settings: { status: 'found', fileName: 'a.xmp' }
    })
    expect(file.settings.status === 'found' && file.settings.settings.length).toBe(86)
    // Larger than the part of the file that is read at once.
    expect(await photos.preview(file.id)).toEqual(PREVIEW)
  })

  it('opens a RAW photo without a sidecar, or with one that has no settings', async () => {
    expect((await open('alone.arw')).settings).toEqual({ status: 'none' })
    expect((await open('rated.arw')).settings).toEqual({ status: 'none' })
  })

  it('still opens the photo when its sidecar is damaged', async () => {
    expect((await open('broken.arw')).settings).toEqual({
      status: 'error',
      fileName: 'broken.xmp',
      error: 'invalid-xml'
    })
  })

  it('reads the settings of a JPEG from the file itself, not from a sidecar', async () => {
    const xmp = await readFile(EXAMPLE_XMP, 'utf8')
    await writeFile(join(folder, 'b.jpg'), addToJpeg(fakeJpeg(), { xmp }))
    await writeFile(join(folder, 'a.jpg'), fakeJpeg())
    expect(await open('b.jpg')).toMatchObject({ kind: 'jpeg', settings: { status: 'found' } })
    expect((await open('a.jpg')).settings).toEqual({ status: 'none' })
  })

  it('opens a sidecar by itself', async () => {
    const file = await open('a.xmp')
    expect(file).toMatchObject({ kind: 'xmp', settings: { status: 'found' } })
    await expect(photos.preview(file.id)).rejects.toThrow('not a photo')
  })

  it('takes the caption and a location from the sidecar as well', async () => {
    const xmp = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
      xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:exif="http://ns.adobe.com/exif/1.0/">
      <rdf:Description dc:description="New" exif:GPSLatitude="1,2N"/></rdf:RDF>`
    await writeFile(join(folder, 'c.arw'), buildTiff({ tags: { 0x10e: 'Old' }, preview: PREVIEW }))
    await writeFile(join(folder, 'c.xmp'), xmp)
    const file = await open('c.arw')
    expect(file.photo?.info).toEqual({ caption: 'New', hasLocation: true })
    expect(file.settings).toEqual({ status: 'none' })
  })

  it.each([
    ['rated.xmp', 'no-camera-raw-settings'],
    ['missing.arw', 'unreadable'],
    ['missing.xmp', 'unreadable'],
    ['broken.xmp', 'invalid-xml'],
    ['a.cr3', 'unsupported'],
    ['noise.arw', 'invalid-photo'],
    ['empty.jpg', 'invalid-photo']
  ])('explains why %s cannot be opened', async (fileName, error) => {
    await writeFile(join(folder, 'noise.arw'), 'not a photo at all')
    await writeFile(join(folder, 'empty.jpg'), '')
    expect(await photos.open(join(folder, fileName))).toEqual({ status: 'error', fileName, error })
  })

  it('gives previews only for the file that is open now', async () => {
    const first = await open('a.ARW')
    await open('alone.arw')
    await expect(photos.preview(first.id)).rejects.toThrow('not open')
    await expect(photos.preview(join(folder, 'a.ARW'))).rejects.toThrow('not open')
  })

  it('gives the whole file of a RAW photo, but only if its sensor data is complete', async () => {
    const options = { width: 60, height: 40, light: () => [0.5, 0.5, 0.5] as const }
    const crop = { 0xc61f: long(6, 4), 0xc620: long(48, 32) }
    const bytes = buildRaw({ ...options, preview: PREVIEW, sensorTags: crop })
    await writeFile(join(folder, 'full.arw'), bytes)
    const { id } = await open('full.arw')
    const raw = await photos.raw(id)
    expect(raw.crop).toEqual({ x: 6, y: 4, width: 48, height: 32 })
    expect(Buffer.compare(raw.bytes, bytes)).toBe(0)

    const missing = { 0x117: long(1_000_000) }
    const damaged = buildRaw({ ...options, preview: PREVIEW, sensorTags: missing })
    await writeFile(join(folder, 'missing.arw'), damaged)
    await expect(photos.raw((await open('missing.arw')).id)).rejects.toThrow('outside the file')
    await expect(photos.raw(id)).rejects.toThrow('not open')

    await writeFile(join(folder, 'photo.jpg'), PREVIEW)
    await expect(photos.raw((await open('photo.jpg')).id)).rejects.toThrow('not a RAW photo')
  })

  it('opens the example photo', async ({ skip }) => {
    const start = (await readFile(EXAMPLE_PHOTO)).subarray(0, 7).toString()
    if (start === 'version') skip('The example is a Git LFS pointer here')
    const result = await photos.open(EXAMPLE_PHOTO)
    if (result.status !== 'opened') throw new Error(result.error)
    expect(result.file).toMatchObject({
      kind: 'raw',
      photo: { orientation: 1, size: { width: 1616, height: 1080 } },
      settings: { status: 'found' }
    })
    expect((await photos.preview(result.file.id)).length).toBe(477746)
    // These are the values that ExifTool reports.
    expect(result.file.photo).toMatchObject({
      fileSize: 24948632,
      info: {
        camera: 'SONY ILCE-6400',
        lens: 'E PZ 18-105mm F4 G OSS',
        focalLength: 18,
        aperture: 4,
        exposureTime: 1 / 160,
        iso: 2500,
        capturedAt: '2026-12-27 14:23:17',
        size: { width: 6000, height: 4000 },
        hasLocation: false
      }
    })
  })
})
