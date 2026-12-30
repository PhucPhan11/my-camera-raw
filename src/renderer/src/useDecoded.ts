import { useCallback, useState } from 'react'
import type { Edits } from '../../shared/edit/edits'
import { formatNumber } from '../../shared/edit/numbers'
import type { DecodedPhoto } from './render/useRendering'

export interface Decoded {
  photo: DecodedPhoto
  /** The light that the camera assumed: where the sliders start, and as text for the file. */
  starts: { Temperature: number; Tint: number }
  asShot: Edits
}

/** Keeps the decoded photo of the open file, which the photo view reports. */
export function useDecoded(
  fileId: string | undefined
): [Decoded | undefined, (photo: DecodedPhoto) => void] {
  const [decoded, setDecoded] = useState<Decoded & { fileId: string }>()

  const onDecoded = useCallback(
    (photo: DecodedPhoto) => {
      if (fileId === undefined) return
      const { temperature, tint } = photo.profile.asShot
      // Camera Raw rounds them in the same way.
      const starts = { Temperature: Math.round(temperature / 50) * 50, Tint: Math.round(tint) }
      const asShot = {
        Temperature: String(starts.Temperature),
        Tint: formatNumber(starts.Tint, { min: -150, max: 150 })
      }
      setDecoded({ fileId, photo, starts, asShot })
    },
    [fileId]
  )
  return [decoded?.fileId === fileId ? decoded : undefined, onDecoded]
}
