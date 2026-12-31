import { describe, expect, it } from 'vitest'
import { addToJpeg, buildTiff, fakeJpeg, short } from '../../../tests/support/photo-files'
import {
  hideExif,
  ORIENTATION_TRANSFORMS,
  swapsSides,
  toStored,
  type Orientation
} from './orientation'
import { readPhoto } from './read'
import { sourceFromBytes } from './source'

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

describe('hideExif', () => {
  const exif = buildTiff({ tags: { 0x112: short(6) } })

  it('hides the orientation, and changes nothing else', async () => {
    const jpeg = addToJpeg(fakeJpeg(), { exif, xmp: '<xmp/>' })
    const before = jpeg.slice()
    const hidden = hideExif(jpeg)
    expect(jpeg).toEqual(before)
    expect((await readPhoto(sourceFromBytes(jpeg))).orientation).toBe(6)
    const photo = await readPhoto(sourceFromBytes(hidden))
    expect([photo.orientation, photo.exif]).toEqual([1, undefined])
    expect(photo.embeddedXmp).toBeDefined()
    expect(hidden.filter((value, index) => value !== jpeg[index])).toHaveLength(1)
  })

  it('leaves data alone that is not a complete JPEG', () => {
    const files = [
      new Uint8Array(),
      new Uint8Array([0xff, 0xd8]),
      new Uint8Array(40).fill(0xff),
      new Uint8Array(40),
      fakeJpeg(),
      addToJpeg(fakeJpeg(), { exif }).slice(0, 9)
    ]
    for (const file of files) expect(hideExif(file)).toEqual(file)
  })
})
