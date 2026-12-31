import { describe, expect, it } from 'vitest'
import { PANELS } from '../xmp/panels'
import { convertList, convertText, type Setting } from '../xmp/values'
import { applyEdits } from './edits'
import { changesBack, COPY_GROUPS, copyChanges, stillHas } from './copy'
import { EDITABLE, isSettingChanges, type SettingChanges } from './validate'

const text = (name: string, raw: string): Setting => ({ name, raw, value: convertText(raw) })
const curve = (...items: string[]): Setting => ({
  name: 'ToneCurvePV2012',
  raw: items.join('; '),
  value: convertList(items)
})
const ALL = new Set(COPY_GROUPS.map(({ title }) => title))

/** The settings after some changes were saved. */
function save(settings: readonly Setting[], changes: SettingChanges): Setting[] {
  const removed = new Set(Object.keys(changes).filter((name) => changes[name] === null))
  const edits = Object.entries(changes).flatMap(([name, value]) => (value ? [[name, value]] : []))
  return applyEdits(
    settings.filter(({ name }) => !removed.has(name)),
    Object.fromEntries(edits)
  )
}

describe('COPY_GROUPS', () => {
  it('has every setting that can be changed, once', () => {
    const names = COPY_GROUPS.flatMap((group) => group.names)
    expect(new Set(names)).toEqual(EDITABLE)
    expect(names).toHaveLength(EDITABLE.size)
    expect(ALL.size).toBe(COPY_GROUPS.length)
  })

  it('leaves out what the app cannot change', () => {
    const titles = PANELS.map(({ title }) => title)
    expect(titles).toContain('Masks and Retouching')
    for (const title of ['Masks and Retouching', 'Lens Blur', 'Point Color', 'Profile']) {
      expect(ALL).not.toContain(title)
    }
  })
})

describe('copyChanges', () => {
  it('copies only the chosen groups, and only what is different', () => {
    const source = [text('Exposure2012', '+0.50'), text('Contrast2012', '+10'), text('Dehaze', '5')]
    const target = [text('Exposure2012', '0.5'), text('Contrast2012', '-3'), text('Dehaze', '9')]
    expect(copyChanges(source, target, new Set(['Tone']))).toEqual({ Contrast2012: '+10' })
    expect(copyChanges(source, target, new Set())).toEqual({})
    expect(copyChanges(source, source, ALL)).toEqual({})
  })

  it('removes settings that the source does not have, and no others', () => {
    const target = [text('Exposure2012', '+1.00'), text('CameraProfile', 'Vivid'), text('X', '1')]
    expect(copyChanges([], target, ALL)).toEqual({ Exposure2012: null })
  })

  it('copies the points of a curve with its name', () => {
    const source = [curve('0, 0', '60, 46', '255, 255'), text('ToneCurveName2012', 'Custom')]
    const target = [curve('0, 0', '255, 255'), text('ToneCurveName2012', 'Linear')]
    expect(copyChanges(source, target, new Set(['Tone Curve']))).toEqual({
      ToneCurvePV2012: ['0, 0', '60, 46', '255, 255'],
      ToneCurveName2012: 'Custom'
    })
  })

  it('ignores nested data where a number should be', () => {
    const nested: Setting = { name: 'Tint', raw: '<a/>', value: { kind: 'structure', entries: [] } }
    expect(copyChanges([nested], [text('Tint', '+4')], ALL)).toEqual({})
    // Replacing it could not be undone.
    expect(copyChanges([text('Tint', '+4')], [nested], ALL)).toEqual({})
  })

  it('makes only changes that the main process accepts', () => {
    const source = [curve('0, 0', '9, 9', '255, 255'), text('Tint', '+4'), text('GrainAmount', '3')]
    expect(isSettingChanges(copyChanges(source, [text('Vibrance', '+4')], ALL))).toBe(true)
  })

  describe('white balance', () => {
    const only = new Set(['White Balance'])
    const light = (name: string | undefined, temperature: string, tint: string) => [
      ...(name === undefined ? [] : [text('WhiteBalance', name)]),
      text('Temperature', temperature),
      text('Tint', tint)
    ]
    const custom = light('Custom', '3800', '-5')

    it('copies the numbers of a custom one', () => {
      expect(copyChanges(custom, light('As Shot', '5000', '+1'), only)).toEqual({
        WhiteBalance: 'Custom',
        Temperature: '3800',
        Tint: '-5'
      })
    })

    it('copies "As Shot" without the numbers of the other photo', () => {
      const source = light('As Shot', '5000', '+1')
      expect(copyChanges(source, custom, only)).toEqual({
        WhiteBalance: 'As Shot',
        Temperature: null,
        Tint: null
      })
      // Both photos keep the light that their camera assumed.
      expect(copyChanges(source, light('As Shot', '4100', '+9'), only)).toEqual({})
      expect(copyChanges(source, [], only)).toEqual({ WhiteBalance: 'As Shot' })
    })

    it('keeps the light of "Auto", and of numbers without a name', () => {
      for (const name of ['Auto', undefined]) {
        expect(copyChanges(light(name, '4700', '+3'), [], only)).toEqual({
          WhiteBalance: 'Custom',
          Temperature: '4700',
          Tint: '+3'
        })
      }
      expect(copyChanges([], custom, only)).toEqual({
        WhiteBalance: null,
        Temperature: null,
        Tint: null
      })
    })
  })
})

describe('undoing a copy', () => {
  const source = [curve('0, 0', '60, 46', '255, 255'), text('Tint', '+4'), text('Dehaze', '+7')]
  const before = [curve('0, 0', '255, 255'), text('Tint', '-9'), text('Vibrance', '+20')]

  it('brings back every value, and removes added settings', () => {
    const changes = copyChanges(source, before, ALL)
    const after = save(before, changes)
    expect(copyChanges(source, after, ALL)).toEqual({})
    expect(stillHas(after, changes)).toBe(true)
    const back = changesBack(before, changes)
    expect(back).toMatchObject({ Tint: '-9', Vibrance: '+20', Dehaze: null })
    expect(new Set(save(after, back))).toEqual(new Set(before))
  })

  it('notices that a setting was changed again', () => {
    const changes = copyChanges(source, before, ALL)
    const after = save(before, changes)
    expect(stillHas(save(after, { Tint: '+5' }), changes)).toBe(false)
    expect(stillHas(save(after, { Dehaze: null }), changes)).toBe(false)
    expect(stillHas(save(after, { Vibrance: '+1' }), changes)).toBe(false)
    // Other settings do not matter.
    expect(stillHas(save(after, { GrainAmount: '5' }), changes)).toBe(true)
  })
})
