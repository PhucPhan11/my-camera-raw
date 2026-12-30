import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildPng, type Color } from '../../tests/support/pictures'
import { checkLogo, MAX_LOGO_BYTES } from '../shared/export/logo'
import { Logos } from './logos'

const BUILT_IN = { name: 'Logo HT', path: 'src/main/logos/Logo HT.png' }

let root: string
let folder: string
let trashed: string[]
let logos: Logos

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'logos-'))
  folder = join(root, 'settings', 'logos')
  trashed = []
  logos = new Logos(folder, [BUILT_IN], async (path) => {
    trashed.push(path)
    await rm(path)
  })
})

afterEach(() => rm(root, { recursive: true, force: true }))

const RED: Color = [255, 0, 0, 255]
const BLUE: Color = [0, 0, 255, 128]

/** Writes a logo to a folder outside of the app. */
async function file(name: string, color: Color): Promise<string> {
  const path = join(root, name)
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(
    path,
    buildPng(4, 2, () => color)
  )
  return path
}

const names = async () => (await logos.list()).map(({ name }) => name)

describe('Logos', () => {
  it('has the one that comes with the app, which can be shown', async () => {
    expect(await logos.list()).toEqual([
      { id: 'built-in:Logo HT', name: 'Logo HT', isBuiltIn: true }
    ])
    expect(await checkLogo(await logos.read('built-in:Logo HT'))).toEqual({ format: 'png' })
  })

  it('keeps a copy that does not need the original', async () => {
    const path = await file('Youth.v2.png', RED)
    const bytes = new Uint8Array(await readFile(path))
    const result = await logos.add(path)
    await rm(path)
    const logo = { id: 'own:Youth.v2.png', name: 'Youth.v2', isBuiltIn: false }
    expect(result).toMatchObject({ status: 'added', id: logo.id, logos: [{}, logo] })
    expect(await logos.read(logo.id)).toEqual(bytes)
    // No temporary file is left.
    expect(await readdir(folder)).toEqual(['Youth.v2.png'])
  })

  it('does not add the same picture twice', async () => {
    await logos.add(await file('a.png', RED))
    expect(await logos.add(await file('b.png', RED))).toMatchObject({ id: 'own:a.png' })
    expect(await logos.add(BUILT_IN.path)).toMatchObject({ id: 'built-in:Logo HT' })
    expect(await names()).toEqual(['Logo HT', 'a'])
  })

  it('gives every logo its own name, and never replaces one', async () => {
    await logos.add(await file('one/logo.png', RED))
    const before = await readFile(join(folder, 'logo.png'))
    expect(await logos.add(await file('two/LOGO.png', BLUE))).toMatchObject({
      id: 'own:LOGO-2.png'
    })
    await logos.add(await file('three/logo HT.png', [0, 255, 0, 255]))
    expect(await names()).toEqual(['Logo HT', 'logo', 'logo HT-2', 'LOGO-2'])
    expect(await readFile(join(folder, 'logo.png'))).toEqual(before)
  })

  it('names the copy after its content, not after a wrong extension', async () => {
    expect(await logos.add(await file('logo.jpg', RED))).toMatchObject({ id: 'own:logo.png' })
    const long = await file(`${'x'.repeat(180)}.png`, BLUE)
    expect(await logos.add(long)).toMatchObject({ id: `own:${'x'.repeat(100)}.png` })
  })

  it('ignores other files in its folder', async () => {
    await logos.add(await file('logo.png', RED))
    await writeFile(join(folder, 'notes.txt'), 'x')
    await mkdir(join(folder, 'folder.png'))
    expect(await names()).toEqual(['Logo HT', 'logo'])
    expect(await logos.add(await file('folder.png', BLUE))).toMatchObject({
      id: 'own:folder-2.png'
    })
  })

  it('explains why a file cannot be added, and leaves nothing behind', async () => {
    const text = join(root, 'text.png')
    await writeFile(text, 'not a picture')
    const large = join(root, 'large.png')
    await writeFile(large, new Uint8Array(MAX_LOGO_BYTES + 1))
    const add = async (path: string) => {
      const result = await logos.add(path)
      return result.status === 'failed' && result.error
    }
    expect(await add(text)).toBe('not-a-picture')
    expect(await add(large)).toBe('too-large')
    expect(await add(join(root, 'missing.png'))).toBe('unreadable')
    // The folder cannot be made, because there is a file with its name.
    await writeFile(join(root, 'settings'), '')
    expect(await add(await file('logo.png', RED))).toBe('unwritable')
    expect(await names()).toEqual(['Logo HT'])
  })

  it('moves only its own copy to the recycle bin', async () => {
    const path = await file('logo.png', RED)
    await logos.add(path)
    await logos.remove('own:logo.png')
    expect(trashed).toEqual([join(folder, 'logo.png')])
    expect(await names()).toEqual(['Logo HT'])
    expect(await readFile(path)).toBeDefined()
    await expect(logos.remove('built-in:Logo HT')).rejects.toThrow('comes with the app')
    expect(trashed).toHaveLength(1)
  })

  it('never uses an ID from the page as a path', async () => {
    await logos.add(await file('logo.png', RED))
    await file('settings/secret.png', RED)
    const ids = ['own:../secret.png', 'own:..\\secret.png', 'own:', 'logo.png', join(root, 'x'), 5]
    for (const id of ids) {
      await expect(logos.read(id as string)).rejects.toThrow('no such logo')
      await expect(logos.remove(id as string)).rejects.toThrow('no such logo')
    }
    expect(trashed).toEqual([])
  })

  it('does not hand out a file that was damaged later', async () => {
    await logos.add(await file('logo.png', RED))
    await writeFile(join(folder, 'logo.png'), 'damaged')
    await expect(logos.read('own:logo.png')).rejects.toThrow('Not a logo')
  })
})
