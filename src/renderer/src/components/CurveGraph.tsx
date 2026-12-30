import type { CurvePoint } from '../../../shared/xmp/values'

/** The curve uses a scale from 0 to 255, with some room for the points at the edges. */
export const CURVE_VIEW = '-8 -8 271 271'

export function CurveGraph({ points }: { points: readonly CurvePoint[] }) {
  return (
    <svg className="curve" viewBox={CURVE_VIEW} role="img" aria-label="Tone curve">
      <CurveShape points={points} />
      {points.map(([x, y], index) => (
        <circle key={index} className="curve-point" cx={x} cy={255 - y} r="5" />
      ))}
    </svg>
  )
}

/** The frame, and the points joined by straight lines. */
export function CurveShape({ points }: { points: readonly CurvePoint[] }) {
  return (
    <>
      <rect className="curve-frame" width="255" height="255" />
      <path className="curve-grid" d="M85 0V255M170 0V255M0 85H255M0 170H255" />
      <polyline
        className="curve-line"
        points={points.map(([x, y]) => `${x},${255 - y}`).join(' ')}
      />
    </>
  )
}
