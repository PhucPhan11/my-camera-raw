import type { ListedPhoto, PhotoSummary } from '../api'
import { sortPhotos, type SortOrder } from './sort'

export interface Filter {
  /** At least this many stars, or `none` for photos that are not rated. 0 shows all. */
  rating: number | 'none'
  /** The name of a label, or a special choice. */
  label: { kind: 'any' | 'none' | 'other' } | { kind: 'name'; name: string }
}

export const NO_FILTER: Filter = { rating: 0, label: { kind: 'any' } }

export const isFiltering = ({ rating, label }: Filter): boolean =>
  rating !== 0 || label.kind !== 'any'

export interface Arrangement {
  sort: SortOrder
  filter: Filter
  hidden: ReadonlySet<string>
  summaries: ReadonlyMap<string, PhotoSummary>
  /** The names of the labels in the settings. All others are "other" labels. */
  labelNames: readonly string[]
}

/**
 * The photos to show, in order. Photos that were not read yet are left out while a filter is
 * active, because it is not known whether they belong there.
 */
export function arrange(photos: readonly ListedPhoto[], arrangement: Arrangement): ListedPhoto[] {
  const { sort, filter, hidden, summaries, labelNames } = arrangement
  // Sorting by time waits until all times are known, so that photos do not jump around.
  const order = summaries.size >= photos.length ? sort : 'name'
  return sortPhotos(photos, order, summaries).filter(({ id }) => {
    if (hidden.has(id)) return false
    if (!isFiltering(filter)) return true
    const summary = summaries.get(id)
    return summary !== undefined && matches(summary, filter, labelNames)
  })
}

function matches(
  { rating = 0, label }: PhotoSummary,
  filter: Filter,
  labelNames: readonly string[]
): boolean {
  if (filter.rating === 'none' ? rating !== 0 : filter.rating > 0 && rating < filter.rating) {
    return false
  }
  switch (filter.label.kind) {
    case 'any':
      return true
    case 'none':
      return label === undefined
    case 'other':
      return label !== undefined && !labelNames.includes(label)
    case 'name':
      return label === filter.label.name
  }
}
