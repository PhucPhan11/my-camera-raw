import { useCallback, useEffect, useRef, useState } from 'react'
import type { AddLogoResult } from '../../shared/api'
import type { Logo } from '../../shared/export/logo'
import { DEFAULT_WATERMARK } from '../../shared/export/watermark'

/** The watermark for exports. It is kept for the next start of the app, once `save` was called. */
export function useWatermark() {
  const [watermark, setWatermark] = useState(DEFAULT_WATERMARK)
  /** Before this, a change would be lost when the saved watermark arrives. */
  const [isLoaded, setIsLoaded] = useState(false)
  const saved = useRef(watermark)

  useEffect(() => {
    window.api
      .getWatermark()
      .then((stored) => {
        saved.current = stored
        setWatermark(stored)
      })
      .catch((error: unknown) => console.warn('Cannot read the watermark.', error))
      .finally(() => setIsLoaded(true))
  }, [])

  const save = useCallback(async () => {
    if (saved.current === watermark) return
    await window.api.setWatermark(watermark)
    saved.current = watermark
  }, [watermark])

  return { watermark, setWatermark, save, isLoaded }
}

const ADD_ERRORS: Record<Extract<AddLogoResult, { status: 'failed' }>['error'], string> = {
  'not-a-picture': 'This file is not a PNG, WebP, JPEG, BMP or GIF picture.',
  'too-large': 'This picture is too large for a logo: more than 20 MB or 8192 pixels.',
  unreadable: 'This file cannot be read.',
  unwritable: 'The logo cannot be copied. Check that there is space left.'
}

/** The logos to choose from, and the picture of the chosen one. */
export function useLogos(id: string | undefined, onChoose: (id: string | undefined) => void) {
  const [logos, setLogos] = useState<Logo[]>()
  /** `picture` is missing if it cannot be shown. */
  const [loaded, setLoaded] = useState<{ id: string; picture?: ImageBitmap }>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    // A logo can be added before this list arrives, and then a newer one is there already.
    const show = (first: Logo[]) => setLogos((newer) => newer ?? first)
    window.api.getLogos().then(show, () => show([]))
  }, [])

  useEffect(() => {
    if (id === undefined) return
    let isCurrent = true
    window.api
      .getLogo(id)
      .then((bytes) => createImageBitmap(new Blob([new Uint8Array(bytes)])))
      .then(
        (picture) => isCurrent && setLoaded({ id, picture }),
        () => isCurrent && setLoaded({ id })
      )
    return () => {
      isCurrent = false
    }
  }, [id])

  const current = loaded?.id === id ? loaded : undefined

  return {
    logos: logos ?? [],
    picture: current?.picture,
    /** The file was removed or damaged since it was chosen. */
    isBroken: current !== undefined && current.picture === undefined,
    error,
    choose: (next: string) => {
      setError(undefined)
      onChoose(next)
    },
    add: async () => {
      setError(undefined)
      const result = await window.api
        .addLogo()
        .catch(() => ({ status: 'failed', error: 'unwritable' }) as const)
      if (result.status === 'failed') setError(ADD_ERRORS[result.error])
      if (result.status !== 'added') return
      setLogos(result.logos)
      onChoose(result.id)
    },
    remove: async (removed: string) => {
      setError(undefined)
      try {
        setLogos(await window.api.removeLogo(removed))
        onChoose(undefined)
      } catch {
        setError('The logo cannot be removed.')
      }
    }
  }
}
