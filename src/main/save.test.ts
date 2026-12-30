import * as nodeFs from 'node:fs/promises'
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildTiff, fakeJpeg } from '../../tests/support/photo-files'
import { Photos } from './photos'
import type { Files } from './replace-file'
import { readXmpFile, saveXmpFile } from './xmp-file'

const EXAMPLE = await readFile('example/PP_06598.xmp', 'utf8')
const TINT = { crs: { Tint: '-9' } }

let folder: string
let path: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'save-'))
  path = join(folder, 'photo.xmp')
  await writeFile(path, EXAMPLE)
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

const text = (file = path) => readFile(file, 'utf8')
const version = async () => (await readXmpFile(path)).version
const failure = (code: string) => Object.assign(new Error(code), { code })
const withFailure = (replaced: Partial<Files>): Files => ({ ...nodeFs, ...replaced })

describe('saveXmpFile', () => {
  it('saves a change and keeps the original as a backup', async () => {
    const result = await saveXmpFile(path, TINT, { expected: await version() })
    expect(result.status).toBe('saved')
    expect(await text()).toContain('crs:Tint="-9"')
    expect(await text(`${path}.bak`)).toBe(EXAMPLE)
    expect((await readdir(folder)).toSorted()).toEqual(['photo.xmp', 'photo.xmp.bak'])
  })

  it('keeps the first backup when saving again', async () => {
    await saveXmpFile(path, TINT, { expected: await version() })
    await saveXmpFile(path, { crs: { Tint: '+1' } }, { expected: await version() })
    expect(await text()).toContain('crs:Tint="+1"')
    expect(await text(`${path}.bak`)).toBe(EXAMPLE)
  })

  it('does not touch the file when there is nothing to save', async () => {
    const result = await saveXmpFile(path, { crs: {} }, { expected: await version() })
    expect(result.status).toBe('saved')
    expect(await text()).toBe(EXAMPLE)
    expect(await readdir(folder)).toEqual(['photo.xmp'])
  })

  it('notices changes by another program, and can keep both', async () => {
    const expected = await version()
    const outside = EXAMPLE.replace('crs:Dehaze="0"', 'crs:Dehaze="+33"')
    await writeFile(path, outside)
    expect(await saveXmpFile(path, TINT, { expected })).toEqual({ status: 'changed-outside' })
    expect(await text()).toBe(outside)

    const merged = await saveXmpFile(path, TINT, { expected, mergeOutsideChanges: true })
    expect(merged.status).toBe('saved')
    expect(await text()).toContain('crs:Dehaze="+33"')
    expect(await text()).toContain('crs:Tint="-9"')
  })

  it('notices a change at the very last moment', async () => {
    const files = withFailure({
      // Another program saves after the file was read, while the new one is being prepared.
      access: async () => writeFile(path, `${EXAMPLE}\n`)
    })
    expect(await saveXmpFile(path, TINT, { expected: await version(), files })).toEqual({
      status: 'changed-outside'
    })
    expect(await text()).toBe(`${EXAMPLE}\n`)
    expect(await readdir(folder)).not.toContainEqual(expect.stringContaining('.tmp'))
  })

  it.each<[string, Partial<Files>]>([
    ['the disk is full', { open: () => Promise.reject(failure('ENOSPC')) }],
    ['the backup cannot be made', { copyFile: () => Promise.reject(failure('ENOSPC')) }],
    ['the file cannot be replaced', { rename: () => Promise.reject(failure('EXDEV')) }],
    ['another program blocks the file', { rename: () => Promise.reject(failure('EPERM')) }]
  ])('leaves the original intact when %s', async (_case, replaced) => {
    const result = await saveXmpFile(path, TINT, {
      expected: await version(),
      files: withFailure(replaced)
    })
    expect(result).toEqual({ status: 'failed', error: 'unwritable' })
    expect(await text()).toBe(EXAMPLE)
    expect(await readdir(folder)).not.toContainEqual(expect.stringContaining('.tmp'))
  })

  it('leaves the original intact when writing stops halfway', async () => {
    const files = withFailure({
      open: async (...args) => {
        const file = await nodeFs.open(...args)
        file.writeFile = async () => {
          await file.write('<x:xmpmeta')
          throw failure('EIO')
        }
        return file
      }
    })
    const result = await saveXmpFile(path, TINT, { expected: await version(), files })
    expect(result).toEqual({ status: 'failed', error: 'unwritable' })
    expect(await text()).toBe(EXAMPLE)
    expect(await readdir(folder)).toEqual(['photo.xmp', 'photo.xmp.bak'])
  })

  it('tries again when a file is busy for a moment', async () => {
    let attempts = 0
    const files = withFailure({
      rename: (from, to) =>
        ++attempts < 3 ? Promise.reject(failure('EBUSY')) : nodeFs.rename(from, to)
    })
    const result = await saveXmpFile(path, TINT, { expected: await version(), files })
    expect(result.status).toBe('saved')
    expect(attempts).toBe(3)
  })

  it('respects write protection', async () => {
    await chmod(path, 0o444)
    const result = await saveXmpFile(path, TINT, { expected: await version() })
    await chmod(path, 0o644)
    expect(result).toEqual({ status: 'failed', error: 'unwritable' })
    expect(await text()).toBe(EXAMPLE)
  })

  it('refuses a file that it does not fully understand', async () => {
    await writeFile(path, `<!DOCTYPE a>${EXAMPLE}`)
    const result = await saveXmpFile(path, TINT, { expected: await version() })
    expect(result).toEqual({ status: 'failed', error: 'unsafe' })
    expect(await readdir(folder)).toEqual(['photo.xmp'])
  })

  it('does not bring back a deleted file', async () => {
    const expected = await version()
    await rm(path)
    expect(await saveXmpFile(path, TINT, { expected, photoExtension: 'arw' })).toEqual({
      status: 'failed',
      error: 'missing'
    })
    expect(await readdir(folder)).toEqual([])
  })
})

describe('Photos.save', () => {
  const photos = new Photos()
  const open = async (name: string) => {
    const result = await photos.open(join(folder, name))
    if (result.status !== 'opened') throw new Error(result.error)
    return result.file
  }

  it('creates a sidecar for a RAW photo that has none, and never writes the photo', async () => {
    const raw = buildTiff({ preview: fakeJpeg() })
    await writeFile(join(folder, 'new.ARW'), raw)
    const file = await open('new.ARW')
    expect(await photos.save(file.id, TINT, false)).toMatchObject({
      status: 'saved',
      settings: { status: 'found', fileName: 'new.xmp' }
    })
    expect(await text(join(folder, 'new.xmp'))).toContain('photoshop:SidecarForExtension="ARW"')
    expect(new Uint8Array(await readFile(join(folder, 'new.ARW')))).toEqual(raw)

    // The next save works on the file that the first one made.
    expect((await photos.save(file.id, { crs: { Tint: null } }, false)).status).toBe('saved')
    expect(await text(join(folder, 'new.xmp'))).not.toContain('Tint')
  })

  it('saves two quick changes one after the other', async () => {
    const { id } = await open('photo.xmp')
    const results = await Promise.all([
      photos.save(id, TINT, false),
      photos.save(id, { crs: { Dehaze: '+2' } }, false)
    ])
    expect(results.map(({ status }) => status)).toEqual(['saved', 'saved'])
    expect(await text()).toContain('crs:Tint="-9"')
    expect(await text()).toContain('crs:Dehaze="+2"')
  })

  it('never saves JPEG photos or files that are not open', async () => {
    await writeFile(join(folder, 'photo.jpg'), fakeJpeg())
    const { id } = await open('photo.jpg')
    await expect(photos.save(id, TINT, false)).rejects.toThrow('cannot be saved')
    await expect(photos.save('unknown', TINT, false)).rejects.toThrow('cannot be saved')
    expect(await text()).toBe(EXAMPLE)
  })
})
