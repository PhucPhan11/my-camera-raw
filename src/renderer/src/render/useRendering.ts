import { useEffect, useState } from 'react'
import { cameraProfile, type CameraProfile } from '../../../shared/color/camera'
import { lumaOf, type Develop } from '../../../shared/color/develop'
import type { Orientation } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'
import { decodeRaw } from './decode'
import { Renderer, uprightSize, type View, type Warnings } from './renderer'

/** Moving quickly through photos does not decode every one of them. */
const DECODE_DELAY_MS = 150

export interface DecodedPhoto {
  canvas: HTMLCanvasElement
  /** The size of the upright photo. */
  size: PixelSize
  profile: CameraProfile
  draw: (view: View, develop: Develop, warnings: Warnings) => void
  /** Small pixels of the whole photo, for charts. Missing if the photo was closed. */
  measure: (develop: Develop) => Uint8Array | undefined
}

export type Rendering =
  { status: 'loading' } | { status: 'ready'; photo: DecodedPhoto } | { status: 'failed' }

let shared: Renderer | undefined

/** The graphics card can take everything back, for example when the computer sleeps. */
function getRenderer(): Renderer {
  if (!shared || shared.isLost) shared = new Renderer(document.createElement('canvas'))
  return shared
}

/** Decodes a RAW photo. Its ID must not change, so give the component another key instead. */
export function useRendering(id: string, orientation: Orientation, isRaw: boolean): Rendering {
  const [rendering, setRendering] = useState<Rendering>({ status: 'loading' })

  useEffect(() => {
    if (!isRaw) return
    const stop = new AbortController()
    const { signal } = stop
    const fail = () => setRendering({ status: 'failed' })

    async function load() {
      const file = await window.api.getRaw(id)
      if (signal.aborted) return
      const sensor = await decodeRaw(file, signal)
      if (signal.aborted) return
      const profile = cameraProfile(sensor.colors)
      if (!profile) throw new Error('The colors of the camera make no sense')
      const renderer = getRenderer()
      renderer.load(sensor, orientation, lumaOf(profile))
      signal.addEventListener('abort', () => renderer.unload())
      renderer.canvas.addEventListener('webglcontextlost', fail, { signal })
      setRendering({
        status: 'ready',
        photo: {
          canvas: renderer.canvas,
          size: uprightSize(sensor.crop, orientation),
          profile,
          // The renderer can already have the next photo.
          draw: (...values) => signal.aborted || renderer.draw(...values),
          measure: (develop) => (signal.aborted ? undefined : renderer.measure(develop))
        }
      })
    }

    const timer = setTimeout(() => {
      load().catch((error: unknown) => {
        if (signal.aborted) return
        console.warn('Cannot decode the photo.', error)
        fail()
      })
    }, DECODE_DELAY_MS)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [id, orientation, isRaw])

  return rendering
}
