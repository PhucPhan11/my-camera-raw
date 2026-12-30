import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import type { Develop } from '../../../shared/color/develop'
import type { PixelSize } from '../../../shared/photo/read'
import type { View, Warnings } from '../render/renderer'
import type { DecodedPhoto } from '../render/useRendering'

/**
 * Draws a decoded photo. At 100% it only draws the part that can be seen, and stays in place
 * while the photo is scrolled.
 */
export function DecodedView({
  photo,
  develop,
  warnings,
  frame,
  frameSize,
  scale,
  isFit,
  label
}: {
  photo: DecodedPhoto
  develop: Develop
  warnings: Warnings
  frame: RefObject<HTMLElement | null>
  frameSize: PixelSize
  /** Size of a photo pixel on the page. */
  scale: number
  isFit: boolean
  label: string
}) {
  const holder = useRef<HTMLDivElement>(null)
  const { canvas, size, draw } = photo

  // Before the browser paints, so that there is never an empty picture.
  useLayoutEffect(() => {
    holder.current?.append(canvas)
  }, [canvas])

  const redraw = () => {
    const ratio = window.devicePixelRatio
    const { scrollLeft = 0, scrollTop = 0 } = frame.current ?? {}
    const view = isFit
      ? fitView(size, scale * ratio)
      : fullView(size, frameSize, { x: scrollLeft, y: scrollTop }, ratio)
    draw(view, develop, warnings)
  }
  const latest = useRef(redraw)
  useLayoutEffect(() => {
    latest.current = redraw
    redraw()
  })

  useEffect(() => {
    const element = frame.current
    const onScroll = () => latest.current()
    element?.addEventListener('scroll', onScroll)
    return () => element?.removeEventListener('scroll', onScroll)
  }, [frame])

  return <div ref={holder} className="decoded" role="img" aria-label={label} />
}

function fitView({ width, height }: PixelSize, scale: number): View {
  return {
    region: { x: 0, y: 0, width, height },
    size: {
      width: Math.max(1, Math.round(width * scale)),
      height: Math.max(1, Math.round(height * scale))
    }
  }
}

function fullView(
  photo: PixelSize,
  frame: PixelSize,
  scroll: { x: number; y: number },
  ratio: number
): View {
  const along = (length: number, visible: number, scrolled: number) => {
    const shown = Math.max(1, Math.min(length, Math.ceil(visible * ratio)))
    return { shown, start: Math.min(length - shown, Math.max(0, Math.round(scrolled * ratio))) }
  }
  const x = along(photo.width, frame.width, scroll.x)
  const y = along(photo.height, frame.height, scroll.y)
  const size = { width: x.shown, height: y.shown }
  return { region: { x: x.start, y: y.start, ...size }, size }
}
