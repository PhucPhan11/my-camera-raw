import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ListedPhoto, PhotoSummary, RatingResult } from '../../shared/api'
import { arrange, NO_FILTER, type Arrangement } from '../../shared/library/arrange'
import { DEFAULT_LABELS, type Label } from '../../shared/library/labels'
import {
  keepShown,
  move,
  NO_SELECTION,
  select,
  selectAll,
  type Selection
} from '../../shared/library/selection'
import { sortPhotos, type SortOrder } from '../../shared/library/sort'

/** How many photos to ask about at once. Small enough to show progress. */
const BATCH = 24

const NO_PHOTOS: ListedPhoto[] = []
const NONE: ReadonlySet<string> = new Set()
const NO_SUMMARIES: ReadonlyMap<string, PhotoSummary> = new Map()

export interface Folder {
  name: string
  photos: ListedPhoto[]
}

/** What decides which photos are shown. A change can take the active photo out of view. */
export type ViewChange = Partial<Pick<Arrangement, 'filter' | 'hidden' | 'summaries'>>

export type Library = ReturnType<typeof useLibrary>

/** The photos of the open folder: which ones are shown, in which order, and which are selected. */
export function useLibrary() {
  const [folder, setFolder] = useState<Folder>()
  const [summaries, setSummaries] = useState(NO_SUMMARIES)
  const [sort, setSort] = useState<SortOrder>('name')
  const [filter, setFilter] = useState(NO_FILTER)
  /** Hidden for this session only. Nothing is written to a file. */
  const [hidden, setHidden] = useState(NONE)
  const [labels, setLabels] = useState<readonly Label[]>(DEFAULT_LABELS)
  const [selection, setSelection] = useState(NO_SELECTION)

  const photos = folder?.photos ?? NO_PHOTOS

  useEffect(() => {
    void window.api.getLabels().then(setLabels)
  }, [])

  useEffect(() => {
    if (!folder) return
    let isCurrent = true
    const readAll = async () => {
      for (let start = 0; start < folder.photos.length && isCurrent; start += BATCH) {
        const ids = folder.photos.slice(start, start + BATCH).map(({ id }) => id)
        const batch = await window.api.getSummaries(ids).catch(() => ids.map((id) => ({ id })))
        if (!isCurrent) return
        // A photo that was rated in the meantime already has newer values.
        setSummaries((before) => withSummaries(before, batch, true))
      }
    }
    void readAll()
    return () => {
      isCurrent = false
    }
  }, [folder])

  const arrangement = useMemo<Arrangement>(
    () => ({ sort, filter, hidden, summaries, labelNames: labels.map(({ name }) => name) }),
    [sort, filter, hidden, summaries, labels]
  )
  const shown = useMemo(() => arrange(photos, arrangement), [photos, arrangement])
  const order = useMemo(() => shown.map(({ id }) => id), [shown])

  return {
    folder,
    shown,
    summaries,
    selection,
    sort,
    setSort,
    filter,
    hidden,
    labels,
    setLabels,
    /** Photos whose time, rating and label are still being read. */
    unread: Math.max(0, photos.length - summaries.size),
    open: useCallback((next: Folder | undefined) => {
      setFolder(next)
      setSummaries(NO_SUMMARIES)
      setHidden(NONE)
      setFilter(NO_FILTER)
      const first = next && sortPhotos(next.photos, 'name', NO_SUMMARIES)[0]
      setSelection(first ? select([first.id], NO_SELECTION, first.id, 'single') : NO_SELECTION)
      setSort('name')
    }, []),
    select: setSelection,
    selected: (id: string, mode: Parameters<typeof select>[3]) =>
      select(order, selection, id, mode),
    moved: (distance: number, extend: boolean) => move(order, selection, distance, extend),
    selectAll: () => setSelection(selectAll(order, selection)),
    /** The selection that remains after a change to what is shown. */
    selectionAfter: (change: ViewChange): Selection => {
      const after = arrange(photos, { ...arrangement, ...change }).map(({ id }) => id)
      const next = keepShown(order, after, selection)
      return next.active === undefined ? move(after, next, 0, false) : next
    },
    apply: (change: ViewChange) => {
      if (change.filter) setFilter(change.filter)
      if (change.hidden) setHidden(change.hidden)
      if (change.summaries) setSummaries(change.summaries)
    },
    withResults: (results: readonly RatingResult[]) =>
      withSummaries(
        summaries,
        results.map(({ summary }) => summary)
      )
  }
}

function withSummaries(
  before: ReadonlyMap<string, PhotoSummary>,
  added: readonly PhotoSummary[],
  keepOld = false
): ReadonlyMap<string, PhotoSummary> {
  const next = new Map(before)
  for (const summary of added) if (!keepOld || !next.has(summary.id)) next.set(summary.id, summary)
  return next
}
