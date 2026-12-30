import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readXmpFile as readFileWithVersion } from './xmp-file'

const readXmpFile = async (path: string, maxBytes?: number) =>
  (await readFileWithVersion(path, maxBytes)).result

let folder: string

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'xmp-file-'))
})

afterAll(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function file(name: string, content: string | Uint8Array): Promise<string> {
  const path = join(folder, name)
  await writeFile(path, content)
  return path
}

describe('readXmpFile', () => {
  it('reads the example', async () => {
    const result = await readXmpFile('example/PP_06598.xmp')
    expect(result.ok && result.settings.length).toBe(86)
  })

  it('reports a missing file', async () => {
    const result = await readXmpFile(join(folder, 'missing.xmp'))
    expect(result).toEqual({ ok: false, error: 'missing' })
  })

  it('reports a folder', async () => {
    expect(await readXmpFile(folder)).toEqual({ ok: false, error: 'unreadable' })
  })

  it('reports a file over the size limit', async () => {
    const path = await file('big.xmp', 'x'.repeat(11))
    expect(await readXmpFile(path, 10)).toEqual({ ok: false, error: 'too-large' })
  })

  it('reports bytes that are not UTF-8', async () => {
    const path = await file('binary.xmp', new Uint8Array([0x3c, 0x61, 0xff, 0xfe, 0x3e]))
    expect(await readXmpFile(path)).toEqual({ ok: false, error: 'invalid-xml' })
  })

  it('reports broken XML', async () => {
    const path = await file('other.xmp', '<note>')
    expect(await readXmpFile(path)).toEqual({ ok: false, error: 'invalid-xml' })
  })
})
