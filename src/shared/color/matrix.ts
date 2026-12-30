export type Vector = readonly [number, number, number]
/** Three rows. */
export type Matrix = readonly [Vector, Vector, Vector]

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export const apply = (m: Matrix, v: Vector): Vector => [dot(m[0], v), dot(m[1], v), dot(m[2], v)]

export function transpose(m: Matrix): Matrix {
  const [a, b, c] = m
  return [
    [a[0], b[0], c[0]],
    [a[1], b[1], c[1]],
    [a[2], b[2], c[2]]
  ]
}

/** The matrix that applies the last one first. */
export function multiply(...matrices: readonly [Matrix, ...Matrix[]]): Matrix {
  return matrices.reduce((a, b) => {
    const columns = transpose(b)
    return [apply(columns, a[0]), apply(columns, a[1]), apply(columns, a[2])]
  })
}

export const diagonal = ([x, y, z]: Vector): Matrix => [
  [x, 0, 0],
  [0, y, 0],
  [0, 0, z]
]

const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]

/** `undefined` if the matrix cannot be inverted, which happens with damaged files. */
export function invert(m: Matrix): Matrix | undefined {
  const columns = [cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])] as const
  const determinant = dot(m[0], columns[0])
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) return undefined
  const scale = 1 / determinant
  const [a, b, c] = columns
  return transpose([
    [a[0] * scale, a[1] * scale, a[2] * scale],
    [b[0] * scale, b[1] * scale, b[2] * scale],
    [c[0] * scale, c[1] * scale, c[2] * scale]
  ])
}
