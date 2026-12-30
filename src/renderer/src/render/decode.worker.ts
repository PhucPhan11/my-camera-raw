import { LibRaw } from '@colorhythm/libraw-wasm'
import { diagonal, invert, multiply, type Matrix, type Vector } from '../../../shared/color/matrix'
import { SRGB } from '../../../shared/color/spaces'
import type { DecodeRequest, DecodeResponse, Four, SensorData } from './sensor-data'

/**
 * Decodes one RAW photo. It runs in a worker, so that the page does not freeze, and so that a
 * damaged photo can at most stop this worker. LibRaw is only used here.
 */
self.addEventListener('message', ({ data }: MessageEvent<DecodeRequest>) => {
  decode(data).then(
    (sensor) => respond({ sensor }, [sensor.values.buffer]),
    (error: unknown) => respond({ error: error instanceof Error ? error.message : 'Unknown' })
  )
})

function respond(response: DecodeResponse, transfer: Transferable[] = []): void {
  self.postMessage(response, { transfer })
}

async function decode({ bytes, crop }: DecodeRequest): Promise<SensorData> {
  const libraw = new LibRaw()
  // It becomes ready a moment after its own promise.
  while (libraw.status !== 'ready') await libraw.waitUntilReady()
  libraw.open(bytes)
  libraw.unpack()

  const width = libraw.getRawWidth()
  const height = libraw.getRawHeight()
  const values = libraw.getRawImage()
  if (values?.length !== width * height) throw new Error('No sensor data')

  // LibRaw counts from the first visible pixel, and not from the first one in the file.
  const [left, top] = [libraw.getLeftMargin(), libraw.getTopMargin()]
  const colors = four((i) => libraw.color(((i >> 1) + top) & 1, ((i & 1) + left) & 1))
  const pattern = colors.map((color) => (color === 3 ? 1 : color)) as unknown as Four
  if (!isBayer(pattern)) throw new Error('This kind of sensor is not supported')

  return {
    values,
    width,
    height,
    pattern,
    black: colors.map((color) => libraw.getBlackLevel(color)) as unknown as Four,
    white: libraw.getColorMaximum(),
    colors: { fromXyz: fromXyz(libraw), asShot: asShot(libraw) },
    crop: crop ?? {
      x: left,
      y: top,
      width: libraw.getActiveWidth(),
      height: libraw.getActiveHeight()
    }
  }
}

const four = (get: (index: number) => number): Four => [get(0), get(1), get(2), get(3)]

const three = (get: (index: number) => number): Vector => [get(0), get(1), get(2)]

/** Two green pixels across from each other, one red and one blue. */
function isBayer([a, b, c, d]: Four): boolean {
  const others = a === 1 && d === 1 ? [b, c] : b === 1 && c === 1 ? [a, d] : []
  return others.includes(0) && others.includes(2)
}

/**
 * LibRaw has the matrix of the camera in different places, depending on the file. This result,
 * which it uses for its own colors, is always there.
 */
function fromXyz(libraw: LibRaw): Matrix {
  const toSrgb: Matrix = [
    three((i) => libraw.getRgbCam(0, i)),
    three((i) => libraw.getRgbCam(1, i)),
    three((i) => libraw.getRgbCam(2, i))
  ]
  const fromSrgb = invert(toSrgb)
  const srgbFromXyz = invert(SRGB.toXyz)
  if (!fromSrgb || !srgbFromXyz) throw new Error('No color matrix')
  return multiply(diagonal(three((i) => 1 / libraw.getPreMul(i))), fromSrgb, srgbFromXyz)
}

function asShot(libraw: LibRaw): Vector {
  const green = libraw.getCamMul(1)
  const values = three((i) => libraw.getCamMul(i) / green)
  // Some files do not say it. LibRaw then has values for daylight.
  if (values.every((value) => value > 0 && value < 100)) return values
  return three((i) => libraw.getPreMul(i) / libraw.getPreMul(1))
}
