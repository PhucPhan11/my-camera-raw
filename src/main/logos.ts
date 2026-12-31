import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { extname, join, parse } from 'node:path'
import type { AddLogoResult } from '../shared/api'
import { checkLogo, LOGO_EXTENSIONS, MAX_LOGO_BYTES, type Logo } from '../shared/export/logo'
import { replaceFile } from './replace-file'

/** After this many logos with the same name, something else is wrong. */
const MAX_NUMBER = 999

/** Leaves space for a number, and for the name of the temporary file while it is written. */
const MAX_NAME_LENGTH = 100

interface Entry extends Logo {
  path: string
}

/**
 * The logos for watermarks: those that come with the app, and copies of the ones that the user
 * chose. The page only knows their IDs. An ID is looked up in the list and never used as a path.
 */
export class Logos {
  constructor(
    private readonly folder: string,
    private readonly builtIn: readonly { name: string; path: string }[],
    /** Moves a file to the recycle bin. */
    private readonly trash: (path: string) => Promise<void>
  ) {}

  async list(): Promise<Logo[]> {
    return (await this.entries()).map(({ id, name, isBuiltIn }) => ({ id, name, isBuiltIn }))
  }

  async read(id: string): Promise<Uint8Array> {
    const bytes = await readLogo((await this.entryOf(id)).path)
    // Another program can have changed the file.
    if (!bytes || 'problem' in (await checkLogo(bytes))) throw new Error('Not a logo')
    return bytes
  }

  /** Copies a file into the list, so that it can still be used if the original is moved. */
  async add(path: string): Promise<Exclude<AddLogoResult, { status: 'cancelled' }>> {
    const failed = (error: Extract<AddLogoResult, { status: 'failed' }>['error']) =>
      ({ status: 'failed', error }) as const
    let bytes: Uint8Array | undefined
    try {
      bytes = await readLogo(path)
    } catch {
      return failed('unreadable')
    }
    if (!bytes) return failed('too-large')
    const checked = await checkLogo(bytes)
    if ('problem' in checked) return failed(checked.problem)

    const known = await this.entries()
    for (const entry of known) {
      const other = await readLogo(entry.path).catch(() => undefined)
      if (other && Buffer.compare(other, bytes) === 0) return this.added(entry.id)
    }
    const taken = new Set(known.map(({ name }) => name.toLowerCase()))
    const base = parse(path).name.slice(0, MAX_NAME_LENGTH)
    try {
      await mkdir(this.folder, { recursive: true })
      for (let number = 1; number <= MAX_NUMBER; number++) {
        const name = number === 1 ? base : `${base}-${number}`
        if (taken.has(name.toLowerCase())) continue
        const fileName = `${name}.${checked.format}`
        const target = join(this.folder, fileName)
        if (await replaceFile(target, bytes, () => isFree(target))) {
          return await this.added(ownId(fileName))
        }
      }
    } catch {
      // Reported below.
    }
    return failed('unwritable')
  }

  /** Moves the copy to the recycle bin, because the original can be gone. */
  async remove(id: string): Promise<void> {
    const { isBuiltIn, path } = await this.entryOf(id)
    if (isBuiltIn) throw new Error('This logo comes with the app')
    await this.trash(path)
  }

  private async added(id: string): Promise<Extract<AddLogoResult, { status: 'added' }>> {
    return { status: 'added', id, logos: await this.list() }
  }

  private async entryOf(id: string): Promise<Entry> {
    const entry = (await this.entries()).find((entry) => entry.id === id)
    if (!entry) throw new Error('There is no such logo')
    return entry
  }

  private async entries(): Promise<Entry[]> {
    const builtIn = this.builtIn.map(({ name, path }) => ({
      id: `built-in:${name}`,
      name,
      isBuiltIn: true,
      path
    }))
    // The folder does not exist until the first logo is added.
    const items = await readdir(this.folder, { withFileTypes: true }).catch(() => [])
    const own = items
      .filter((item) => item.isFile() && LOGO_EXTENSIONS.includes(extensionOf(item.name)))
      .map(({ name }) => ({
        id: ownId(name),
        name: parse(name).name,
        isBuiltIn: false,
        path: join(this.folder, name)
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    return [...builtIn, ...own]
  }
}

const ownId = (fileName: string): string => `own:${fileName}`

const extensionOf = (path: string): string => extname(path).slice(1).toLowerCase()

/** Returns nothing if the file is too large. */
async function readLogo(path: string): Promise<Uint8Array | undefined> {
  return (await stat(path)).size > MAX_LOGO_BYTES ? undefined : new Uint8Array(await readFile(path))
}

const isFree = (path: string): Promise<boolean> =>
  stat(path).then(
    () => false,
    (error: NodeJS.ErrnoException) => error.code === 'ENOENT'
  )
