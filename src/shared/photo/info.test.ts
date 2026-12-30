import { describe, expect, it } from 'vitest'
import {
  addToJpeg,
  buildTiff,
  fakeJpeg,
  long,
  rational,
  short,
  type TiffOptions
} from '../../../tests/support/photo-files'
import { formatAperture, formatExposureTime, formatFileSize, formatFocalLength } from './format'
import { readPhoto } from './read'
import { sourceFromBytes } from './source'

const infoOf = async (options: TiffOptions) =>
  (await readPhoto(sourceFromBytes(buildTiff({ preview: fakeJpeg(), ...options })))).info

const EXIF = {
  0x829a: rational([1, 160]),
  0x829d: rational([28, 10]),
  0x8827: short(2500),
  0x9003: '2026:12:27 14:23:17',
  0x920a: rational([180, 10]),
  0xa002: long(6000),
  0xa003: long(4000),
  0xa434: 'E PZ 18-105mm F4 G OSS'
}

describe('readInfo', () => {
  it.each([false, true])('reads all values (big endian: %s)', async (bigEndian) => {
    const tags = { 0x10e: 'A caption', 0x10f: 'SONY', 0x110: 'ILCE-6400', 0x8298: 'Someone' }
    expect(await infoOf({ bigEndian, tags, exif: EXIF })).toEqual({
      camera: 'SONY ILCE-6400',
      lens: 'E PZ 18-105mm F4 G OSS',
      focalLength: 18,
      aperture: 2.8,
      exposureTime: 1 / 160,
      iso: 2500,
      capturedAt: '2026-12-27 14:23:17',
      size: { width: 6000, height: 4000 },
      copyright: 'Someone',
      caption: 'A caption',
      hasLocation: false
    })
  })

  it('leaves out values that are missing, blank or impossible', async () => {
    const info = await infoOf({
      tags: { 0x10e: '      ' },
      exif: { 0x829a: rational([0, 0]), 0x829d: rational([0, 1]), 0x9003: '0000:00:00 00:00:00' }
    })
    expect(Object.entries(info).filter(([, value]) => value !== undefined)).toEqual([
      ['hasLocation', false]
    ])
  })

  it('does not repeat the maker in the camera name', async () => {
    const tags = { 0x10f: 'NIKON CORPORATION', 0x110: 'NIKON Z 6' }
    expect((await infoOf({ tags })).camera).toBe('NIKON Z 6')
  })

  it('reads high ISO values from the other tag', async () => {
    const info = await infoOf({ exif: { 0x8827: short(65535), 0x8832: long(102400) } })
    expect(info.iso).toBe(102400)
  })

  it('says that there is a location, without reading it', async () => {
    const coordinates = rational([10, 1], [20, 1], [30, 1])
    const info = await infoOf({ gps: { 1: 'N', 2: coordinates, 3: 'E', 4: coordinates } })
    expect(info.hasLocation).toBe(true)
    expect(JSON.stringify(info)).not.toMatch(/10|20|30/)
    expect((await infoOf({ gps: { 0: long(1) } })).hasLocation).toBe(false)
  })

  it('still shows the photo when only the info is damaged', async () => {
    const file = buildTiff({ tags: { 0x8769: long(0x7fffffff) }, preview: fakeJpeg() })
    expect((await readPhoto(sourceFromBytes(file))).info).toEqual({ hasLocation: false })
  })

  it('uses the real size of a JPEG, not an outdated one from its EXIF data', async () => {
    const jpeg = addToJpeg(fakeJpeg(), { exif: buildTiff({ exif: EXIF }) })
    const { info } = await readPhoto(sourceFromBytes(jpeg))
    expect(info).toMatchObject({ iso: 2500, size: { width: 30, height: 20 } })
  })
})

describe('formats', () => {
  it.each([
    [1 / 160, '1/160 s'],
    [1 / 8000, '1/8000 s'],
    [0.25, '1/4 s'],
    [0.5, '0.5 s'],
    [1, '1 s'],
    [2.5, '2.5 s'],
    [30, '30 s']
  ])('writes the exposure time %f as %s', (seconds, text) => {
    expect(formatExposureTime(seconds)).toBe(text)
  })

  it('writes the other values', () => {
    expect(formatAperture(4)).toBe('f/4')
    expect(formatAperture(2.8)).toBe('f/2.8')
    expect(formatFocalLength(18)).toBe('18 mm')
    expect(formatFileSize(999)).toBe('999 bytes')
    expect(formatFileSize(3363)).toBe('3 KB')
    expect(formatFileSize(24948632)).toBe('24.9 MB')
  })
})
