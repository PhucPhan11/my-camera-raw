import type { Range } from '../../../shared/xmp/panels'

/** Position of a value within its range, from 0 to 100. */
function position(value: number, { min, max, log }: Range): number {
  const scale = log ? Math.log : (n: number) => n
  const clamped = Math.min(max, Math.max(min, value))
  return ((scale(clamped) - scale(min)) / (scale(max) - scale(min))) * 100
}

/** Read-only bar. Ranges that include negative values are filled from zero. */
export function ValueBar({ value, range }: { value: number; range: Range }) {
  const at = position(value, range)
  const origin = range.min < 0 ? position(0, range) : 0

  return (
    <svg className="bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
      <rect className="bar-track" x="0" y="1" width="100" height="2" />
      <rect
        className="bar-fill"
        x={Math.min(at, origin)}
        y="1"
        width={Math.abs(at - origin)}
        height="2"
      />
      <rect className="bar-mark" x={Math.min(99, Math.max(0, at - 0.5))} width="1" height="4" />
    </svg>
  )
}
