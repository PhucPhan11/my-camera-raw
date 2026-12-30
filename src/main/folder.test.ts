import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addToJpeg, buildTiff, fakeJpeg, short } from '../../tests/support/photo-files'
import { Photos } from './photos'

const PREVIEW = fakeJpeg(300 * 1024)
const SMALL = fakeJpeg(1000)
const LARGE = fakeJpeg(7 * 1024 * 1024)

let folder: string
const photos = new Photos()

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'folder-'))
  await mkdir(join(folder, 'empty'))
  await mkdir(join(folder, 'folder.arw'))
  const exif = { 0x9003: '2026:01:02 03:04:05' }
  const files: Record<string, Uint8Array | string> = {
    'a.ARW': buildTiff({ tags: { 0x112: short(6) }, exif, preview: PREVIEW }),
    'b.jpg': addToJpeg(LARGE, { exif: buildTiff({ thumbnail: SMALL }) }),
    'c.JPEG': fakeJpeg(),
    'damaged.arw': 'damaged',
    'a.xmp': '<x/>',
    '._a.ARW': 'not a photo',
    'other.png': 'not supported'
  }
  for (const [name, data] of Object.entries(files)) await writeFile(join(folder, name), data)
})

afterAll(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function openFolder(): Promise<Record<string, string>> {
  const result = await photos.openFolder(folder)
  if (result.status !== 'opened') throw new Error(result.error)
  return Object.fromEntries(result.photos.map(({ fileName, id }) => [fileName, id]))
}

describe('a folder', () => {
  it('lists only photos, and never a path', async () => {
    const ids = await openFolder()
    expect(Object.keys(ids).toSorted()).toEqual(['a.ARW', 'b.jpg', 'c.JPEG', 'damaged.arw'])
    expect(JSON.stringify(await photos.openFolder(folder))).not.toContain(JSON.stringify(tmpdir()))
  })

  it('reports folders that are empty or missing, and keeps the open one', async () => {
    const ids = await openFolder()
    expect(await photos.openFolder(join(folder, 'empty'))).toMatchObject({ error: 'no-photos' })
    expect(await photos.openFolder(join(folder, 'gone'))).toMatchObject({ error: 'unreadable' })
    expect((await photos.openById(ids['a.ARW'] ?? '')).status).toBe('opened')
  })

  it('opens photos by their ID, again and again', async () => {
    const ids = await openFolder()
    const id = ids['a.ARW'] ?? ''
    expect(await photos.openById(id)).toMatchObject({ file: { id, fileName: 'a.ARW' } })
    expect(await photos.openById(id)).toMatchObject({ file: { id } })
    expect(await photos.openById(ids['damaged.arw'] ?? '')).toMatchObject({
      status: 'error',
      error: 'invalid-photo'
    })
  })

  it('reads capture times, also when a photo is damaged or unknown', async () => {
    const ids = await openFolder()
    const asked = [ids['damaged.arw'] ?? '', ids['a.ARW'] ?? '', 'unknown']
    expect(await photos.summaries(asked)).toEqual([
      { id: asked[0], capturedAt: undefined },
      { id: asked[1], capturedAt: '2026-01-02 03:04:05' },
      { id: 'unknown', capturedAt: undefined }
    ])
  })

  it('gives the preview for a thumbnail, or the small one of a large JPEG', async () => {
    const ids = await openFolder()
    expect(await photos.thumbnail(ids['a.ARW'] ?? '')).toEqual({ jpeg: PREVIEW, orientation: 6 })
    expect((await photos.thumbnail(ids['b.jpg'] ?? '')).jpeg).toEqual(SMALL)
    await expect(photos.thumbnail(ids['damaged.arw'] ?? '')).rejects.toThrow()
  })

  it('forgets the photos of the folder that was open before', async () => {
    const before = await openFolder()
    await openFolder()
    expect(() => photos.openById(before['a.ARW'] ?? '')).toThrow('not open')
    await expect(photos.preview(before['a.ARW'] ?? '')).rejects.toThrow('not open')
  })
})
