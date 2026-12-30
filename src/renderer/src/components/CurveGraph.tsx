import type { CurvePoint } from '../../../shared/xmp/values'

/** Plots curve points on the 0 to 255 scale, joined by straight lines. */
export function CurveGraph({ points }: { points: readonly CurvePoint[] }) {
  const line = points.map(([x, y]) => `${x},${255 - y}`).join(' ')

  return (
    <svg className="curve" viewBox="-6 -6 267 267" role="img" aria-label="Tone curve">
      <rect className="curve-frame" width="255" height="255" />
      <path className="curve-grid" d="M85 0V255M170 0V255M0 85H255M0 170H255" />
      <polyline className="curve-line" points={line} />
      {points.map(([x, y], index) => (
        <circle key={index} className="curve-point" cx={x} cy={255 - y} r="5" />
      ))}
    </svg>
  )
}
