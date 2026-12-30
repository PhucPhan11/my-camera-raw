import { open } from 'node:fs/promises'
import type { SettingsError } from '../shared/api'
import { parseXmp } from '../shared/xmp/parse'
import type { Setting } from '../shared/xmp/values'

/** Sidecars are usually a few KB, but ones with detailed masks can reach several MB. */
export const MAX_XMP_BYTES = 50 * 1024 * 1024

export type SettingsResult =
  { ok: true; settings: Setting[] } | { ok: false; error: SettingsError | 'missing' }

export async function readXmpFile(path: string, maxBytes = MAX_XMP_BYTES): Promise<SettingsResult> {
  let bytes: Uint8Array
  try {
    const file = await open(path, 'r')
    try {
      if ((await file.stat()).size > maxBytes) return { ok: false, error: 'too-large' }
      bytes = await file.readFile()
    } finally {
      await file.close()
    }
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    return { ok: false, error: isMissing ? 'missing' : 'unreadable' }
  }
  return parseXmpBytes(bytes)
}

export function parseXmpBytes(bytes: Uint8Array): SettingsResult {
  try {
    return parseXmp(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return { ok: false, error: 'invalid-xml' }
  }
}
