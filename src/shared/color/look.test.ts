import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PANELS, PREVIEWED } from '../xmp/panels'
import { parseXmp } from '../xmp/parse'
import { convertList, convertText, type Setting } from '../xmp/values'
import { NEUTRAL } from './develop'
import { lookOf } from './look'

const AS_SHOT = { temperature: 5278, tint: 42 }

const text = (name: string, raw: string): Setting => ({ name, raw, value: convertText(raw) })
const look = (values: Record<string, string>) =>
  lookOf(
    Object.entries(values).map(([name, raw]) => text(name, raw)),
    AS_SHOT
  )

describe('lookOf', () => {
  it('changes nothing without settings, or with all of them at zero', () => {
    expect(look({})).toEqual({ ...NEUTRAL, light: undefined })
    const zeros = [...PREVIEWED].filter((name) => /2012$|Vibrance|^Saturation/.test(name))
    expect(look(Object.fromEntries(zeros.map((name) => [name, '0'])))).toEqual(look({}))
  })

  it('reads the settings of the example', () => {
    const result = parseXmp(readFileSync('example/PP_06598.xmp', 'utf8'))
    if (!result.ok) throw new Error(result.error)
    expect(lookOf(result.settings, AS_SHOT)).toMatchObject({
      light: { temperature: 5900, tint: 40 },
      exposure: 0.63,
      contrast: 0.24,
      highlights: -0.6,
      shadows: 0.34,
      whites: 0.14,
      blacks: -0.2,
      vibrance: 0.15,
      saturation: 0,
      curves: { all: undefined }
    })
  })

  it('uses the light of the camera for "As Shot", and for a part that is missing', () => {
    const numbers = { Temperature: '3000', Tint: '+5' }
    expect(look({ WhiteBalance: 'As Shot', ...numbers }).light).toBeUndefined()
    expect(look({ WhiteBalance: 'Custom', ...numbers }).light).toEqual({
      temperature: 3000,
      tint: 5
    })
    expect(look({ Temperature: '3000' }).light).toEqual({ temperature: 3000, tint: 42 })
    expect(look({ Tint: '0' }).light).toEqual({ temperature: 5278, tint: 0 })
  })

  it('limits numbers that no slider has, and ignores text', () => {
    expect(
      look({ Contrast2012: '9999', Shadows2012: 'a lot', Exposure2012: '-300' })
    ).toMatchObject({ contrast: 1, shadows: 0, exposure: -10 })
    const { splits } = look({
      ParametricShadowSplit: '90',
      ParametricMidtoneSplit: '10',
      ParametricHighlightSplit: '10'
    }).parametric
    expect([...splits]).toEqual([...splits].sort((a, b) => a - b))
    expect(new Set(splits).size).toBe(3)
  })

  it('reads curves, but leaves out straight ones', () => {
    const curve = (items: string[]): Setting => ({
      name: 'ToneCurvePV2012Red',
      raw: items.join('; '),
      value: convertList(items)
    })
    expect(lookOf([curve(['0, 0', '255, 255'])], AS_SHOT).curves.red).toBeUndefined()
    expect(lookOf([curve(['0, 51', '255, 255'])], AS_SHOT).curves.red).toEqual([
      [0, 0.2],
      [1, 1]
    ])
  })
})

it('lists settings as previewed only if they exist, and marks no others by mistake', () => {
  const known = PANELS.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings))
  const names = new Set(known.map(({ name }) => name))
  expect([...PREVIEWED].filter((name) => !names.has(name))).toEqual([])

  // Every previewed setting with a slider changes the look, and no other one does.
  for (const { name, range } of known) {
    if (!range) continue
    const changed = lookOf([text(name, String(range.max === 100 ? 60 : range.max))], AS_SHOT)
    const isDifferent = JSON.stringify(changed) !== JSON.stringify(look({}))
    expect(isDifferent, name).toBe(PREVIEWED.has(name))
  }
})
