import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import {
  formatNumber,
  fromPosition,
  parseNumber,
  startOf,
  stepOf,
  toPosition
} from '../../../shared/edit/numbers'
import type { PanelRow } from '../../../shared/xmp/panels'
import type { Range } from '../../../shared/xmp/panels'
import type { EditActions } from '../useEdits'

interface Props {
  row: PanelRow
  range: Range
  actions: EditActions
}

const valueOf = (row: PanelRow, range: Range): number =>
  row.setting?.value.kind === 'number' ? row.setting.value.number : startOf(range)

/** Handles the arrow keys the same way in the slider and in the number field. */
function stepWithKeys(
  event: KeyboardEvent,
  { row, range, actions }: Props,
  keys: string[]
): boolean {
  const direction = keys.indexOf(event.key)
  if (direction === -1 || event.ctrlKey || event.altKey || event.metaKey) return false
  event.preventDefault()
  const step = stepOf(range, event.shiftKey) * (direction % 2 === 0 ? 1 : -1)
  actions.set(row.name, formatNumber(valueOf(row, range) + step, range))
  return true
}

/** A text field for the exact value. The change is applied with Enter or when leaving the field. */
export function NumberField(props: Props) {
  const { row, range, actions } = props
  const [draft, setDraft] = useState<string>()

  const apply = () => {
    const number = draft === undefined ? undefined : parseNumber(draft)
    if (number !== undefined) actions.set(row.name, formatNumber(number, range))
    setDraft(undefined)
  }

  return (
    <input
      type="text"
      inputMode="decimal"
      className="number"
      aria-label={row.label}
      placeholder="Not set"
      // While there is a draft, Ctrl+Z belongs to the field and not to the history of the file.
      data-draft={draft === undefined ? undefined : ''}
      value={draft ?? row.setting?.raw ?? ''}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.target.select()}
      onBlur={apply}
      onKeyDown={(event) => {
        if (event.key === 'Enter') apply()
        else if (event.key === 'Escape') setDraft(undefined)
        else if (stepWithKeys(event, props, ['ArrowUp', 'ArrowDown'])) setDraft(undefined)
      }}
    />
  )
}

/** Positions of the logarithmic slider. Fine enough for every step of 50 degrees. */
const LOG_STEPS = 2000

export function Slider(props: Props) {
  const { row, range, actions } = props
  const value = valueOf(row, range)
  const at = toPosition(value, range)
  // Without a value there is nothing to fill.
  const origin = !row.setting ? at : range.min < 0 ? toPosition(0, range) : 0
  const scale = range.log
    ? { min: 0, max: LOG_STEPS, step: 1, value: Math.round(at * LOG_STEPS) }
    : { min: range.min, max: range.max, step: 10 ** -(range.decimals ?? 0), value }

  return (
    <input
      type="range"
      className={row.setting ? 'slider' : 'slider slider-unset'}
      aria-label={`${row.label} slider`}
      aria-valuetext={row.setting?.raw ?? 'Not set'}
      {...scale}
      style={{ '--from': Math.min(at, origin), '--to': Math.max(at, origin) } as CSSProperties}
      onChange={(event) => {
        const position = Number(event.target.value)
        const next = range.log ? fromPosition(position / LOG_STEPS, range) : position
        actions.set(row.name, formatNumber(next, range))
      }}
      onDoubleClick={() => actions.reset(row.name)}
      onKeyDown={(event) =>
        stepWithKeys(event, props, ['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft'])
      }
    />
  )
}
