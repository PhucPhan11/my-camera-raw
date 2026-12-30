import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ListedPhoto, PhotoSummary } from '../../shared/api'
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

/** The photos of the open folder: which ones are shown, in which order, and which are selected. */
export function useLibrary() {
  const [folder, setFolder] = useState<Folder>()
  const [summaries, setSummaries] = useState(NO_SUMMARIES)
  const [sort, setSort] = useState<SortOrder>('name')
  /** Hidden for this session only. Nothing is written to a file. */
  const [hidden, setHidden] = useState(NONE)
  const [selection, setSelection] = useState(NO_SELECTION)

  const photos = folder?.photos ?? NO_PHOTOS
  const isRead = summaries.size >= photos.length

  useEffect(() => {
    if (!folder) return
    let isCurrent = true
    const readAll = async () => {
      for (let start = 0; start < folder.photos.length && isCurrent; start += BATCH) {
        const ids = folder.photos.slice(start, start + BATCH).map(({ id }) => id)
        const batch = await window.api.getSummaries(ids).catch(() => ids.map((id) => ({ id })))
        if (!isCurrent) return
        setSummaries(
          (before) =>
            new Map([...before, ...batch.map((summary) => [summary.id, summary] as const)])
        )
      }
    }
    void readAll()
    return () => {
      isCurrent = false
    }
  }, [folder])

  // Sorting by time waits until all times are known, so that photos do not jump around.
  const times = isRead ? summaries : NO_SUMMARIES
  const sorted = useMemo(
    () => sortPhotos(photos, sort === 'time' && times.size > 0 ? 'time' : 'name', times),
    [photos, sort, times]
  )
  const shown = useMemo(() => sorted.filter(({ id }) => !hidden.has(id)), [sorted, hidden])
  const order = useMemo(() => shown.map(({ id }) => id), [shown])

  return {
    folder,
    shown,
    selection,
    sort,
    setSort,
    /** Photos whose capture time is still being read. */
    unread: photos.length - Math.min(summaries.size, photos.length),
    hiddenCount: hidden.size,
    open: useCallback((next: Folder | undefined) => {
      setFolder(next)
      setSummaries(NO_SUMMARIES)
      setHidden(NONE)
      const first = next && sortPhotos(next.photos, 'name', NO_SUMMARIES)[0]
      setSelection(first ? select([first.id], NO_SELECTION, first.id, 'single') : NO_SELECTION)
      setSort('name')
    }, []),
    select: setSelection,
    selected: (id: string, mode: Parameters<typeof select>[3]) =>
      select(order, selection, id, mode),
    moved: (distance: number, extend: boolean) => move(order, selection, distance, extend),
    selectAll: () => setSelection(selectAll(order, selection)),
    /** The selection after hiding the selected photos, with the photos to hide. */
    hiding: (): { hidden: ReadonlySet<string>; selection: Selection } => {
      const next = new Set([...hidden, ...selection.selected])
      const after = order.filter((id) => !next.has(id))
      return { hidden: next, selection: keepShown(order, after, selection) }
    },
    setHidden,
    showHidden: () => setHidden(NONE)
  }
}
