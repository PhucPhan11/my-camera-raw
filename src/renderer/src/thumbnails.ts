import { useEffect, useState } from 'react'
import { exportSize } from '../../shared/export/options'
import { drawUpright } from './render/upright'
import { ThumbnailCache } from './thumbnail-cache'

/** Length of the longer side in pixels. Sharp enough for a grid cell on a 2x screen. */
const LONG_SIDE = 320

/** A thumbnail takes about 20 KB, so this is about 12 MB. */
const cache = new ThumbnailCache(makeThumbnail, (url) => URL.revokeObjectURL(url), {
  limit: 600,
  parallel: 4
})

/** The address of a small, upright picture. `null` means that the photo has no usable preview. */
export function useThumbnail(id: string): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(() => cache.peek(id))
  useEffect(() => cache.request(id, (ready) => setUrl(ready ?? null)), [id])
  return url
}

async function makeThumbnail(id: string): Promise<string> {
  const { jpeg, orientation } = await window.api.getThumbnail(id)
  // The browser decodes this outside of the page's thread, so scrolling stays smooth.
  const image = await createImageBitmap(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), {
    imageOrientation: 'none'
  })
  try {
    const { canvas } = drawUpright(image, orientation, exportSize(image, LONG_SIDE), 'srgb')
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }))
  } finally {
    image.close()
  }
}
