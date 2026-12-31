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

/**
 * Copies a JPEG so that browsers do not see its EXIF data. They turn a JPEG that has an orientation,
 * and ignore `imageOrientation: 'none'`. See docs/failures/jpeg-turned-twice.md.
 */
export function hideExif(jpeg: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(jpeg)
  const view = new DataView(copy.buffer)
  let at = 2
  while (at + 8 <= copy.length && copy[at] === 0xff) {
    const marker = copy[at + 1]
    if (marker === 0xff) {
      at += 1
      continue
    }
    // The picture starts here.
    if (marker === 0xda || marker === 0xd9) break
    // Without its name, "Exif", it is data that nobody knows.
    if (marker === 0xe1 && view.getUint32(at + 4) === 0x45786966) copy[at + 4] = 0
    at += 2 + view.getUint16(at + 2)
  }
  return copy
}
