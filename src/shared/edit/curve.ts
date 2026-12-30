import type { CurvePoint } from '../xmp/values'

/** The curve that changes nothing. */
export const LINEAR_CURVE: readonly CurvePoint[] = [
  [0, 0],
  [255, 255]
]

/** More points than this are never needed, and would be too close to grab. */
const MAX_POINTS = 16

const limit = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)))

/** Moves a point. It cannot pass the points beside it, so the curve stays a function. */
export function movePoint(
  points: readonly CurvePoint[],
  index: number,
  [x, y]: CurvePoint
): CurvePoint[] {
  const min = (points[index - 1]?.[0] ?? -1) + 1
  const max = (points[index + 1]?.[0] ?? 256) - 1
  return points.map((point, i) => (i === index ? [limit(x, min, max), limit(y, 0, 255)] : point))
}

/** Adds a point, unless there is no room for it. */
export function addPoint(
  points: readonly CurvePoint[],
  [x, y]: CurvePoint
): { points: CurvePoint[]; index: number } | undefined {
  const point: CurvePoint = [limit(x, 0, 255), limit(y, 0, 255)]
  if (points.length >= MAX_POINTS || points.some(([other]) => other === point[0])) return undefined
  const after = points.findIndex(([other]) => other > point[0])
  const index = after === -1 ? points.length : after
  return { points: points.toSpliced(index, 0, point), index }
}

/** Removes a point, except the first and the last one. */
export function removePoint(points: readonly CurvePoint[], index: number): CurvePoint[] {
  return index <= 0 || index >= points.length - 1 ? [...points] : points.toSpliced(index, 1)
}

/** The form in which XMP stores the points. */
export const toItems = (points: readonly CurvePoint[]): string[] =>
  points.map(([x, y]) => `${x}, ${y}`)
