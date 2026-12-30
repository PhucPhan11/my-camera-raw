import { describe, expect, it } from 'vitest'
import type { CurvePoint } from '../xmp/values'
import { addPoint, LINEAR_CURVE, movePoint, removePoint, toItems } from './curve'

const CURVE: CurvePoint[] = [
  [0, 0],
  [100, 120],
  [255, 255]
]

describe('curve points', () => {
  it('moves a point, but never past its neighbors or out of the graph', () => {
    expect(movePoint(CURVE, 1, [50.4, 60.6])[1]).toEqual([50, 61])
    expect(movePoint(CURVE, 1, [-20, 999])[1]).toEqual([1, 255])
    expect(movePoint(CURVE, 1, [999, -5])[1]).toEqual([254, 0])
    expect(movePoint(CURVE, 0, [-10, 20])[0]).toEqual([0, 20])
    expect(movePoint(CURVE, 2, [300, 200])[2]).toEqual([255, 200])
  })

  it('adds a point in order, if there is room', () => {
    expect(addPoint(CURVE, [180, 200])).toEqual({
      points: [CURVE[0], CURVE[1], [180, 200], CURVE[2]],
      index: 2
    })
    expect(addPoint(CURVE, [100, 5])).toBeUndefined()
    const full = Array.from({ length: 16 }, (_, i): CurvePoint => [i, i])
    expect(addPoint(full, [100, 100])).toBeUndefined()
  })

  it('removes a point, but keeps both ends', () => {
    expect(removePoint(CURVE, 1)).toEqual(LINEAR_CURVE)
    expect(removePoint(CURVE, 0)).toEqual(CURVE)
    expect(removePoint(CURVE, 2)).toEqual(CURVE)
  })

  it('writes the points the way XMP stores them', () => {
    expect(toItems(CURVE)).toEqual(['0, 0', '100, 120', '255, 255'])
  })
})
