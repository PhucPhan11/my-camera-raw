import { useEffect, useState, type RefObject } from 'react'
import type { PixelSize } from '../../shared/photo/read'

/** The inner size of an element, without scrollbars. Missing until it is known. */
export function useSize(element: RefObject<HTMLElement | null>): PixelSize | undefined {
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
