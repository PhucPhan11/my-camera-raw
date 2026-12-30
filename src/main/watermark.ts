import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { toWatermark, type Watermark } from '../shared/export/watermark'
import { replaceFile } from './replace-file'

/** Reads the watermark from the settings of this app. What is missing or damaged gets its default. */
export async function readWatermark(path: string): Promise<Watermark> {
  try {
    return toWatermark(JSON.parse(await readFile(path, 'utf8')))
  } catch {
    // The file does not exist until a watermark is changed for the first time.
    return toWatermark(undefined)
  }
}

/** `data` comes from the page, so only what belongs to a watermark is saved. */
export async function writeWatermark(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const text = `${JSON.stringify(toWatermark(data), null, 2)}\n`
  await replaceFile(path, text, () => Promise.resolve(true))
}
