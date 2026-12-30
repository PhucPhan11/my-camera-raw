import { describe, expect, it } from 'vitest'
import {
  addToJpeg,
  buildTiff,
  concat,
  fakeJpeg,
  long,
  short
} from '../../../tests/support/photo-files'
import { readPhoto, type ByteRange } from './read'
import { InvalidPhotoError, sourceFromBytes } from './source'

const read = (bytes: Uint8Array) => readPhoto(sourceFromBytes(bytes))
const cut = (bytes: Uint8Array, range: ByteRange | undefined) =>
  range && bytes.slice(range.offset, range.offset + range.length)

const PREVIEW = fakeJpeg(400)
const THUMBNAIL = fakeJpeg(40)

describe('RAW files', () => {
  it.each([false, true])('finds both previews and the orientation (big endian: %s)', async (be) => {
    const file = buildTiff({
      bigEndian: be,
      tags: { 0x112: short(6) },
      preview: PREVIEW,
      thumbnail: THUMBNAIL
    })
    const photo = await read(file)
    expect(photo).toMatchObject({
      format: 'raw',
      orientation: 6,
      previewSize: { width: 30, height: 20 }
    })
    expect(cut(file, photo.preview)).toEqual(PREVIEW)
    expect(cut(file, photo.thumbnail)).toEqual(THUMBNAIL)
  })

  it('works with a single preview', async () => {
    const photo = await read(buildTiff({ preview: PREVIEW }))
    expect(photo.preview.length).toBe(400)
    expect(photo.thumbnail).toBeUndefined()
  })

  it.each([0, 9, 65535])('shows a photo with the invalid orientation %i as stored', async (n) => {
    const photo = await read(buildTiff({ tags: { 0x112: short(n) }, preview: PREVIEW }))
    expect(photo.orientation).toBe(1)
  })

  it.each([
    ['empty', new Uint8Array()],
    ['too short', new Uint8Array([0x49, 0x49])],
    ['another format', new TextEncoder().encode('%PDF-1.7 not a photo')],
    ['no preview', buildTiff({ tags: { 0x112: short(1) } })],
    ['preview outside the file', buildTiff({ tags: { 0x201: long(9e6), 0x202: long(500) } })],
    ['preview that is not a JPEG', buildTiff({ preview: new Uint8Array(100) })]
  ])('rejects a file that is %s', async (_case, bytes) => {
    await expect(read(bytes)).rejects.toThrow(InvalidPhotoError)
  })

  it('never fails in an unexpected way when the file is cut off', async () => {
    const file = buildTiff({
      tags: { 0x10f: 'A long camera maker name' },
      preview: PREVIEW,
      thumbnail: THUMBNAIL
    })
    for (let length = 0; length < file.length; length++) {
      await read(file.subarray(0, length)).catch((error: unknown) => {
        expect(error).toBeInstanceOf(InvalidPhotoError)
      })
    }
  })

  it('does not loop forever when directories link to each other', async () => {
    const file = buildTiff({ preview: PREVIEW })
    const view = new DataView(file.buffer)
    const first = view.getUint32(4, true)
    view.setUint32(first + 2 + view.getUint16(first, true) * 12, first, true)
    expect((await read(file)).preview.length).toBe(400)
  })
})

describe('JPEG files', () => {
  it('uses the whole file as the preview', async () => {
    const photo = await read(fakeJpeg(50))
    expect(photo).toEqual({
      format: 'jpeg',
      orientation: 1,
      preview: { offset: 0, length: 50 },
      previewSize: { width: 30, height: 20 },
      info: { hasLocation: false, size: { width: 30, height: 20 } }
    })
  })

  it('reads the orientation, thumbnail and XMP', async () => {
    const exif = buildTiff({ tags: { 0x112: short(8) }, thumbnail: THUMBNAIL })
    const file = addToJpeg(fakeJpeg(), { exif, xmp: '<xmp/>' })
    const photo = await read(file)
    expect(photo.orientation).toBe(8)
    expect(cut(file, photo.thumbnail)).toEqual(THUMBNAIL)
    expect(new TextDecoder().decode(cut(file, photo.embeddedXmp))).toBe('<xmp/>')
    expect(cut(file, photo.exif)).toEqual(exif)
  })

  it('still shows a JPEG with damaged EXIF data', async () => {
    const file = addToJpeg(fakeJpeg(), { exif: new Uint8Array([1, 2, 3]) })
    expect(await read(file)).toMatchObject({ format: 'jpeg', orientation: 1 })
  })

  it('accepts fill bytes between segments', async () => {
    const file = concat(new Uint8Array([0xff, 0xd8, 0xff]), fakeJpeg().subarray(2))
    expect((await read(file)).format).toBe('jpeg')
  })

  it.each([
    ['cut off', new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x40, 0])],
    ['without image data', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2])],
    ['without a size', new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0, 0])],
    ['damaged', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 2, 0, 0, 0, 0])]
  ])('rejects a JPEG that is %s', async (_case, bytes) => {
    await expect(read(bytes)).rejects.toThrow(InvalidPhotoError)
  })
})
