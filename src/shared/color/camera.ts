import { apply, diagonal, invert, multiply, type Matrix, type Vector } from './matrix'
import { adapt, PRO_PHOTO, toChromaticity, toXyz } from './spaces'
import { fromWhite, toWhite, type WhitePoint } from './temperature'

/** What is known about the colors of a RAW photo. */
export interface CameraColors {
  /** From XYZ to the camera's own red, green and blue. Adobe publishes one for each camera. */
  fromXyz: Matrix
  /** What the camera multiplied each color with to make gray look gray. Green is 1. */
  asShot: Vector
}

/** Converts colors of a camera, which were already multiplied with `asShot`. */
export interface CameraProfile {
  /** The light that the camera assumed. */
  asShot: WhitePoint
  /** To linear ProPhoto RGB, with the given light shown as white. */
  toProPhoto: (light: WhitePoint) => Matrix
}

/** `undefined` if the values in the file make no sense. */
export function cameraProfile({ fromXyz, asShot }: CameraColors): CameraProfile | undefined {
  const toCameraXyz = invert(fromXyz)
  const fromProfile = invert(PRO_PHOTO.toXyz)
  if (!toCameraXyz || !fromProfile || !asShot.every((value) => value > 0 && value < 100)) {
    return undefined
  }
  const divide: Vector = [1 / asShot[0], 1 / asShot[1], 1 / asShot[2]]
  const white = toChromaticity(apply(toCameraXyz, divide))
  if (!white.every((value) => value > 0.05 && value < 0.9)) return undefined

  return {
    asShot: fromWhite(white),
    toProPhoto(light) {
      const chromaticity = toWhite(light)
      // Green keeps its brightness, so a warmer photo does not become darker.
      const [, green] = apply(fromXyz, toXyz(chromaticity))
      const scale = green
      return multiply(
        fromProfile,
        adapt(chromaticity, PRO_PHOTO.white),
        toCameraXyz,
        diagonal([divide[0] * scale, divide[1] * scale, divide[2] * scale])
      )
    }
  }
}
