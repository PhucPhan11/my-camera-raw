import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { addToJpeg, buildTiff, fakeJpeg } from '../../tests/support/photo-files'
import { DEFAULT_LABELS } from '../shared/library/labels'
import { readLabels, writeLabels } from './labels'
import { Photos } from './photos'

const EXAMPLE = await readFile('example/PP_06598.xmp', 'utf8')
const RAW = buildTiff({ preview: fakeJpeg() })

let folder: string
let ids: Record<string, string>
let photos: Photos

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'rating-'))
  for (const name of ['a.arw', 'b.arw', 'bad.arw']) await writeFile(join(folder, name), RAW)
  await writeFile(join(folder, 'a.xmp'), EXAMPLE)
  await writeFile(join(folder, 'bad.xmp'), '<x')
  const rated = `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description
    xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:Rating="2" xmp:Label="Blue"/></rdf:RDF>`
  await writeFile(join(folder, 'c.jpg'), addToJpeg(fakeJpeg(), { xmp: rated }))
  await open()
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function open() {
  photos = new Photos()
  const result = await photos.openFolder(folder)
  if (result.status !== 'opened') throw new Error(result.error)
  ids = Object.fromEntries(result.photos.map(({ fileName, id }) => [fileName, id]))
}

const id = (name: string) => ids[name] ?? ''
const text = (name: string) => readFile(join(folder, name), 'utf8')

describe('Photos.rate', () => {
  it('saves ratings and labels, which are there after a restart', async () => {
    const results = await photos.rate([id('a.arw'), id('b.arw')], { rating: 4, label: 'Red' })
    expect(results.map(({ error }) => error)).toEqual([undefined, undefined])
    await open()
    expect(await photos.summaries([id('a.arw'), id('b.arw'), id('c.jpg')])).toMatchObject([
      { rating: 4, label: 'Red' },
      { rating: 4, label: 'Red' },
      { rating: 2, label: 'Blue' }
    ])
    // Nothing else changed in the file that had settings, and the new one has none.
    const changed = (await text('a.xmp')).replace(/\s+xmp:(Rating|Label)="[^"]*"/g, '')
    const withoutDate = (xmp: string) => xmp.replace(/MetadataDate="[^"]*"/, '')
    expect(withoutDate(changed)).toBe(withoutDate(EXAMPLE))
    expect(await text('b.xmp')).not.toContain('crs:Version')
  })

  it('changes one of the two, and removes a label', async () => {
    await photos.rate([id('b.arw')], { rating: 3, label: 'Red' })
    const [first] = await photos.rate([id('b.arw')], { label: null })
    expect(first?.summary).toMatchObject({ rating: 3, label: undefined })
    const [second] = await photos.rate([id('b.arw')], { rating: 0 })
    expect(second?.summary.rating).toBe(0)
  })

  it('writes nothing when nothing changes', async () => {
    await photos.rate([id('a.arw'), id('b.arw')], { rating: 0, label: null })
    expect((await readdir(folder)).filter((name) => /^[ab]\./.test(name))).toEqual([
      'a.arw',
      'a.xmp',
      'b.arw'
    ])
    expect(await text('a.xmp')).toBe(EXAMPLE)
  })

  it('explains what it cannot save, and saves the rest', async () => {
    const before = await readFile(join(folder, 'c.jpg'))
    const results = await photos.rate(Object.values(ids), { rating: 5 })
    const errors = Object.fromEntries(
      Object.keys(ids).map((name, index) => [name, results[index]?.error])
    )
    expect(errors).toEqual({
      'a.arw': undefined,
      'b.arw': undefined,
      'bad.arw': 'unsafe',
      'c.jpg': 'jpeg'
    })
    expect(await readFile(join(folder, 'c.jpg'))).toEqual(before)
    expect(await text('bad.xmp')).toBe('<x')
  })

  it('does not disturb the settings of the open photo', async () => {
    await photos.openById(id('a.arw'))
    await photos.rate([id('a.arw')], { rating: 1 })
    const result = await photos.save(id('a.arw'), { crs: { Tint: '-9' } }, false)
    expect(result.status).toBe('saved')
    expect(await text('a.xmp')).toMatch(
      /crs:Tint="-9"[^]*xmp:Rating="1"|xmp:Rating="1"[^]*crs:Tint="-9"/
    )

    // But a change by another program is still noticed afterwards.
    await writeFile(join(folder, 'a.xmp'), EXAMPLE)
    await photos.rate([id('a.arw')], { rating: 2 })
    expect(await photos.save(id('a.arw'), { crs: { Tint: '-8' } }, false)).toEqual({
      status: 'changed-outside'
    })
  })
})

describe('labels', () => {
  it('keeps changed labels, and falls back to the defaults', async () => {
    const path = join(folder, 'settings', 'labels.json')
    expect(await readLabels(path)).toEqual(DEFAULT_LABELS)
    const labels = DEFAULT_LABELS.with(0, { name: ' Khách chọn ', color: '#112233' })
    await writeLabels(path, labels)
    expect((await readLabels(path))[0]).toEqual({ name: 'Khách chọn', color: '#112233' })
    await writeFile(path, '[{"name":1}]')
    expect(await readLabels(path)).toEqual(DEFAULT_LABELS)
  })
})
