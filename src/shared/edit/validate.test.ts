import { describe, expect, it } from 'vitest'
import { isSettingChanges } from './validate'

describe('isSettingChanges', () => {
  it('accepts changes that the app can make', () => {
    expect(
      isSettingChanges({
        Tint: '+4',
        RedHue: null,
        LensProfileEnable: '1',
        WhiteBalance: 'Custom',
        ToneCurvePV2012: ['0, 0', '255, 255']
      })
    ).toBe(true)
    expect(isSettingChanges({})).toBe(true)
  })

  it.each([
    [null],
    ['Tint'],
    [['Tint']],
    [{ RawFileName: 'x' }],
    [{ constructor: '1' }],
    [{ Tint: 4 }],
    [{ Tint: 'a\nb' }],
    [{ Tint: 'x'.repeat(201) }],
    [{ ToneCurvePV2012: [1] }],
    [{ ToneCurvePV2012: Array(300).fill('0, 0') }]
  ])('refuses %j', (data) => {
    expect(isSettingChanges(data)).toBe(false)
  })
})
