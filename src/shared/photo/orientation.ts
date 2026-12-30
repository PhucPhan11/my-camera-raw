/** The EXIF orientation: how a stored image must be turned to be shown upright. */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export function toOrientation(value: number | undefined): Orientation {
  return value !== undefined && Number.isInteger(value) && value >= 1 && value <= 8
    ? (value as Orientation)
    : 1
}

/** CSS transforms, applied from right to left: mirror first, then turn. */
export const ORIENTATION_TRANSFORMS: Readonly<Record<Orientation, string>> = {
  1: 'none',
  2: 'scaleX(-1)',
  3: 'rotate(180deg)',
  4: 'scaleY(-1)',
  5: 'rotate(270deg) scaleX(-1)',
  6: 'rotate(90deg)',
  7: 'rotate(90deg) scaleX(-1)',
  8: 'rotate(270deg)'
}

/** Whether width and height change places when the image is turned upright. */
export const swapsSides = (orientation: Orientation): boolean => orientation >= 5
