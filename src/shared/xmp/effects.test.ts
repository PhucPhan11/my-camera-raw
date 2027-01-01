import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { MISSING_EFFECTS, missingEffects } from './effects'
import { isIgnored, PANELS } from './panels'
import { parseXmp } from './parse'
import { convertText } from './values'

const read = (path: string) => {
  const result = parseXmp(readFileSync(path, 'utf8'))
  if (!result.ok) throw new Error(result.error)
  return missingEffects(result.settings)
}

it('names only settings that exist and that the picture still ignores', () => {
  const known = new Set(
    PANELS.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings.map((s) => s.name)))
  )
  // This is only shown under "Other". Its name is in ExifTool's list.
  const others = ['HasCrop']
  const names = MISSING_EFFECTS.flatMap(({ settings }) => settings)
  expect(names.filter((name) => !known.has(name) && !others.includes(name))).toEqual([])
  expect(names.filter((name) => !isIgnored(name))).toEqual([])
})

it('does not name what Camera Raw writes, but does not use', () => {
  // It lists every setting, and Point Color as a row of -1.
  expect(read('tests/fixtures/camera-raw-18.6.xmp')).toEqual([
    'Glow in Camera Raw',
    'Masks and Retouching'
  ])
  expect(read('tests/fixtures/newer-settings.xmp')).toContain('Point Color')
  const text = (name: string, raw: string) => ({ name, raw, value: convertText(raw) })
  const neutral = [
    text('PerspectiveScale', '100'),
    text('PerspectiveX', '0.00'),
    text('CurveRefineSaturation', '100')
  ]
  expect(missingEffects(neutral)).toEqual([])
  expect(missingEffects([text('CurveRefineSaturation', '0')])).toEqual(['Refine saturation'])
  for (const setting of [text('PerspectiveScale', '110'), text('PerspectiveUpright', '1')]) {
    expect(missingEffects([setting])).toEqual(['Transform'])
  }
})

it('finds what a file turns on', () => {
  expect(read('tests/fixtures/newer-settings.xmp')).toContain('Masks and Retouching')
  expect(read('example/PP_06598.xmp')).not.toContain('Crop')
  const text = (name: string, raw: string) => ({ name, raw, value: convertText(raw) })
  expect(missingEffects([text('Dehaze', '0'), text('HasCrop', 'False')])).toEqual([])
  expect(missingEffects([text('Dehaze', '-5'), text('HasCrop', 'True')])).toEqual([
    'Crop',
    'Dehaze'
  ])
  expect(missingEffects([text('Exposure2012', '+1.00')])).toEqual([])
})
