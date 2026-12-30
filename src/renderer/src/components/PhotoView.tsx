import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { OpenedFile, OpenedPhoto } from '../../../shared/api'
import { NEUTRAL, prepareDevelop } from '../../../shared/color/develop'
import { lookOf } from '../../../shared/color/look'
import type { WhitePoint } from '../../../shared/color/temperature'
import { ORIENTATION_TRANSFORMS } from '../../../shared/photo/orientation'
import type { Setting } from '../../../shared/xmp/values'
import { uprightSize } from '../render/renderer'
import { useRendering, type Rendering } from '../render/useRendering'
import { useSize } from '../useSize'
import { DecodedView } from './DecodedView'

type Zoom = 'fit' | 'full'
type Preview = { url: string } | { error: true }

const NOTES: Record<Rendering['status'], string> = {
  loading: 'Preview from the camera. Decoding the RAW photo…',
  ready: 'Settings marked ○ are not shown yet.',
  failed: 'Preview from the camera. This RAW photo cannot be decoded.'
}

/**
 * Shows a photo, fitted to the window or at 100%, where it can be dragged. For a RAW photo, this
 * is the preview of the camera until the photo is decoded.
 */
export function PhotoView({
  file,
  photo: { orientation, size: previewSize, info },
  settings,
  onDecoded
}: {
  file: OpenedFile
  photo: OpenedPhoto
  /** The settings as they are now. */
  settings: readonly Setting[]
  /** Called with the light that the camera assumed. */
  onDecoded: (asShot: WhitePoint) => void
}) {
  const isRaw = file.kind === 'raw'
  const preview = usePreview(file.id)
  const rendering = useRendering(file.id, orientation, isRaw)
  const decoded = rendering.status === 'ready' ? rendering.photo : undefined
  const frame = useRef<HTMLDivElement>(null)
  const frameSize = useSize(frame)
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [failed, setFailed] = useState(false)
  const [isBefore, setIsBefore] = useState(false)
  const drag = useRef<{ x: number; y: number }>(undefined)

  // The full size is used from the start, so that nothing moves when the photo is decoded.
  const size = isRaw && rendering.status !== 'failed' ? (info.size ?? previewSize) : previewSize
  const upright = decoded?.size ?? uprightSize(size, orientation)
  // At 100%, one pixel of the photo is one pixel of the screen.
  const full = 1 / window.devicePixelRatio
  const fit = frameSize
    ? Math.min(full, frameSize.width / upright.width, frameSize.height / upright.height)
    : 0
  const scale = zoom === 'fit' ? fit : full

  const develop = useMemo(
    () =>
      decoded &&
      prepareDevelop(
        isBefore ? NEUTRAL : lookOf(settings, decoded.profile.asShot),
        decoded.profile
      ),
    [decoded, settings, isBefore]
  )
  useBeforeKey(setIsBefore)

  const asShot = decoded?.profile.asShot
  useEffect(() => {
    if (asShot) onDecoded(asShot)
  }, [asShot, onDecoded])

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (zoom !== 'full' || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY }
  }
  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    event.currentTarget.scrollLeft -= event.clientX - drag.current.x
    event.currentTarget.scrollTop -= event.clientY - drag.current.y
    drag.current = { x: event.clientX, y: event.clientY }
  }
  const endDrag = () => {
    drag.current = undefined
  }

  const hasError = failed || (preview !== undefined && 'error' in preview)

  return (
    <section className="photo" aria-label="Photo">
      <div
        ref={frame}
        className={`photo-frame zoom-${zoom}`}
        // Lets the arrow keys scroll the photo at 100%.
        tabIndex={0}
        role="group"
        aria-label="Photo area"
        onDoubleClick={() => setZoom(zoom === 'fit' ? 'full' : 'fit')}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        {decoded && develop && frameSize ? (
          <div
            className="photo-stage"
            style={{ width: upright.width * scale, height: upright.height * scale }}
          >
            <DecodedView
              photo={decoded}
              develop={develop}
              frame={frame}
              frameSize={frameSize}
              scale={scale}
              isFit={zoom === 'fit'}
              label={file.fileName}
            />
          </div>
        ) : hasError ? (
          <p className="photo-message" role="alert">
            The preview of this photo can&apos;t be shown.
          </p>
        ) : (
          preview &&
          'url' in preview && (
            <div
              className="photo-stage"
              style={{ width: upright.width * scale, height: upright.height * scale }}
            >
              <img
                src={preview.url}
                alt={file.fileName}
                draggable={false}
                onError={() => setFailed(true)}
                style={{
                  width: size.width * scale,
                  height: size.height * scale,
                  transform:
                    orientation === 1
                      ? 'translate(-50%, -50%)'
                      : `translate(-50%, -50%) ${ORIENTATION_TRANSFORMS[orientation]}`
                }}
              />
            </div>
          )
        )}
        {!preview && !decoded && <p className="photo-message">Loading…</p>}
      </div>
      <div className="photo-tools" role="group" aria-label="Zoom">
        <button type="button" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
          Fit
        </button>
        <button type="button" aria-pressed={zoom === 'full'} onClick={() => setZoom('full')}>
          100%
        </button>
        {decoded && (
          <button
            type="button"
            className="before"
            aria-pressed={isBefore}
            title="Show the photo without any settings (hold B)"
            onClick={() => setIsBefore(!isBefore)}
          >
            Before
          </button>
        )}
        {isRaw && <span>{NOTES[rendering.status]}</span>}
      </div>
    </section>
  )
}

/** Shows the photo without settings while a key is held. */
function useBeforeKey(setIsBefore: (isBefore: boolean) => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { target, type, repeat, ctrlKey, altKey, metaKey } = event
      // The position of the key, because some keyboard layouts have another letter there.
      if (event.code !== 'KeyB' || repeat || ctrlKey || altKey || metaKey) return
      const isTyping = target instanceof HTMLInputElement && target.type === 'text'
      if (!isTyping) setIsBefore(type === 'keydown')
    }
    const release = () => setIsBefore(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    // Another window gets the key when it is released there.
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('blur', release)
    }
  }, [setIsBefore])
}

function usePreview(id: string): Preview | undefined {
  const [preview, setPreview] = useState<Preview>()

  useEffect(() => {
    let isCurrent = true
    let url: string | undefined
    window.api.getPreview(id).then(
      (bytes) => {
        if (!isCurrent) return
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))
        setPreview({ url })
      },
      () => isCurrent && setPreview({ error: true })
    )
    return () => {
      isCurrent = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [id])

  return preview
}
