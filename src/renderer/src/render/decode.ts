import type { RawFile } from '../../../shared/api'
import type { DecodeRequest, DecodeResponse, SensorData } from './sensor-data'

/** Even large photos take a few seconds. A damaged one could keep the decoder busy forever. */
const MAX_DECODE_MS = 60_000

/** Every photo gets a new worker. Stopping it is the only way to give its memory back. */
export function decodeRaw({ bytes, crop }: RawFile, signal: AbortSignal): Promise<SensorData> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const worker = new Worker(new URL('./decode.worker.ts', import.meta.url), { type: 'module' })
    const finish = (then: () => void) => {
      worker.terminate()
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      then()
    }
    const timer = setTimeout(
      () => finish(() => reject(new Error('Decoding took too long'))),
      MAX_DECODE_MS
    )
    const onAbort = () => finish(() => reject(new Error('Stopped')))
    signal.addEventListener('abort', onAbort)
    worker.addEventListener('message', ({ data }: MessageEvent<DecodeResponse>) => {
      finish(() => ('sensor' in data ? resolve(data.sensor) : reject(new Error(data.error))))
    })
    // Also when the worker cannot be loaded, or runs out of memory.
    worker.addEventListener('error', () => finish(() => reject(new Error('The decoder stopped'))))

    const { buffer, byteLength } = bytes
    const isWhole = buffer instanceof ArrayBuffer && byteLength === buffer.byteLength
    const file = isWhole ? buffer : new Uint8Array(bytes).buffer
    const request: DecodeRequest = { bytes: file, crop }
    worker.postMessage(request, [file])
  })
}
