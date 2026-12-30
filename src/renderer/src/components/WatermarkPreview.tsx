import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { OpenedFile } from '../../../shared/api'
import { prepareDevelop } from '../../../shared/color/develop'
import { lookOf } from '../../../shared/color/look'
import { exportSize } from '../../../shared/export/options'
import { blendMarks } from '../../../shared/export/watermark'
import type { Setting } from '../../../shared/xmp/values'
import type { Marker } from '../render/marks'
import { MEASURED_SIZE } from '../render/renderer'
import { drawUpright } from '../render/upright'
import type { DecodedPhoto } from '../render/useRendering'
import { readPhoto, type ExportTarget } from '../useExport'

/** The photo that is open, with its settings as they are now. */
export interface OpenPhoto {
  file: OpenedFile
  settings: readonly Setting[]
  /** Missing until it is decoded. */
  decoded?: DecodedPhoto
}

/**
 * Shows a photo with the watermark. The marks are drawn and mixed in by the same code as in the
 * export. Their sizes depend on the picture, so they look the same in this small one.
 */
export function WatermarkPreview({
  target,
  open,
  marker
}: {
  target: ExportTarget
  open?: OpenPhoto
  marker: Marker
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  // `null` means that there is nothing to show.
  const [photo, setPhoto] = useState<ImageData | null>()
  // The dialog keeps the photo that it was opened with.
  const [start] = useState({ target, open })

  useEffect(() => {
    let isCurrent = true
    readPicture(start.target, start.open).then(
      (picture) => isCurrent && setPhoto(picture),
      () => isCurrent && setPhoto(null)
    )
    return () => {
      isCurrent = false
    }
  }, [start])

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!photo || !context) return
    const { width, height } = photo
    const values = new Uint8ClampedArray(photo.data)
    const marks = marker.marksFor(photo, 'srgb')
    blendMarks(values, { width, firstRow: 0, rows: height }, marks)
    context.putImageData(new ImageData(values, width, height), 0, 0)
  }, [photo, marker])

  return (
    <div className="watermark-preview">
      {photo ? (
        <canvas
          ref={canvas}
          width={photo.width}
          height={photo.height}
          role="img"
          aria-label={`Preview of ${target.fileName}`}
        />
      ) : (
        <p>{photo === null ? 'This photo has no preview.' : 'Loading…'}</p>
      )}
    </div>
  )
}

/** A small, upright picture: with the settings if the photo is decoded, else from the camera. */
async function readPicture(target: ExportTarget, open: OpenPhoto | undefined): Promise<ImageData> {
  if (open?.decoded && open.file.id === target.id) {
    const { profile, size, measure } = open.decoded
    const pixels = measure(prepareDevelop(lookOf(open.settings, profile.asShot), profile))
    const { width, height } = exportSize(size, MEASURED_SIZE)
    if (pixels) return new ImageData(new Uint8ClampedArray(pixels), width, height)
  }
  const photo = (await readPhoto(target, open))?.file.photo
  if (!photo) throw new Error('The photo cannot be read')
  const bytes = await window.api.getPreview(target.id)
  const image = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }), {
    imageOrientation: 'none'
  })
  try {
    const size = exportSize(image, MEASURED_SIZE)
    const { canvas, context } = drawUpright(image, photo.orientation, size, 'srgb')
    return context.getImageData(0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
}
