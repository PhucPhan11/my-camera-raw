import { describe, expect, it } from 'vitest'
import { addToJpeg, buildTiff, fakeJpeg, rational, short } from '../../../tests/support/photo-files'
import { readInfo } from '../photo/info'
import { readPhoto } from '../photo/read'
import { sourceFromBytes } from '../photo/source'
import { Tiff } from '../photo/tiff'
import { iccProfile } from './icc'
import { finishJpeg } from './jpeg'
import { readExportMetadata, readExportMetadataOfJpeg } from './metadata'
import { DEFAULT_EXPORT, exportSize, isExportOptions, type ExportOptions } from './options'
import { BYTES_PER_PIXEL, tiffStart } from './tiff'

const GPS = { 1: 'N', 2: rational([10, 1], [20, 1], [30, 1]), 3: 'E', 4: rational([106, 1], [1, 1], [0, 1]) } // prettier-ignore
const CAMERA_NOTES = 'secret notes of the camera'

const photo = (bigEndian = false) =>
  buildTiff({
    bigEndian,
    tags: { 0x10e: 'Old', 0x10f: 'SONY', 0x110: 'ILCE-6400', 0x112: short(6), 0x13b: 'Ann', 0x8298: '© Ann' }, // prettier-ignore
    exif: {
      0x829a: rational([1, 160]),
      0x829d: rational([4, 1]),
      0x8827: short(2500),
      0x9003: '2026:12:27 14:23:17',
      0x927c: CAMERA_NOTES,
      0xa431: 'serial 12345',
      0xa434: 'E 18-105mm'
    },
    gps: GPS,
    preview: fakeJpeg()
  })

const size = { width: 600, height: 400 }
const read = (options: Partial<ExportOptions> = {}, source = photo(), caption?: string) =>
  readExportMetadata(sourceFromBytes(source), { ...DEFAULT_EXPORT, ...options }, { size, caption })

async function infoOf(file: Uint8Array) {
  const tiff = await Tiff.open(sourceFromBytes(file))
  const [main] = await tiff.directories()
  if (!main) throw new Error('No directory')
  return { tiff, main, info: await readInfo(tiff, main) }
}

const contains = (file: Uint8Array, text: string) =>
  Buffer.from(file).includes(Buffer.from(text, 'utf8'))

describe('metadata', () => {
  const start = async (options: Partial<ExportOptions> = {}, source = photo(), caption?: string) =>
    tiffStart(size, {
      profile: iccProfile('srgb'),
      metadata: await read(options, source, caption)
    })

  it('keeps what is useful, but no location, serial numbers or camera notes by default', async () => {
    for (const bigEndian of [false, true]) {
      const file = await start({}, photo(bigEndian))
      const { tiff, main, info } = await infoOf(file)
      expect(info).toMatchObject({
        camera: 'SONY ILCE-6400',
        lens: 'E 18-105mm',
        aperture: 4,
        exposureTime: 1 / 160,
        iso: 2500,
        capturedAt: '2026-12-27 14:23:17',
        copyright: '© Ann',
        caption: 'Old',
        size,
        hasLocation: false
      })
      expect(main.has(0x8825)).toBe(false)
      expect(contains(file, CAMERA_NOTES)).toBe(false)
      expect(contains(file, 'serial')).toBe(false)
      // The picture is upright, so it must not be turned again.
      expect(await tiff.number(main, 0x112)).toBe(1)
    }
  })

  it('leaves out texts that the camera filled with spaces', async () => {
    const blank = buildTiff({ tags: { 0x10e: '      ', 0x8298: '', 0x10f: 'SONY' } })
    const { main } = await read({}, blank)
    expect([main.has(0x10e), main.has(0x8298), main.has(0x10f)]).toEqual([false, false, true])
  })

  it('includes the location only if that was chosen', async () => {
    for (const bigEndian of [false, true]) {
      const { tiff, main, info } = await infoOf(
        await start({ includeLocation: true }, photo(bigEndian))
      )
      expect(info.hasLocation).toBe(true)
      const [gps = new Map()] = await tiff.subdirectories(main, 0x8825)
      expect(await tiff.numbers(gps, 2)).toEqual([10, 20, 30])
      expect(await tiff.text(gps, 1)).toBe('N')
    }
  })

  it('never includes the location with less metadata', async () => {
    for (const metadata of ['copyright', 'none'] as const) {
      const result = await read({ metadata, includeLocation: true })
      expect(result.gps).toBeUndefined()
      expect(result.exif).toBeUndefined()
      expect([...result.main.keys()]).toEqual(metadata === 'none' ? [] : [0x13b, 0x8298])
    }
  })

  it('is the same for the EXIF data of a JPEG photo, and works without it', async () => {
    const readJpeg = (exif: Uint8Array | undefined, options: Partial<ExportOptions> = {}) => {
      const source = exif && sourceFromBytes(exif)
      return readExportMetadataOfJpeg(source, { ...DEFAULT_EXPORT, ...options }, { size })
    }
    for (const options of [{}, { includeLocation: true }, { metadata: 'copyright' }] as const) {
      expect(await readJpeg(photo(), options)).toEqual(await read(options))
    }
    const broken = photo().slice(0, 30)
    for (const exif of [undefined, new Uint8Array(), new Uint8Array(50), broken]) {
      const { main, exif: rest, gps } = await readJpeg(exif, { includeLocation: true })
      expect([...main.keys()].sort()).toEqual([0x112, 0x131, 0x213])
      expect(rest?.size).toBeGreaterThan(0)
      expect(gps).toBeUndefined()
      expect((await readJpeg(exif, { metadata: 'copyright' })).main.size).toBe(0)
    }
    // Damaged RAW photos are reported, because nothing else can be read from them either.
    await expect(read({}, broken)).rejects.toThrow()
  })

  it('uses the caption of the settings file', async () => {
    const { info } = await infoOf(await start({}, photo(), 'Giáng sinh 2026'))
    expect(info.caption).toBe('Giáng sinh 2026')
  })
})

describe('TIFF', () => {
  it('describes strips that cover all pixels', async () => {
    const start = tiffStart(size, { profile: iccProfile('srgb'), metadata: { main: new Map() } })
    const { tiff, main } = await infoOf(start)
    const offsets = await tiff.numbers(main, 0x111)
    const lengths = await tiff.numbers(main, 0x117)
    expect(offsets[0]).toBe(start.length)
    let end = start.length
    offsets.forEach((offset, index) => {
      expect(offset).toBe(end)
      end += lengths[index] ?? 0
    })
    expect(end - start.length).toBe(size.width * size.height * BYTES_PER_PIXEL)
    expect(await tiff.numbers(main, 0x102)).toEqual([16, 16, 16])
  })
})

describe('JPEG', () => {
  it('replaces metadata and the profile of the browser', async () => {
    const old = buildTiff({ gps: GPS, tags: { 0x10f: 'BROWSER' } })
    const jpeg = addToJpeg(fakeJpeg(), { exif: old })
    const profile = iccProfile('display-p3')
    const file = finishJpeg(jpeg, { profile, metadata: await read() })
    expect(contains(file, 'BROWSER')).toBe(false)
    const { info } = await readPhoto(sourceFromBytes(file))
    expect(info).toMatchObject({ camera: 'SONY ILCE-6400', hasLocation: false })
    expect(contains(file, 'ICC_PROFILE')).toBe(true)

    const plain = finishJpeg(jpeg, { profile, metadata: await read({ metadata: 'none' }) })
    expect(contains(plain, 'Exif')).toBe(false)
    expect(contains(plain, 'ICC_PROFILE')).toBe(true)
  })

  it('rejects something that is not a JPEG', () => {
    const parts = { profile: iccProfile('srgb'), metadata: { main: new Map() } }
    expect(() => finishJpeg(new Uint8Array(100), parts)).toThrow('Not a JPEG')
  })
})

describe('color profile', () => {
  it('has primaries that add up to its white', () => {
    for (const colorSpace of ['srgb', 'display-p3'] as const) {
      const profile = iccProfile(colorSpace)
      const view = new DataView(profile.buffer)
      expect(view.getUint32(0)).toBe(profile.length)
      const find = (signature: string) => {
        for (let index = 0; index < view.getUint32(128); index++) {
          const at = 132 + index * 12
          if (String.fromCharCode(...profile.subarray(at, at + 4)) === signature) {
            const place = view.getUint32(at + 4)
            expect(place % 4).toBe(0)
            return [8, 12, 16].map((offset) => view.getInt32(place + offset) / 65536)
          }
        }
        throw new Error(`No ${signature}`)
      }
      const [red, green, blue, white] = ['rXYZ', 'gXYZ', 'bXYZ', 'wtpt'].map(find)
      white?.forEach((value, index) => {
        const sum = (red?.[index] ?? 0) + (green?.[index] ?? 0) + (blue?.[index] ?? 0)
        expect(sum).toBeCloseTo(value, 3)
      })
    }
  })
})

describe('options', () => {
  it('accepts only what the dialog offers', () => {
    expect(isExportOptions(DEFAULT_EXPORT)).toBe(true)
    expect(isExportOptions({ ...DEFAULT_EXPORT, longSide: 2048 })).toBe(true)
    const wrong = [
      undefined,
      null,
      'jpeg',
      {},
      { ...DEFAULT_EXPORT, format: 'exe' },
      { ...DEFAULT_EXPORT, quality: 0 },
      { ...DEFAULT_EXPORT, quality: 90.5 },
      { ...DEFAULT_EXPORT, longSide: 0 },
      { ...DEFAULT_EXPORT, longSide: NaN },
      { ...DEFAULT_EXPORT, colorSpace: '__proto__' },
      { ...DEFAULT_EXPORT, includeLocation: 'false' },
      { ...DEFAULT_EXPORT, existing: 'overwrite' },
      { ...DEFAULT_EXPORT, namePattern: undefined },
      { ...DEFAULT_EXPORT, namePattern: ' ' },
      { ...DEFAULT_EXPORT, namePattern: '{path}' },
      { ...DEFAULT_EXPORT, namePattern: ['{name}'] },
      { ...DEFAULT_EXPORT, firstNumber: -1 },
      { ...DEFAULT_EXPORT, firstNumber: 1.5 },
      { ...DEFAULT_EXPORT, firstNumber: 100000 },
      { ...DEFAULT_EXPORT, firstNumber: '1' }
    ]
    for (const value of wrong) expect(isExportOptions(value), JSON.stringify(value)).toBe(false)
  })

  it('makes photos smaller, but never larger', () => {
    expect(exportSize({ width: 6000, height: 4000 }, 2048)).toEqual({ width: 2048, height: 1365 })
    expect(exportSize({ width: 4000, height: 6000 }, 3000)).toEqual({ width: 2000, height: 3000 })
    expect(exportSize({ width: 800, height: 600 }, 2048)).toEqual({ width: 800, height: 600 })
    expect(exportSize({ width: 800, height: 600 }, undefined)).toEqual({ width: 800, height: 600 })
  })
})
