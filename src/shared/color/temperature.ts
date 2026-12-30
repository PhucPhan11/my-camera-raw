import type { Chromaticity } from './spaces'

/** The color of a light, as Camera Raw describes it. */
export interface WhitePoint {
  /** In kelvin. Higher values make the photo warmer. */
  temperature: number
  /** Distance from the colors of a glowing body. Positive values make the photo more magenta. */
  tint: number
}

/**
 * Robertson's table: for a temperature in mired (one million divided by kelvin), the color of a
 * glowing body in the CIE 1960 diagram, and the slope of the line with the same temperature.
 * See Wyszecki and Stiles, Color Science, 1982.
 */
const LINES: readonly (readonly [mired: number, u: number, v: number, slope: number])[] = [
  [0, 0.18006, 0.26352, -0.24341],
  [10, 0.18066, 0.26589, -0.25479],
  [20, 0.18133, 0.26846, -0.26876],
  [30, 0.18208, 0.27119, -0.28539],
  [40, 0.18293, 0.27407, -0.3047],
  [50, 0.18388, 0.27709, -0.32675],
  [60, 0.18494, 0.28021, -0.35156],
  [70, 0.18611, 0.28342, -0.37915],
  [80, 0.1874, 0.28668, -0.40955],
  [90, 0.1888, 0.28997, -0.44278],
  [100, 0.19032, 0.29326, -0.47888],
  [125, 0.19462, 0.30141, -0.58204],
  [150, 0.19962, 0.30921, -0.70471],
  [175, 0.20525, 0.31647, -0.84901],
  [200, 0.21142, 0.32312, -1.0182],
  [225, 0.21807, 0.32909, -1.2168],
  [250, 0.22511, 0.33439, -1.4512],
  [275, 0.23247, 0.33904, -1.7298],
  [300, 0.2401, 0.34308, -2.0637],
  [325, 0.24792, 0.34655, -2.4681],
  [350, 0.25591, 0.34951, -2.9641],
  [375, 0.264, 0.352, -3.5814],
  [400, 0.27218, 0.35407, -4.3633],
  [425, 0.28039, 0.35577, -5.3762],
  [450, 0.28863, 0.35714, -6.7262],
  [475, 0.29685, 0.35823, -8.5955],
  [500, 0.30505, 0.35907, -11.324],
  [525, 0.3132, 0.35968, -15.628],
  [550, 0.32129, 0.36011, -23.325],
  [575, 0.32931, 0.36038, -40.77],
  [600, 0.33724, 0.36051, -116.45]
]

/** How far one unit of tint is in the diagram. Adobe's DNG software uses the same scale. */
const TINT_SCALE = -3000

/** The color of the glowing body at a temperature, and the direction in which tint moves. */
function lineAt(mired: number) {
  const limited = Math.min(600, Math.max(0, mired))
  const index = Math.max(
    1,
    LINES.findIndex(([value]) => value >= limited)
  )
  const [fromMired, u0, v0, slope0] = LINES[index - 1] ?? [0, 0, 0, 0]
  const [toMired, u1, v1, slope1] = LINES[index] ?? [1, 0, 0, 0]
  const part = (limited - fromMired) / (toMired - fromMired)
  const [du0, dv0] = unit(1, slope0)
  const [du1, dv1] = unit(1, slope1)
  const [du, dv] = unit(mix(du0, du1, part), mix(dv0, dv1, part))
  return { u: mix(u0, u1, part), v: mix(v0, v1, part), du, dv }
}

export function toWhite({ temperature, tint }: WhitePoint): Chromaticity {
  const line = lineAt(1e6 / temperature)
  const u = line.u + (line.du * tint) / TINT_SCALE
  const v = line.v + (line.dv * tint) / TINT_SCALE
  return [(1.5 * u) / (u - 4 * v + 2), v / (u - 4 * v + 2)]
}

export function fromWhite([x, y]: Chromaticity): WhitePoint {
  const u = (2 * x) / (1.5 - x + 6 * y)
  const v = (3 * y) / (1.5 - x + 6 * y)
  /** On which side of the line with this temperature the color is. Zero on the line itself. */
  const side = (mired: number) => {
    const line = lineAt(mired)
    return (v - line.v) * line.du - (u - line.u) * line.dv
  }
  let low = 0
  let high = 600
  for (let step = 0; step < 50; step++) {
    const middle = (low + high) / 2
    if (side(middle) > 0) low = middle
    else high = middle
  }
  const mired = Math.max(1, (low + high) / 2)
  const line = lineAt(mired)
  return {
    temperature: 1e6 / mired,
    tint: ((u - line.u) * line.du + (v - line.v) * line.dv) * TINT_SCALE
  }
}

const mix = (a: number, b: number, part: number): number => a + (b - a) * part

function unit(x: number, y: number): [number, number] {
  const length = Math.hypot(x, y)
  return [x / length, y / length]
}
