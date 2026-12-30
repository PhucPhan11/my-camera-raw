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

/**
 * Finds the place in the stored image that is shown at a place of the upright image. `width` and
 * `height` are those of the stored image.
 */
export function toStored(
  orientation: Orientation,
  { width, height }: { width: number; height: number },
  { x, y }: { x: number; y: number }
): { x: number; y: number } {
  switch (orientation) {
    case 1:
      return { x, y }
    case 2:
      return { x: width - x, y }
    case 3:
      return { x: width - x, y: height - y }
    case 4:
      return { x, y: height - y }
    case 5:
      return { x: y, y: x }
    case 6:
      return { x: y, y: height - x }
    case 7:
      return { x: width - y, y: height - x }
    case 8:
      return { x: width - y, y: x }
  }
}

/** Whether width and height change places when the image is turned upright. */
export const swapsSides = (orientation: Orientation): boolean => orientation >= 5
