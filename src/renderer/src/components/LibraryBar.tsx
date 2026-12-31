import { isFiltering, NO_FILTER, type Filter } from '../../../shared/library/arrange'
import { MAX_RATING, type RatingChange } from '../../../shared/library/rating'
import type { SortOrder } from '../../../shared/library/sort'
import type { BatchKind } from '../useBatch'
import type { Library, ViewChange } from '../useLibrary'

const NONE: ReadonlySet<string> = new Set()
const STARS = Array.from({ length: MAX_RATING }, (_, index) => index + 1)

/** Rates the selected photos, and chooses which photos are shown and in which order. */
export function LibraryBar({
  library,
  isRating,
  onChange,
  onHide,
  onRate,
  onEditLabels,
  onBatch
}: {
  library: Library
  isRating: boolean
  onChange: (change: ViewChange) => void
  onHide: () => void
  onRate: (change: RatingChange) => void
  onEditLabels: () => void
  /** Changes the other selected photos after one of them. */
  onBatch: (kind: BatchKind) => void
}) {
  const { folder, shown, summaries, selection, sort, setSort, filter, hidden, labels, unread } =
    library
  const selected = [...selection.selected].map((id) => summaries.get(id))
  const rating = common(selected.map((summary) => summary?.rating ?? 0))
  const label = common(selected.map((summary) => summary?.label ?? ''))
  const isKnown = label === undefined || label === '' || labels.some(({ name }) => name === label)
  const nothing = selected.length === 0

  return (
    <div className="library-bar" role="group" aria-label="Folder">
      <div className="library-row">
        <span className="library-count" role="status">
          {folder?.name}: {shown.length} {shown.length === 1 ? 'photo' : 'photos'}
          {selected.length > 0 && `, ${selected.length} selected`}
        </span>
        <span className="stars" role="group" aria-label="Rating of the selected photos">
          {STARS.map((stars) => (
            <button
              key={stars}
              type="button"
              className={stars <= (rating ?? 0) ? 'star on' : 'star'}
              aria-label={stars === 1 ? '1 star' : `${stars} stars`}
              aria-pressed={stars === rating}
              title={`${stars} (key ${stars}, 0 to remove)`}
              disabled={nothing}
              onClick={() => onRate({ rating: stars === rating ? 0 : stars })}
            >
              ★
            </button>
          ))}
        </span>
        <label>
          Label{' '}
          <select
            aria-label="Label"
            value={label ?? 'mixed'}
            disabled={nothing}
            onChange={(event) => onRate({ label: event.target.value || null })}
          >
            <option value="">None</option>
            {label === undefined && (
              <option value="mixed" disabled>
                Different
              </option>
            )}
            {!isKnown && <option value={label}>{label}</option>}
            {labels.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
        {isRating && <span role="status">Saving…</span>}
        <div className="library-buttons">
          <button
            type="button"
            onClick={() => onBatch('copy')}
            disabled={selected.length < 2}
            title="Copy settings from one of the selected photos to the others"
          >
            Copy settings…
          </button>
          <button
            type="button"
            onClick={() => onBatch('match')}
            disabled={selected.length < 2}
            title="Make the selected photos as bright as one of them"
          >
            Match exposure…
          </button>
          <button type="button" onClick={onEditLabels}>
            Edit labels…
          </button>
          {hidden.size > 0 && (
            <button type="button" onClick={() => onChange({ hidden: NONE })}>
              Show {hidden.size} hidden
            </button>
          )}
          <button
            type="button"
            onClick={onHide}
            disabled={nothing}
            title="Hide the selected photos until the folder is closed (H)"
          >
            Hide
          </button>
        </div>
      </div>
      <div className="library-row">
        <label>
          Show{' '}
          <select
            value={filter.rating}
            onChange={({ target: { value } }) =>
              onChange({ filter: { ...filter, rating: value === 'none' ? value : Number(value) } })
            }
          >
            <option value={0}>Any rating</option>
            {STARS.map((stars) => (
              <option key={stars} value={stars}>
                {'★'.repeat(stars)}
                {stars < MAX_RATING && ' or more'}
              </option>
            ))}
            <option value="none">Not rated</option>
          </select>
        </label>
        <label>
          with{' '}
          <select
            value={labelToValue(filter.label)}
            onChange={(event) =>
              onChange({ filter: { ...filter, label: valueToLabel(event.target.value) } })
            }
          >
            <option value="any">any label</option>
            <option value="none">no label</option>
            {labels.map(({ name }) => (
              <option key={name} value={`name:${name}`}>
                {name}
              </option>
            ))}
            <option value="other">other labels</option>
          </select>
        </label>
        {isFiltering(filter) && (
          <button type="button" onClick={() => onChange({ filter: NO_FILTER })}>
            Show all
          </button>
        )}
        <label>
          Sort by{' '}
          <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)}>
            <option value="name">Name</option>
            <option value="time">Capture time</option>
          </select>
        </label>
        {unread > 0 && (sort === 'time' || isFiltering(filter)) && (
          <span>Reading photos, {unread} left…</span>
        )}
      </div>
    </div>
  )
}

/** The value that all have, or `undefined` if they differ or there are none. */
function common<T>(values: readonly T[]): T | undefined {
  const [first] = values
  return values.every((value) => value === first) ? first : undefined
}

const labelToValue = (label: Filter['label']): string =>
  label.kind === 'name' ? `name:${label.name}` : label.kind

function valueToLabel(value: string): Filter['label'] {
  if (value.startsWith('name:')) return { kind: 'name', name: value.slice('name:'.length) }
  return { kind: value === 'none' || value === 'other' ? value : 'any' }
}
