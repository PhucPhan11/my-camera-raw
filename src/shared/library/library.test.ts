import { describe, expect, it } from 'vitest'
import { layOut, positionOf, visibleRange } from './layout'
import { keepShown, move, NO_SELECTION, select, selectAll, type Selection } from './selection'
import { sortPhotos } from './sort'

const ORDER = ['a', 'b', 'c', 'd', 'e']
const picked = ({ selected }: Selection) => [...selected].join('')

describe('sortPhotos', () => {
  const photo = (fileName: string) => ({ id: fileName, fileName })
  const photos = ['IMG_10.ARW', 'img_9.arw', 'IMG_1.JPG', 'B.ARW'].map(photo)
  const names = (order: 'name' | 'time', times: Record<string, string>) =>
    sortPhotos(
      photos,
      order,
      new Map(Object.entries(times).map(([id, capturedAt]) => [id, { id, capturedAt }]))
    ).map(({ fileName }) => fileName)

  it('sorts names with numbers like people do', () => {
    expect(names('name', {})).toEqual(['B.ARW', 'IMG_1.JPG', 'img_9.arw', 'IMG_10.ARW'])
  })

  it('sorts by capture time, with unknown times last', () => {
    const times = {
      'IMG_10.ARW': '2026-01-01 10:00:00',
      'IMG_1.JPG': '2026-01-01 10:00:00',
      'B.ARW': '2026-01-02 09:00:00'
    }
    expect(names('time', times)).toEqual(['IMG_1.JPG', 'IMG_10.ARW', 'B.ARW', 'img_9.arw'])
  })
})

describe('selection', () => {
  it('selects one photo, adds others and selects ranges in both directions', () => {
    const one = select(ORDER, NO_SELECTION, 'c', 'single')
    expect(picked(one)).toBe('c')
    expect(picked(select(ORDER, one, 'e', 'range'))).toBe('cde')
    const range = select(ORDER, select(ORDER, one, 'e', 'range'), 'a', 'range')
    expect(picked(range)).toBe('abc')
    expect(range.active).toBe('a')
    const two = select(ORDER, one, 'e', 'toggle')
    expect(picked(two)).toBe('ce')
    expect(picked(select(ORDER, two, 'c', 'toggle'))).toBe('e')
  })

  it('moves with the keyboard, and stops at the ends', () => {
    const start = move(ORDER, NO_SELECTION, 1, false)
    expect(start.active).toBe('a')
    expect(move(ORDER, start, -1, false).active).toBe('a')
    expect(move(ORDER, start, 99, false).active).toBe('e')
    const extended = move(ORDER, move(ORDER, start, 1, true), 1, true)
    expect(picked(extended)).toBe('abc')
    expect(picked(move(ORDER, extended, -1, true))).toBe('ab')
    expect(move([], NO_SELECTION, 1, false)).toEqual(NO_SELECTION)
  })

  it('selects all photos that are shown', () => {
    expect(picked(selectAll(['b', 'd'], NO_SELECTION))).toBe('bd')
  })

  it('goes on with the next photo when the active one disappears', () => {
    const at = (id: string) => select(ORDER, NO_SELECTION, id, 'single')
    expect(keepShown(ORDER, ['a', 'd', 'e'], at('b'))).toMatchObject({ active: 'd', anchor: 'd' })
    expect(keepShown(ORDER, ['a', 'b'], at('e')).active).toBe('b')
    expect(keepShown(ORDER, [], at('e'))).toMatchObject({ active: undefined })
    expect(picked(keepShown(ORDER, ['b', 'c'], selectAll(ORDER, at('b'))))).toBe('bc')
  })
})

describe('layout', () => {
  const view = { width: 1000, height: 600 }

  it('draws only a small part of a long grid', () => {
    const grid = layOut('grid', 500, view)
    expect(grid).toMatchObject({ columns: 5, cell: { width: 200, height: 186 } })
    expect(grid.total.height).toBe(100 * 186)
    expect(visibleRange(grid, 500, 0, view)).toEqual({ start: 0, end: 30 })
    expect(visibleRange(grid, 500, 50 * 186, view)).toEqual({ start: 240, end: 280 })
    expect(visibleRange(grid, 500, 1e6, view)).toEqual({ start: 500, end: 500 })
    expect(positionOf(7, grid)).toEqual({ x: 400, y: 186 })
  })

  it('draws only a small part of a filmstrip', () => {
    const strip = layOut('strip', 500, { width: 1000, height: 90 })
    expect(strip.total.width).toBe(500 * 116)
    expect(visibleRange(strip, 500, 11600, { width: 1000, height: 90 })).toEqual({
      start: 96,
      end: 113
    })
    expect(positionOf(100, strip)).toEqual({ x: 11600, y: 0 })
  })

  it('works before the size of the window is known, and in very narrow ones', () => {
    expect(layOut('grid', 3, { width: 0, height: 0 }).columns).toBe(1)
    expect(layOut('strip', 0, { width: 0, height: 0 }).total.width).toBe(0)
  })
})
