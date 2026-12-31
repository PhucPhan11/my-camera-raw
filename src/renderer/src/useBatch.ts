import { useEffect, useRef, useState } from 'react'
import type { OpenedFile, SaveResult } from '../../shared/api'
import { changesBack, copyChanges, stillHas } from '../../shared/edit/copy'
import { EXPOSURE, matchExposure, missingCapture } from '../../shared/edit/match'
import type { SettingChanges } from '../../shared/edit/validate'
import type { Setting } from '../../shared/xmp/values'
import { readPhoto, type ExportTarget } from './useExport'

/** `copy` copies settings from one photo to others, and `match` makes them equally bright. */
export type BatchKind = 'copy' | 'match'

/** The open photo, whose changes may not be saved yet. */
export interface OpenEdits {
  file: OpenedFile
  settings: readonly Setting[]
  hasChanges: boolean
}

export interface BatchPhoto extends ExportTarget {
  /** Missing if the photo cannot be read. */
  file?: OpenedFile
  settings: readonly Setting[]
  /** The file does not have these settings yet. */
  isUnsaved: boolean
}

/** What will happen to one photo. */
export type Plan = { photo: BatchPhoto } & (
  | { status: 'change'; changes: SettingChanges; isLimited: boolean }
  | { status: 'same' }
  | { status: 'skipped'; reason: string }
)

/** A photo that was changed, and what brings back its old settings. */
export interface AppliedChange extends ExportTarget {
  changes: SettingChanges
  back: SettingChanges
}

export interface BatchProblem {
  fileName: string
  reason: string
}

export interface BatchResult {
  applied: AppliedChange[]
  problems: BatchProblem[]
  wasStopped: boolean
}

const REASONS = {
  unreadable: 'It cannot be read. Check that it still exists.',
  jpeg: 'JPEG photos keep their settings inside the photo, and this app never writes to photos.',
  settings: 'Its .xmp file is damaged or cannot be read.',
  unsaved: 'It is open and has changes that are not saved.',
  changedAgain: 'Its settings were changed again.',
  changedOutside: 'Another program changed its settings just now.',
  unwritable: 'Its .xmp file cannot be written. Check that it is not write-protected.'
}

/** How many photos to read at the same time. */
const PARALLEL_READS = 4

export type BatchState =
  | { phase: 'reading'; count: number }
  | { phase: 'ready'; photos: readonly BatchPhoto[] }
  | { phase: 'running'; index: number; count: number; fileName: string }

/** Reads the photos of a batch, and then changes them. */
export function useBatch(targets: readonly ExportTarget[], open: OpenEdits | undefined) {
  const [state, setState] = useState<BatchState>({ phase: 'reading', count: 0 })
  const stop = useRef<AbortController>(undefined)
  // The dialog keeps the photos and settings that it was opened with.
  const [start] = useState({ targets, open })

  useEffect(() => {
    const reading = new AbortController()
    const onRead = (count: number) => setState({ phase: 'reading', count })
    void readAll(start.targets, start.open, reading.signal, onRead).then((photos) => {
      if (!reading.signal.aborted) setState({ phase: 'ready', photos })
    })
    return () => {
      reading.abort()
      stop.current?.abort()
    }
  }, [start])

  /** Saves the changes one after the other. Stopping keeps those that are saved already. */
  async function apply(plans: readonly Plan[]): Promise<BatchResult> {
    const cancel = new AbortController()
    stop.current = cancel
    const changing = plans.filter((plan) => plan.status === 'change')
    const applied: AppliedChange[] = []
    const problems: BatchProblem[] = []
    for (const [index, { photo, changes }] of changing.entries()) {
      if (cancel.signal.aborted) break
      const { id, fileName } = photo
      setState({ phase: 'running', index, count: changing.length, fileName })
      const reason = await save(id, changes)
      if (reason) problems.push({ fileName, reason })
      else applied.push({ id, fileName, changes, back: changesBack(photo.settings, changes) })
    }
    return { applied, problems, wasStopped: cancel.signal.aborted }
  }

  return { state, apply, cancel: () => stop.current?.abort() }
}

async function readAll(
  targets: readonly ExportTarget[],
  open: OpenEdits | undefined,
  signal: AbortSignal,
  onRead: (count: number) => void
): Promise<BatchPhoto[]> {
  const photos: BatchPhoto[] = []
  const waiting = targets.entries()
  let count = 0
  const work = async () => {
    for (const [index, target] of waiting) {
      if (signal.aborted) return
      const photo = await readPhoto(target, open)
      const isUnsaved = open !== undefined && open.file.id === target.id && open.hasChanges
      photos[index] = { ...target, file: photo?.file, settings: photo?.settings ?? [], isUnsaved }
      if (!signal.aborted) onRead(++count)
    }
  }
  await Promise.all(Array.from({ length: PARALLEL_READS }, work))
  return photos
}

/** Returns why it did not work, if it did not. */
async function save(id: string, changes: SettingChanges): Promise<string | undefined> {
  const result = await window.api
    .saveSettings(id, changes, false)
    .catch((): SaveResult => ({ status: 'failed', error: 'unwritable' }))
  if (result.status === 'saved') return undefined
  if (result.status === 'changed-outside') return REASONS.changedOutside
  if (result.error === 'unsafe') return REASONS.settings
  return result.error === 'unwritable' ? REASONS.unwritable : REASONS.unreadable
}

/** Why the settings of a photo cannot be read or changed. */
function findProblem({ file }: BatchPhoto): string | undefined {
  if (!file) return REASONS.unreadable
  if (file.kind === 'jpeg') return REASONS.jpeg
  return file.settings.status === 'error' ? REASONS.settings : undefined
}

/** Why a photo cannot be the one that the others are changed after. */
export function findSourceProblem(kind: BatchKind, source: BatchPhoto): string | undefined {
  const problem = findProblem(source)
  if (problem) return problem
  const missing = kind === 'match' ? missingCapture(source.file?.photo?.info ?? {}) : []
  return missing.length > 0 ? describeMissing(missing) : undefined
}

const describeMissing = (missing: readonly string[]): string =>
  `It does not say its ${missing.join(', ')}.`

/** Works out the changes for every photo except the source. */
export function planBatch(
  kind: BatchKind,
  source: BatchPhoto,
  photos: readonly BatchPhoto[],
  groups: ReadonlySet<string>
): Plan[] {
  if (findSourceProblem(kind, source)) return []
  const reference = { ...source.file?.photo?.info, settings: source.settings }
  return photos
    .filter(({ id }) => id !== source.id)
    .map((photo): Plan => {
      const reason = findProblem(photo) ?? (photo.isUnsaved ? REASONS.unsaved : undefined)
      if (reason) return { photo, status: 'skipped', reason }
      let changes: SettingChanges
      let isLimited = false
      if (kind === 'copy') {
        changes = copyChanges(source.settings, photo.settings, groups)
      } else {
        const info = photo.file?.photo?.info ?? {}
        const matched = matchExposure(reference, info)
        if (!matched) {
          return { photo, status: 'skipped', reason: describeMissing(missingCapture(info)) }
        }
        isLimited = matched.isLimited
        const wanted = { [EXPOSURE]: matched.value }
        changes = stillHas(photo.settings, wanted) ? {} : wanted
      }
      return Object.keys(changes).length > 0
        ? { photo, status: 'change', changes, isLimited }
        : { photo, status: 'same' }
    })
}

/**
 * Brings back the settings from before a batch. Photos that were changed again in the meantime
 * keep their newer settings.
 */
export async function undoBatch(
  applied: readonly AppliedChange[],
  /** The open photo, if it has changes that are not saved. */
  unsavedId: string | undefined,
  onProgress: (count: number) => void
): Promise<BatchResult> {
  const undone: AppliedChange[] = []
  const problems: BatchProblem[] = []
  for (const [index, change] of applied.entries()) {
    onProgress(index)
    const reason = await undoOne(change, change.id === unsavedId)
    if (reason) problems.push({ fileName: change.fileName, reason })
    else undone.push(change)
  }
  return { applied: undone, problems, wasStopped: false }
}

async function undoOne(change: AppliedChange, isUnsaved: boolean): Promise<string | undefined> {
  if (isUnsaved) return REASONS.unsaved
  const photo = await readPhoto(change, undefined)
  if (!photo) return REASONS.unreadable
  if (photo.file.settings.status === 'error') return REASONS.settings
  if (!stillHas(photo.settings, change.changes)) return REASONS.changedAgain
  return save(change.id, change.back)
}
