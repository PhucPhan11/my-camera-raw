import { open } from 'node:fs/promises'
import { basename } from 'node:path'
import type { OpenXmpResult } from '../shared/api'
import { parseXmp } from '../shared/xmp/parse'

/** Sidecars are usually a few KB, but ones with detailed masks can reach several MB. */
export const MAX_XMP_BYTES = 50 * 1024 * 1024

export async function readXmpFile(
  path: string,
  maxBytes = MAX_XMP_BYTES
): Promise<Exclude<OpenXmpResult, { status: 'cancelled' }>> {
  const fileName = basename(path)

  let bytes: Buffer
  try {
    const file = await open(path, 'r')
    try {
      if ((await file.stat()).size > maxBytes) {
        return { status: 'error', fileName, error: 'too-large' }
      }
      bytes = await file.readFile()
    } finally {
      await file.close()
    }
  } catch {
    return { status: 'error', fileName, error: 'unreadable' }
  }

  let xml: string
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return { status: 'error', fileName, error: 'invalid-xml' }
  }

  const result = parseXmp(xml)
  return result.ok
    ? { status: 'opened', fileName, settings: result.settings }
    : { status: 'error', fileName, error: result.error }
}
