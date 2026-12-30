import { useEffect, useRef, useState } from 'react'
import type { ExportResult, OpenedFile } from '../../shared/api'
import type { ExportOptions } from '../../shared/export/options'
import { missingEffects } from '../../shared/xmp/effects'
import type { Setting } from '../../shared/xmp/values'
import { PhotoExporter, type ExportJob } from './render/export-photo'
import type { Marker } from './render/marks'

export interface ExportTarget {
  id: string
  fileName: string
}

/** What is known about the photos before the export starts. */
export interface ExportCheck {
  /** Files that cannot be exported, because their settings cannot be applied. */
  jpegs: string[]
  /** Effects that the pictures will not have, and in how many photos they are on. */
  missing: Map<string, number>
  /** How many photos will be exported. */
  count: number
}

type Problem = 'jpeg' | 'settings' | 'decode' | Extract<ExportResult, { error: string }>['error']

export type ExportState =
  | { phase: 'checking' }
  | { phase: 'ready'; check: ExportCheck }
  | { phase: 'running'; index: number; fileName: string; check: ExportCheck }
  | {
      phase: 'done'
      folderName: string
      saved: number
      skipped: string[]
      problems: { fileName: string; problem: Problem }[]
      wasCancelled: boolean
    }

/** Checks and exports photos. The open photo is exported with its changes, saved or not. */
export function useExport(
  targets: readonly ExportTarget[],
  open: { file: OpenedFile; settings: readonly Setting[] } | undefined
) {
  const [state, setState] = useState<ExportState>({ phase: 'checking' })
  const stop = useRef<AbortController>(undefined)
  // The dialog keeps the photos and settings that it was opened with.
  const [start] = useState({ targets, open })

  useEffect(() => {
    const checking = new AbortController()
    void checkPhotos(start.targets, start.open, checking.signal).then(
      (check) => check && setState({ phase: 'ready', check })
    )
    return () => {
      checking.abort()
      stop.current?.abort()
    }
  }, [start])

  /** `marker` draws the watermark. It is missing if there is none. */
  async function run(options: ExportOptions, marker?: Marker) {
    if (state.phase !== 'ready') return
    const { check } = state
    const folder = await window.api.chooseExportFolder()
    if (folder.status === 'cancelled') return
    const cancel = new AbortController()
    stop.current = cancel
    const job = { options, marker, signal: cancel.signal }

    let saved = 0
    const skipped: string[] = []
    const problems: { fileName: string; problem: Problem }[] = []
    let index = 0
    for (const target of start.targets) {
      const { fileName } = target
      if (cancel.signal.aborted) break
      if (check.jpegs.includes(fileName)) {
        problems.push({ fileName, problem: 'jpeg' })
        continue
      }
      setState({ phase: 'running', index: index++, fileName, check })
      const result = await exportOne(target, start.open, folder.id, job)
      if (result === 'saved') saved++
      else if (result === 'skipped') skipped.push(fileName)
      else if (result !== 'cancelled') problems.push({ fileName, problem: result })
    }
    setState({
      phase: 'done',
      folderName: folder.folderName,
      saved,
      skipped,
      problems,
      wasCancelled: cancel.signal.aborted
    })
  }

  return { state, run, cancel: () => stop.current?.abort() }
}

/** The settings of a photo, or why there are none. */
export async function readPhoto(
  { id }: ExportTarget,
  open: { file: OpenedFile; settings: readonly Setting[] } | undefined
): Promise<{ file: OpenedFile; settings: readonly Setting[] } | undefined> {
  if (open?.file.id === id) return open
  const result = await window.api.openPhoto(id).catch(() => undefined)
  if (result?.status !== 'opened') return undefined
  const { file } = result
  return { file, settings: file.settings.status === 'found' ? file.settings.settings : [] }
}

async function checkPhotos(
  targets: readonly ExportTarget[],
  open: { file: OpenedFile; settings: readonly Setting[] } | undefined,
  signal: AbortSignal
): Promise<ExportCheck | undefined> {
  const check: ExportCheck = { jpegs: [], missing: new Map(), count: 0 }
  for (const target of targets) {
    const photo = await readPhoto(target, open)
    if (signal.aborted) return undefined
    if (photo?.file.kind === 'jpeg') {
      check.jpegs.push(target.fileName)
      continue
    }
    check.count++
    for (const effect of missingEffects(photo?.settings ?? [])) {
      check.missing.set(effect, (check.missing.get(effect) ?? 0) + 1)
    }
  }
  return check
}

async function exportOne(
  target: ExportTarget,
  open: { file: OpenedFile; settings: readonly Setting[] } | undefined,
  folderId: string,
  job: ExportJob
): Promise<'saved' | 'skipped' | 'cancelled' | Problem> {
  const photo = await readPhoto(target, open)
  if (!photo?.file.photo) return 'unreadable'
  // Exporting without the settings would look like a mistake of the user.
  if (photo.file.settings.status === 'error') return 'settings'
  let picture
  // A new one for each photo, because the graphics card can fail in between.
  let exporter: PhotoExporter | undefined
  try {
    exporter = new PhotoExporter()
    const raw = await window.api.getRaw(target.id)
    const { orientation } = photo.file.photo
    picture = await exporter.run(raw, orientation, photo.settings, job)
  } catch (error) {
    if (job.signal.aborted) return 'cancelled'
    console.warn('Cannot export the photo.', error)
    return 'decode'
  } finally {
    exporter?.close()
  }
  const result = await window.api
    .exportPhoto(folderId, target.id, picture, job.options)
    .catch(() => ({ status: 'failed', error: 'unwritable' }) as const)
  return result.status === 'failed' ? result.error : result.status
}
