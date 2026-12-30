import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent
} from 'react'
import type { ListedPhoto, PhotoSummary } from '../../../shared/api'
import { layOut, positionOf, visibleRange, type ListLayout } from '../../../shared/library/layout'
import type { Label } from '../../../shared/library/labels'
import type { Selection, SelectMode } from '../../../shared/library/selection'
import { useThumbnail } from '../thumbnails'
import { useSize } from '../useSize'

const NO_SIZE = { width: 0, height: 0 }

interface Props {
  kind: ListLayout['kind']
  photos: readonly ListedPhoto[]
  summaries: ReadonlyMap<string, PhotoSummary>
  labels: readonly Label[]
  selection: Selection
  onSelect: (id: string, mode: SelectMode) => void
  onMove: (distance: number, extend: boolean) => void
  onSelectAll: () => void
  onOpen: () => void
}

/** Photos as a grid or a filmstrip. Only the ones in view are in the page. */
export function PhotoList(props: Props) {
  const { kind, photos, summaries, labels, selection, onSelect, onMove, onSelectAll, onOpen } =
    props
  const list = useRef<HTMLDivElement>(null)
  const prefix = useId()
  const size = useSize(list)
  const view = size ?? NO_SIZE
  const [scroll, setScroll] = useState(0)
  const layout = useMemo(
    () => layOut(kind, photos.length, size ?? NO_SIZE),
    [kind, photos.length, size]
  )
  const { start, end } = visibleRange(layout, photos.length, scroll, view)

  const isStrip = kind === 'strip'
  const activeIndex = photos.findIndex(({ id }) => id === selection.active)

  const readScroll = useCallback(() => {
    if (!list.current) return
    const position = isStrip ? list.current.scrollLeft : list.current.scrollTop
    const step = isStrip ? layout.cell.width : layout.cell.height
    // Drawing again is only needed when another row comes into view.
    setScroll(Math.floor(position / step) * step)
  }, [isStrip, layout])

  // Keeps the active photo in view when the keyboard, sorting or the window size moves it.
  useEffect(() => {
    const element = list.current
    if (!element || !size || activeIndex === -1) return
    const { x, y } = positionOf(activeIndex, layout)
    const { cell } = layout
    if (isStrip) {
      element.scrollLeft = into(element.scrollLeft, x, cell.width, size.width)
    } else {
      element.scrollTop = into(element.scrollTop, y, cell.height, size.height)
    }
    readScroll()
  }, [activeIndex, isStrip, layout, size, readScroll])

  const onKeyDown = (event: KeyboardEvent) => {
    const page = Math.max(1, Math.floor(view.height / layout.cell.height)) * layout.columns
    const distances: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: isStrip ? -1 : -layout.columns,
      ArrowDown: isStrip ? 1 : layout.columns,
      PageUp: -page,
      PageDown: page,
      Home: -photos.length,
      End: photos.length
    }
    const distance = distances[event.key]
    if (distance !== undefined) onMove(distance, event.shiftKey)
    else if (event.key === 'Enter') onOpen()
    else if (event.key.toLowerCase() === 'a' && (event.ctrlKey || event.metaKey)) onSelectAll()
    else return
    event.preventDefault()
  }

  return (
    <div
      ref={list}
      className={`photo-list ${kind}`}
      role="listbox"
      aria-label={isStrip ? 'Filmstrip' : 'Photos'}
      aria-multiselectable="true"
      aria-orientation={isStrip ? 'horizontal' : 'vertical'}
      aria-activedescendant={
        activeIndex >= start && activeIndex < end ? `${prefix}${activeIndex}` : undefined
      }
      tabIndex={0}
      onScroll={readScroll}
      onWheel={(event) => {
        // An ordinary mouse wheel only turns up and down.
        if (isStrip && event.deltaX === 0) event.currentTarget.scrollLeft += event.deltaY
      }}
      onKeyDown={onKeyDown}
    >
      <div className="photo-list-space" style={layout.total}>
        {photos.slice(start, end).map((photo, offset) => {
          const index = start + offset
          const { x, y } = positionOf(index, layout)
          const { rating = 0, label } = summaries.get(photo.id) ?? {}
          return (
            <div
              key={photo.id}
              id={`${prefix}${index}`}
              className={photo.id === selection.active ? 'cell active' : 'cell'}
              role="option"
              aria-selected={selection.selected.has(photo.id)}
              aria-label={photo.fileName}
              aria-description={describe(rating, label)}
              aria-setsize={photos.length}
              aria-posinset={index + 1}
              style={{ ...layout.cell, left: x, top: y }}
              onClick={(event) => onSelect(photo.id, modeOf(event))}
              onDoubleClick={onOpen}
            >
              <Thumbnail id={photo.id} />
              <span className="cell-name">
                {label !== undefined && (
                  <span
                    className="label-dot"
                    title={label}
                    style={{ background: labels.find(({ name }) => name === label)?.color }}
                  />
                )}
                {photo.fileName}
              </span>
              <span className="cell-rating">{rating < 0 ? 'Rejected' : '★'.repeat(rating)}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Thumbnail({ id }: { id: string }) {
  const url = useThumbnail(id)
  return (
    <span className="thumbnail">
      {url && <img src={url} alt="" draggable={false} />}
      {url === null && <span>No preview</span>}
    </span>
  )
}

/** The same for screen readers, which do not see stars and colors. */
function describe(rating: number, label: string | undefined): string {
  const stars = rating < 0 ? 'rejected' : rating === 0 ? 'not rated' : `rating ${rating} of 5`
  return label === undefined ? stars : `${stars}, label ${label}`
}

const modeOf = (event: MouseEvent): SelectMode =>
  event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'single'

/** The scroll position closest to `scroll` that shows all of an item. */
function into(scroll: number, start: number, length: number, view: number): number {
  return Math.max(Math.min(scroll, start), start + length - view)
}
