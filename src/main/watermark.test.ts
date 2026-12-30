import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { DEFAULT_WATERMARK, type Watermark } from '../shared/export/watermark'
import { readWatermark, writeWatermark } from './watermark'

let root: string
let path: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'watermark-'))
  path = join(root, 'settings', 'watermark.json')
})

afterEach(() => rm(root, { recursive: true, force: true }))

const watermark: Watermark = {
  logo: { ...DEFAULT_WATERMARK.logo, isOn: true, id: 'own:logo.png', size: 30 },
  text: { ...DEFAULT_WATERMARK.text, isOn: true, value: '© Giáng sinh 2026', color: '#ff0000' }
}

it('is remembered', async () => {
  expect(await readWatermark(path)).toEqual(DEFAULT_WATERMARK)
  await writeWatermark(path, watermark)
  expect(await readWatermark(path)).toEqual(watermark)
  expect(await readdir(join(root, 'settings'))).toEqual(['watermark.json'])
})

it('is read from a damaged file as far as possible', async () => {
  await writeWatermark(path, watermark)
  const text = await readFile(path, 'utf8')
  await writeFile(path, text.replace('"size": 30', '"size": "large"'))
  expect(await readWatermark(path)).toEqual({ ...watermark, logo: { ...watermark.logo, size: 15 } })
  await writeFile(path, text.slice(0, 50))
  expect(await readWatermark(path)).toEqual(DEFAULT_WATERMARK)
})

it('saves nothing else that the page sends', async () => {
  await writeWatermark(path, { ...watermark, extra: 'x', logo: { ...watermark.logo, path: 'x' } })
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(watermark)
  await writeWatermark(path, 'nonsense')
  expect(await readWatermark(path)).toEqual(DEFAULT_WATERMARK)
})
