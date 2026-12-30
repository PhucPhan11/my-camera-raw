import { expect, it } from 'vitest'
import { ORIENTATION_TRANSFORMS, swapsSides, toStored, type Orientation } from './orientation'

/** Where a CSS transform moves a point, with the center of the image at zero. */
function transform(css: string, x: number, y: number): [number, number] {
  for (const step of css.split(' ').reverse()) {
    if (step === 'scaleX(-1)') x = -x
    if (step === 'scaleY(-1)') y = -y
    const angle = /rotate\((\d+)deg\)/.exec(step)?.[1]
    for (let turned = 0; turned < Number(angle ?? 0); turned += 90) [x, y] = [-y, x]
  }
  return [x, y]
}

it('finds the same places as the transforms that turn the preview', () => {
  const size = { width: 60, height: 40 }
  for (const orientation of [1, 2, 3, 4, 5, 6, 7, 8] as Orientation[]) {
    const [width, height] = swapsSides(orientation) ? [40, 60] : [60, 40]
    const stored = toStored(orientation, size, { x: 7, y: 12 })
    const shown = transform(ORIENTATION_TRANSFORMS[orientation], stored.x - 30, stored.y - 20)
    expect([shown[0] + width / 2, shown[1] + height / 2], `${orientation}`).toEqual([7, 12])
  }
})
