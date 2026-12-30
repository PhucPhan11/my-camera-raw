/** A function through points, given as pairs in rising order of x. */
export type Curve = (x: number) => number
export type Points = readonly (readonly [x: number, y: number])[]

/** Goes through all points and never overshoots between them (Fritsch and Carlson, 1980). */
export function monotoneCurve(points: Points): Curve {
  const at = (index: number) => points[Math.min(points.length - 1, Math.max(0, index))] ?? [0, 0]
  const slopes = points.slice(1).map(([x, y], i) => (y - at(i)[1]) / (x - at(i)[0]))
  const tangents = points.map((_, i) => {
    const before = slopes[i - 1]
    const after = slopes[i]
    if (before === undefined || after === undefined) return before ?? after ?? 0
    // The harmonic mean keeps the curve from overshooting.
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  })
  return (x) => {
    const index = points.findIndex(([px]) => px > x)
    if (index === 0) return at(0)[1]
    if (index === -1) return at(points.length - 1)[1]
    const [x0, y0] = at(index - 1)
    const [x1, y1] = at(index)
    const width = x1 - x0
    const t = (x - x0) / width
    const [m0, m1] = [(tangents[index - 1] ?? 0) * width, (tangents[index] ?? 0) * width]
    return (
      y0 * (1 + 2 * t) * (1 - t) ** 2 +
      m0 * t * (1 - t) ** 2 +
      y1 * t * t * (3 - 2 * t) +
      m1 * t * t * (t - 1)
    )
  }
}

/**
 * The curve of a setting. Files can have points in any order, or two at the same place. Before the
 * first point and after the last one, it is flat.
 */
export function pointCurve(points: Points): Curve | undefined {
  const sorted = [...points].sort((a, b) => a[0] - b[0])
  const usable = sorted.filter(([x], index) => x !== sorted[index - 1]?.[0])
  return usable.length >= 2 ? monotoneCurve(usable) : undefined
}

/**
 * The look before any edits, from the light that the sensor measured to the light on the screen.
 * Sensors record light evenly, which looks dark and flat. These points are close to the JPEG that
 * the camera of the example makes. Adobe's own curve is not used here, so photos look a bit
 * different in Camera Raw.
 */
const BASE_POINTS: Points = [
  [0, 0],
  [0.005, 0.0042],
  [0.01, 0.0105],
  [0.02, 0.028],
  [0.04, 0.075],
  [0.08, 0.185],
  [0.12, 0.29],
  [0.18, 0.425],
  [0.3, 0.635],
  [0.5, 0.82],
  [0.7, 0.915],
  [0.85, 0.96],
  [1, 1]
]

const perceptual = (light: number) => light ** (1 / 2.2)

/** Smoothest when it is calculated on the scale that the eye sees. */
const base = monotoneCurve(BASE_POINTS.map(([x, y]) => [perceptual(x), perceptual(y)]))

export const baseCurve: Curve = (light) => base(perceptual(Math.min(1, Math.max(0, light)))) ** 2.2
