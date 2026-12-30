import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { OpenedFile, OpenedPhoto } from '../../../shared/api'
import { ORIENTATION_TRANSFORMS, swapsSides } from '../../../shared/photo/orientation'
import type { PixelSize } from '../../../shared/photo/read'

type Zoom = 'fit' | 'full'
type Preview = { url: string } | { error: true }

/** Shows the preview of a photo, fitted to the window or at 100%, where it can be dragged. */
export function PhotoView({
  file,
  photo: { orientation, size }
}: {
  file: OpenedFile
  photo: OpenedPhoto
}) {
  const preview = usePreview(file.id)
  const frame = useRef<HTMLDivElement>(null)
  const frameSize = useSize(frame)
  const [zoom, setZoom] = useState<Zoom>('fit')
  const [failed, setFailed] = useState(false)
  const drag = useRef<{ x: number; y: number }>(undefined)

  const upright = swapsSides(orientation) ? turned(size) : size
  // At 100%, one pixel of the photo is one pixel of the screen.
  const full = 1 / window.devicePixelRatio
  const fit = frameSize
    ? Math.min(full, frameSize.width / upright.width, frameSize.height / upright.height)
    : 0
  const scale = zoom === 'fit' ? fit : full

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
        {hasError ? (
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
        {!preview && <p className="photo-message">Loading…</p>}
      </div>
      <div className="photo-tools" role="group" aria-label="Zoom">
        <button type="button" aria-pressed={zoom === 'fit'} onClick={() => setZoom('fit')}>
          Fit
        </button>
        <button type="button" aria-pressed={zoom === 'full'} onClick={() => setZoom('full')}>
          100%
        </button>
        {file.kind === 'raw' && (
          <span>Preview from the camera. Settings do not change it yet.</span>
        )}
      </div>
    </section>
  )
}

const turned = ({ width, height }: PixelSize): PixelSize => ({ width: height, height: width })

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

function useSize(element: { readonly current: HTMLElement | null }): PixelSize | undefined {
  const [size, setSize] = useState<PixelSize>()

  useEffect(() => {
    if (!element.current) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [element])

  return size
}
