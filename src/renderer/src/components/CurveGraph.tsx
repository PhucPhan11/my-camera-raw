import { pointCurve } from '../../../shared/color/curves'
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

/** Every fourth place is enough for a smooth line. */
const PLACES = Array.from({ length: 65 }, (_, index) => Math.min(255, index * 4))

/** The frame, and the same curve that is applied to the picture. */
export function CurveShape({ points }: { points: readonly CurvePoint[] }) {
  const curve = pointCurve(points)
  const xs = [...new Set([...PLACES, ...points.map(([x]) => x)])].sort((a, b) => a - b)
  return (
    <>
      <rect className="curve-frame" width="255" height="255" />
      <path className="curve-grid" d="M85 0V255M170 0V255M0 85H255M0 170H255" />
      <polyline
        className="curve-line"
        points={xs.map((x) => `${x},${255 - (curve?.(x) ?? x)}`).join(' ')}
      />
    </>
  )
}
