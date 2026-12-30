import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { addPoint, LINEAR_CURVE, movePoint, removePoint, toItems } from '../../../shared/edit/curve'
import type { CurvePoint } from '../../../shared/xmp/values'
import { CURVE_VIEW, CurveShape } from './CurveGraph'

/** How close to a point a press must be to grab it, on the scale of the curve. */
const GRAB_DISTANCE = 14

const ARROWS: Record<string, CurvePoint> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, 1],
  ArrowDown: [0, -1]
}

/** A curve whose points can be dragged, added by pressing elsewhere, and removed. */
export function CurveEditor({
  label,
  points = LINEAR_CURVE,
  onChange
}: {
  label: string
  points?: readonly CurvePoint[]
  onChange: (items: string[]) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [dragged, setDragged] = useState<number>()

  const locate = (event: { clientX: number; clientY: number }): CurvePoint => {
    const matrix = svg.current?.getScreenCTM()?.inverse()
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix)
    return [x, 255 - y]
  }
  const nearest = ([x, y]: CurvePoint): number | undefined => {
    const distances = points.map(([px, py]) => Math.hypot(px - x, py - y))
    const smallest = Math.min(...distances)
    return smallest <= GRAB_DISTANCE ? distances.indexOf(smallest) : undefined
  }

  const press = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = locate(event)
    const index = nearest(at)
    if (index !== undefined) return setDragged(index)
    const added = addPoint(points, at)
    if (!added) return
    onChange(toItems(added.points))
    setDragged(added.index)
  }
  const pressKey = (event: KeyboardEvent, index: number) => {
    const arrow = ARROWS[event.key]
    const [x, y] = points[index] ?? [0, 0]
    if (arrow) {
      const step = event.shiftKey ? 10 : 1
      onChange(toItems(movePoint(points, index, [x + arrow[0] * step, y + arrow[1] * step])))
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      onChange(toItems(removePoint(points, index)))
    } else return
    event.preventDefault()
  }

  return (
    <svg
      ref={svg}
      className="curve curve-editor"
      viewBox={CURVE_VIEW}
      role="group"
      aria-label={label}
      onPointerDown={press}
      // Otherwise the browser selects the text around the curve during a drag.
      onMouseDown={(event) => event.preventDefault()}
      onPointerMove={(event) => {
        if (dragged !== undefined) onChange(toItems(movePoint(points, dragged, locate(event))))
      }}
      onPointerUp={() => setDragged(undefined)}
      onPointerCancel={() => setDragged(undefined)}
      onDoubleClick={(event) => {
        const index = nearest(locate(event))
        if (index !== undefined) onChange(toItems(removePoint(points, index)))
      }}
    >
      <CurveShape points={points} />
      {points.map(([x, y], index) => (
        <circle
          key={index}
          className="curve-point"
          cx={x}
          cy={255 - y}
          r="6"
          tabIndex={0}
          role="slider"
          aria-label={`Point ${index + 1}`}
          aria-valuemin={0}
          aria-valuemax={255}
          aria-valuenow={y}
          aria-valuetext={`${x}, ${y}`}
          onKeyDown={(event) => pressKey(event, index)}
        />
      ))}
    </svg>
  )
}
