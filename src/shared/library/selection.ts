/** The selected photos of a folder. `order` is always the list of IDs as shown. */
export interface Selection {
  /** The photo that the keyboard moves from, and that opens. */
  active?: string
  /** Where a range that is selected with Shift begins. */
  anchor?: string
  selected: ReadonlySet<string>
}

export type SelectMode = 'single' | 'toggle' | 'range'

export const NO_SELECTION: Selection = { selected: new Set() }

export function select(
  order: readonly string[],
  selection: Selection,
  id: string,
  mode: SelectMode
): Selection {
  if (mode === 'toggle') {
    const selected = new Set(selection.selected)
    if (!selected.delete(id)) selected.add(id)
    return { active: id, anchor: id, selected }
  }
  const from = mode === 'range' ? order.indexOf(selection.anchor ?? id) : -1
  if (from === -1) return { active: id, anchor: id, selected: new Set([id]) }
  const to = order.indexOf(id)
  const range = order.slice(Math.min(from, to), Math.max(from, to) + 1)
  return { active: id, anchor: selection.anchor, selected: new Set(range) }
}

/** Moves by a number of photos, and stops at both ends. */
export function move(
  order: readonly string[],
  selection: Selection,
  distance: number,
  extend: boolean
): Selection {
  const from = order.indexOf(selection.active ?? '')
  const to = from === -1 ? 0 : Math.min(order.length - 1, Math.max(0, from + distance))
  const id = order[to]
  return id === undefined ? selection : select(order, selection, id, extend ? 'range' : 'single')
}

/** Selects the photos that are shown, and only those. */
export function selectAll(order: readonly string[], selection: Selection): Selection {
  return { ...selection, active: selection.active ?? order[0], selected: new Set(order) }
}

/**
 * Leaves out photos that are no longer shown. If the active one is gone, the next one that is
 * still there becomes active, so that hiding photos one after the other works.
 */
export function keepShown(
  before: readonly string[],
  after: readonly string[],
  selection: Selection
): Selection {
  const shown = new Set(after)
  const selected = new Set([...selection.selected].filter((id) => shown.has(id)))
  const { active, anchor } = selection
  if (active === undefined || shown.has(active)) {
    return { active, anchor: anchor && shown.has(anchor) ? anchor : active, selected }
  }
  const at = before.indexOf(active)
  const next =
    before.slice(at).find((id) => shown.has(id)) ??
    before.slice(0, Math.max(at, 0)).findLast((id) => shown.has(id))
  if (next !== undefined && selected.size === 0) selected.add(next)
  return { active: next, anchor: next, selected }
}
