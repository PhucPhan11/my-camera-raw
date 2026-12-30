import { randomUUID } from 'node:crypto'
import * as nodeFs from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

/** The file functions used here. Tests replace some of them to see what happens on failures. */
export type Files = Pick<typeof nodeFs, 'access' | 'copyFile' | 'open' | 'rename' | 'rm' | 'stat'>

/** Virus scanners and sync tools can hold a file for a moment, which fails on Windows. */
const BUSY = new Set(['EACCES', 'EBUSY', 'EPERM'])
const RETRY_DELAYS = [50, 100, 200, 400]

export const backupPath = (path: string): string => `${path}.bak`

/**
 * Replaces a file, or creates it. The data goes to a temporary file first, which then takes the
 * place of the old one in a single step. A crash leaves either the old file or the new one, never
 * a damaged one. `isStillExpected` runs right before that step, and can still stop it.
 */
export async function replaceFile(
  path: string,
  data: string | Uint8Array,
  isStillExpected: () => Promise<boolean>,
  files: Files = nodeFs
): Promise<boolean> {
  const temporary = join(dirname(path), `.${basename(path)}.${randomUUID()}.tmp`)
  const mode = await files.stat(path).then(
    (stats) => stats.mode,
    () => undefined
  )
  // Replacing a file ignores its write protection on some systems, so ask first.
  if (mode !== undefined) await files.access(path, nodeFs.constants.W_OK)

  try {
    const file = await files.open(temporary, 'wx', mode)
    try {
      await file.writeFile(data, 'utf8')
      await file.sync()
    } finally {
      await file.close()
    }
    if (!(await isStillExpected())) return false
    await renameWithRetries(temporary, path, files)
    return true
  } finally {
    // After a successful rename there is nothing left to remove.
    await files.rm(temporary, { force: true }).catch(() => undefined)
  }
}

/** Copies a file to `<name>.bak`, unless that exists: the first backup is the original. */
export async function backUpOnce(path: string, files: Files = nodeFs): Promise<void> {
  try {
    await files.copyFile(path, backupPath(path), nodeFs.constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
}

async function renameWithRetries(from: string, to: string, files: Files): Promise<void> {
  for (const delay of RETRY_DELAYS) {
    try {
      return await files.rename(from, to)
    } catch (error) {
      if (!BUSY.has((error as NodeJS.ErrnoException).code ?? '')) throw error
      await wait(delay)
    }
  }
  await files.rename(from, to)
}
