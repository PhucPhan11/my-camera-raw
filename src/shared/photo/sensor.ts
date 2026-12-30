import type { PixelSize } from './read'
import { assertRange, InvalidPhotoError, type ByteSource } from './source'
import { Tiff, type Directory } from './tiff'

const TAG = {
  width: 0x100,
  height: 0x101,
  photometric: 0x106,
  stripOffsets: 0x111,
  stripLengths: 0x117,
  subdirectories: 0x14a,
  tileOffsets: 0x144,
  tileLengths: 0x145,
  cropOrigin: 0xc61f,
  cropSize: 0xc620
} as const

/** The value of `photometric` for sensor data, where each pixel has only one color. */
const COLOR_FILTER_ARRAY = 32803

/** The part of the sensor data that belongs to the photo. The edges are only for calculations. */
export interface Crop extends PixelSize {
  x: number
  y: number
}

/**
 * Checks that all sensor data of a RAW photo is in the file, and finds its crop. LibRaw decodes a
 * file that is cut off without an error, and leaves the missing part of the photo empty.
 */
export async function readSensorCrop(source: ByteSource): Promise<Crop | undefined> {
  const tiff = await Tiff.open(source)
  const main = await tiff.directories()
  const all: Directory[] = [...main]
  for (const directory of main) {
    all.push(...(await tiff.subdirectories(directory, TAG.subdirectories)))
  }
  for (const directory of all) {
    if ((await tiff.number(directory, TAG.photometric)) !== COLOR_FILTER_ARRAY) continue
    const strips = await tiff.numbers(directory, TAG.stripOffsets)
    const [offsets, lengths] =
      strips.length > 0
        ? [strips, await tiff.numbers(directory, TAG.stripLengths)]
        : [
            await tiff.numbers(directory, TAG.tileOffsets),
            await tiff.numbers(directory, TAG.tileLengths)
          ]
    if (offsets.length === 0) throw new InvalidPhotoError('No sensor data')
    offsets.forEach((offset, index) => assertRange(source.size, offset, lengths[index] ?? 0))

    const [x = 0, y = 0] = await tiff.numbers(directory, TAG.cropOrigin)
    const [width = 0, height = 0] = await tiff.numbers(directory, TAG.cropSize)
    const fullWidth = (await tiff.number(directory, TAG.width)) ?? 0
    const fullHeight = (await tiff.number(directory, TAG.height)) ?? 0
    const isUsable =
      [x, y, width, height].every((value) => Number.isInteger(value) && value >= 0) &&
      width > 0 &&
      height > 0 &&
      x + width <= fullWidth &&
      y + height <= fullHeight
    return isUsable ? { x, y, width, height } : undefined
  }
  throw new InvalidPhotoError('No sensor data')
}
