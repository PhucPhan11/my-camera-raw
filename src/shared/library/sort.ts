import type { ListedPhoto, PhotoSummary } from '../api'

export type SortOrder = 'name' | 'time'

/** Compares names like people do: IMG_9 comes before IMG_10. */
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

export const compareNames = (a: ListedPhoto, b: ListedPhoto): number =>
  byName.compare(a.fileName, b.fileName)

/** Sorts photos. Those without a capture time come last, and equal ones are sorted by name. */
export function sortPhotos(
  photos: readonly ListedPhoto[],
  order: SortOrder,
  summaries: ReadonlyMap<string, PhotoSummary>
): ListedPhoto[] {
  if (order === 'name') return photos.toSorted(compareNames)
  const timeOf = ({ id }: ListedPhoto) => summaries.get(id)?.capturedAt ?? '\uFFFF'
  return photos.toSorted((a, b) => {
    const [first, second] = [timeOf(a), timeOf(b)]
    return first === second ? compareNames(a, b) : first < second ? -1 : 1
  })
}
