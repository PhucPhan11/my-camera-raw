import { createHash } from 'node:crypto'
import { open, realpath } from 'node:fs/promises'
import type { SaveError, SettingsError } from '../shared/api'
import { readGlow } from '../shared/xmp/glow-names'
import { parseXmp, type XmpData } from '../shared/xmp/parse'
import { newSidecar, UnsafeChangeError, updateXmp, type XmpChanges } from '../shared/xmp/write'
import { backUpOnce, replaceFile, type Files } from './replace-file'

/** Sidecars are usually a few KB, but ones with detailed masks can reach several MB. */
export const MAX_XMP_BYTES = 50 * 1024 * 1024

export type SettingsResult =
  ({ ok: true } & XmpData) | { ok: false; error: SettingsError | 'missing' }

/** Identifies the content of a file, to notice when another program changes it. */
export type FileVersion = string

/** The version of a file that does not exist. */
const MISSING: FileVersion = 'missing'

export interface XmpFile {
  version: FileVersion
  result: SettingsResult
}

export type SaveXmpResult =
  | { status: 'saved'; file: XmpFile }
  | { status: 'changed-outside' }
  | { status: 'failed'; error: SaveError }

export async function readXmpFile(path: string, maxBytes = MAX_XMP_BYTES): Promise<XmpFile> {
  const read = await readBytes(path, maxBytes)
  return 'bytes' in read
    ? { version: versionOf(read.bytes), result: parseXmpBytes(read.bytes) }
    : { version: read.error, result: { ok: false, error: read.error } }
}

export function parseXmpBytes(bytes: Uint8Array): SettingsResult {
  const text = decode(bytes)
  const result = text === undefined ? undefined : parseXmp(text)
  if (!result?.ok) return { ok: false, error: 'invalid-xml' }
  return { ...result, settings: readGlow(result.settings) }
}

/**
 * Changes properties of an XMP file. `expected` is the version that the changes were made on. If
 * the file is a different one by now, nothing is saved, unless `mergeOutsideChanges` is set: then
 * the changes are applied to the new version, and what the other program changed is kept.
 *
 * A file that does not exist yet is created, but only for a photo, so `photoExtension` is needed.
 */
export async function saveXmpFile(
  path: string,
  changes: XmpChanges,
  {
    expected,
    mergeOutsideChanges = false,
    photoExtension,
    now = new Date(),
    files
  }: {
    expected: FileVersion
    mergeOutsideChanges?: boolean
    photoExtension?: string
    now?: Date
    files?: Files
  }
): Promise<SaveXmpResult> {
  const failed = (error: SaveError): SaveXmpResult => ({ status: 'failed', error })

  const read = await readBytes(path, MAX_XMP_BYTES)
  const isNew = !('bytes' in read) && read.error === 'missing'
  if (!('bytes' in read) && !isNew) return failed('unreadable')
  if (isNew && (expected !== MISSING || photoExtension === undefined)) return failed('missing')

  const version = 'bytes' in read ? versionOf(read.bytes) : MISSING
  if (version !== expected && !mergeOutsideChanges) return { status: 'changed-outside' }

  try {
    const before = 'bytes' in read ? decode(read.bytes) : newSidecar(photoExtension ?? '', now)
    if (before === undefined) return failed('unsafe')
    const after = updateXmp(before, changes, now)
    if (!isNew && after === before) return { status: 'saved', file: await readXmpFile(path) }

    // A link stays a link: the file that it points to is replaced.
    const target = isNew ? path : await realpath(path)
    if (!isNew) await backUpOnce(target, files)
    const isUnchanged = async () => (await readXmpFile(path)).version === version
    const isReplaced = await replaceFile(target, after, isUnchanged, files)
    return isReplaced
      ? { status: 'saved', file: await readXmpFile(path) }
      : { status: 'changed-outside' }
  } catch (error) {
    return failed(error instanceof UnsafeChangeError ? 'unsafe' : 'unwritable')
  }
}

async function readBytes(
  path: string,
  maxBytes: number
): Promise<{ bytes: Uint8Array } | { error: 'missing' | 'too-large' | 'unreadable' }> {
  try {
    const file = await open(path, 'r')
    try {
      if ((await file.stat()).size > maxBytes) return { error: 'too-large' }
      return { bytes: await file.readFile() }
    } finally {
      await file.close()
    }
  } catch (error) {
    const isMissing = (error as NodeJS.ErrnoException).code === 'ENOENT'
    return { error: isMissing ? 'missing' : 'unreadable' }
  }
}

/** Keeps a byte order mark, so that it is still there after saving. */
function decode(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return undefined
  }
}

const versionOf = (bytes: Uint8Array): FileVersion =>
  createHash('sha256').update(bytes).digest('hex')
