import type { SortOrder } from '../../../shared/library/sort'
import type { useLibrary } from '../useLibrary'

/** What is shown of the open folder: counts, the order and hidden photos. */
export function LibraryBar({
  library,
  onHide
}: {
  library: ReturnType<typeof useLibrary>
  onHide: () => void
}) {
  const { folder, shown, selection, sort, setSort, unread, hiddenCount, showHidden } = library
  return (
    <div className="library-bar" role="group" aria-label="Folder">
      <span className="library-count" role="status">
        {folder?.name}: {shown.length} {shown.length === 1 ? 'photo' : 'photos'}
        {selection.selected.size > 0 && `, ${selection.selected.size} selected`}
      </span>
      <label>
        Sort by{' '}
        <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)}>
          <option value="name">Name</option>
          <option value="time">Capture time</option>
        </select>
      </label>
      {sort === 'time' && unread > 0 && <span>Reading times, {unread} left…</span>}
      <div className="library-buttons">
        {hiddenCount > 0 && (
          <button type="button" onClick={showHidden}>
            Show {hiddenCount} hidden
          </button>
        )}
        <button
          type="button"
          onClick={onHide}
          disabled={selection.selected.size === 0}
          title="Hide the selected photos until the folder is closed (H)"
        >
          Hide
        </button>
      </div>
    </div>
  )
}
