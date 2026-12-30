import type { PixelSize } from '../photo/read'

export interface ListLayout {
  /** `grid` fills rows and scrolls down. `strip` is a single row that scrolls sideways. */
  kind: 'grid' | 'strip'
  columns: number
  cell: PixelSize
  /** Size of the whole list, also of the parts that are not shown. */
  total: PixelSize
}

const GRID_CELL = { minWidth: 180, height: 170 }
const STRIP_CELL_WIDTH = 116

export function layOut(kind: ListLayout['kind'], count: number, view: PixelSize): ListLayout {
  if (kind === 'strip') {
    const cell = { width: STRIP_CELL_WIDTH, height: view.height }
    return {
      kind,
      columns: Math.max(1, count),
      cell,
      total: { width: count * cell.width, height: view.height }
    }
  }
  const columns = Math.max(1, Math.floor(view.width / GRID_CELL.minWidth))
  const cell = { width: Math.floor(view.width / columns), height: GRID_CELL.height }
  return {
    kind,
    columns,
    cell,
    total: { width: view.width, height: Math.ceil(count / columns) * cell.height }
  }
}

/** The photos to draw: those in view and a few more on both sides, so that scrolling is smooth. */
export function visibleRange(
  { kind, columns, cell }: ListLayout,
  count: number,
  scroll: number,
  view: PixelSize
): { start: number; end: number } {
  const [size, length, perLine, extra] =
    kind === 'strip' ? [cell.width, view.width, 1, 4] : [cell.height, view.height, columns, 2]
  const first = Math.max(0, Math.floor(scroll / size) - extra)
  const last = Math.ceil((scroll + length) / size) + extra
  return { start: Math.min(count, first * perLine), end: Math.min(count, last * perLine) }
}

export function positionOf(index: number, { columns, cell }: ListLayout): { x: number; y: number } {
  return { x: (index % columns) * cell.width, y: Math.floor(index / columns) * cell.height }
}
