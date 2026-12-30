import type { CameraColors } from '../../../shared/color/camera'
import type { Crop } from '../../../shared/photo/sensor'

/** What the sensor measured. Every pixel has only one color, in a pattern that repeats. */
export interface SensorData {
  values: Uint16Array<ArrayBuffer>
  width: number
  height: number
  /** The colors of the first two pixels of the first two rows: 0 is red, 1 green and 2 blue. */
  pattern: Four
  /** The values without any light, for the same four pixels. */
  black: Four
  /** The value at which a pixel cannot measure more light. */
  white: number
  colors: CameraColors
  crop: Crop
}

export type Four = readonly [number, number, number, number]

export type DecodeRequest = { bytes: ArrayBuffer; crop: Crop | undefined }
export type DecodeResponse = { sensor: SensorData } | { error: string }
