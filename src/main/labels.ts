import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { DEFAULT_LABELS, isLabelList, type Label } from '../shared/library/labels'
import { replaceFile } from './replace-file'

/** Reads the labels from the settings of this app. A missing or damaged file gives the defaults. */
export async function readLabels(path: string): Promise<Label[]> {
  try {
    const data: unknown = JSON.parse(await readFile(path, 'utf8'))
    if (isLabelList(data)) return data
  } catch {
    // The file does not exist until labels are changed for the first time.
  }
  return [...DEFAULT_LABELS]
}

export async function writeLabels(path: string, labels: readonly Label[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const list = labels.map(({ name, color }) => ({ name: name.trim(), color }))
  await replaceFile(path, `${JSON.stringify(list, null, 2)}\n`, () => Promise.resolve(true))
}
