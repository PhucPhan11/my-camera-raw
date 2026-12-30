import { useEffect, useState } from 'react'
import { ORIENTATION_TRANSFORMS, swapsSides } from '../../shared/photo/orientation'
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
    const scale = Math.min(1, LONG_SIDE / Math.max(image.width, image.height))
    const width = Math.max(1, Math.round(image.width * scale))
    const height = Math.max(1, Math.round(image.height * scale))
    const canvas = swapsSides(orientation)
      ? new OffscreenCanvas(height, width)
      : new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('No canvas')
    // `willReadFrequently` keeps the canvas out of the graphics memory, which grew to 1 GB without it.
    context.imageSmoothingQuality = 'high'
    context.translate(canvas.width / 2, canvas.height / 2)
    const { a, b, c, d } = new DOMMatrix(ORIENTATION_TRANSFORMS[orientation])
    context.transform(a, b, c, d, 0, 0)
    context.drawImage(image, -width / 2, -height / 2, width, height)
    return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 }))
  } finally {
    image.close()
  }
}
