import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isSettingChanges } from '../edit/validate'
import { buildPanels, isIgnored, PANELS, type Panel } from './panels'
import { parseXmp } from './parse'
import { convertText, type Setting } from './values'

const setting = (name: string, raw: string): Setting => ({ name, raw, value: convertText(raw) })

const rowsOf = (panels: Panel[], title?: string) =>
  panels
    .filter((panel) => !title || panel.title === title)
    .flatMap((panel) => panel.groups.flatMap((group) => group.rows))

describe('PANELS', () => {
  it('lists each setting only once', () => {
    const names = PANELS.flatMap((p) => p.groups.flatMap((g) => g.settings.map((s) => s.name)))
    expect(new Set(names).size).toBe(names.length)
  })
})

describe('buildPanels', () => {
  it('shows every setting of the example exactly once', () => {
    const result = parseXmp(readFileSync('example/PP_06598.xmp', 'utf8'))
    if (!result.ok) throw new Error(result.error)
    const panels = buildPanels(result.settings)

    const shown = rowsOf(panels).flatMap((row) => (row.setting ? [row.setting.name] : []))
    expect(shown.toSorted()).toEqual(result.settings.map((s) => s.name).toSorted())
    expect(shown).toHaveLength(86)

    expect(panels.map((panel) => panel.title)).toEqual([
      'Basic',
      'Tone Curve',
      'Color Mixer',
      'Color Grading',
      'Detail',
      'Optics',
      'Effects',
      'Profile and Calibration',
      'Other'
    ])
    // Only bookkeeping flags are left over: every real setting has a place.
    expect(rowsOf(panels, 'Other').map((row) => row.name)).toEqual([
      'HasSettings',
      'HasCrop',
      'AlreadyApplied'
    ])
  })

  it('shows newer settings in panels of their own', () => {
    // ExifTool wrote this file, so its names are the documented ones.
    const result = parseXmp(readFileSync('tests/fixtures/newer-settings.xmp', 'utf8'))
    if (!result.ok) throw new Error(result.error)
    const panels = buildPanels(result.settings)
    const set = (title: string) =>
      rowsOf(panels, title).flatMap((row) => (row.setting ? [row.name] : []))
    expect(set('HDR')).toEqual(['HDREditMode', 'HDRMaxValue', 'SDRBrightness', 'SDRBlend'])
    expect(set('Point Color')).toEqual(['PointColors', 'ColorVariance'])
    expect(set('Lens Blur')).toEqual(['LensBlur'])
    expect(set('Masks and Retouching')).toEqual(['MaskGroupBasedCorrections'])
    expect(set('Profile and Calibration')).toContain('Look')
    expect(set('Other')).toEqual(['HasSettings'])
    const shown = rowsOf(panels).filter((row) => row.setting)
    expect(shown).toHaveLength(result.settings.length)
  })

  it('has a place for what Camera Raw 18.6 writes', () => {
    const result = parseXmp(readFileSync('tests/fixtures/camera-raw-18.6.xmp', 'utf8'))
    if (!result.ok) throw new Error(result.error)
    const panels = buildPanels(result.settings)
    const set = (title: string) =>
      rowsOf(panels, title).flatMap((row) => (row.setting ? [`${row.label} ${row.setting.raw}`] : [])) // prettier-ignore
    expect(
      panels.flatMap(({ groups }) => groups).find((g) => g.title === 'Glow in Camera Raw')?.rows
    ).toMatchObject([
      // prettier-ignore
      { name: 'GlowStyle', names: { '0': 'Diffusion' }, setting: { raw: '0' } },
      { name: 'Glow', setting: { raw: '50' } },
      { name: 'GlowRange', setting: { raw: '50' } },
      { name: 'GlowSpread', setting: { raw: '50' } },
      { name: 'GlowWarmth', setting: { raw: '0' } }
    ])
    expect(set('Transform')).toEqual([
      'Upright 0',
      'Vertical 0',
      'Horizontal 0',
      'Rotate 0.0',
      'Aspect 0',
      'Scale 100',
      'X offset 0.00',
      'Y offset 0.00'
    ])
    expect(set('Optics')).toContain('Purple hue from 30')
    // Left over is what describes the file, or has no documented meaning.
    expect(rowsOf(panels, 'Other').map(({ name }) => name)).toEqual([
      'CompatibleVersion',
      'ReshapeAmount',
      'OverrideLookVignette',
      'CameraProfileDigest',
      'HasSettings',
      'HasCrop',
      'AlreadyApplied'
    ])
    const shown = rowsOf(panels).flatMap((row) => (row.setting ? [row.name] : []))
    expect(shown.toSorted()).toEqual(result.settings.map(({ name }) => name).toSorted())
  })

  it('does not offer to change what is only shown', () => {
    const readOnly = PANELS.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings)).filter((s) => s.readOnly) // prettier-ignore
    expect(readOnly.map(({ name }) => name)).toEqual(['PerspectiveUpright', 'GlowStyle'])
    for (const { name } of readOnly) expect(isSettingChanges({ [name]: '1' })).toBe(false)
  })

  it('puts unknown settings in Other', () => {
    const rows = rowsOf(buildPanels([setting('BrandNew2030', '+3')]), 'Other')
    expect(rows).toEqual([
      { name: 'BrandNew2030', label: 'BrandNew2030', setting: setting('BrandNew2030', '+3') }
    ])
  })

  it('has no Other panel when every setting is known', () => {
    expect(rowsOf(buildPanels([setting('Tint', '0')]), 'Other')).toEqual([])
  })

  it('keeps missing settings apart from zero, and hides optional ones', () => {
    const rows = rowsOf(buildPanels([setting('Texture', '0')]))
    const find = (name: string) => rows.find((row) => row.name === name)
    expect(find('Texture')?.setting?.raw).toBe('0')
    expect(find('Dehaze')).toBeDefined()
    expect(find('Dehaze')?.setting).toBeUndefined()
    expect(find('GrainSize')).toBeUndefined()
  })

  it('starts sliders where the photo says, without changing the table', () => {
    const start = (starts?: Record<string, number>) =>
      rowsOf(buildPanels([], true, starts)).find(({ name }) => name === 'Temperature')?.range?.start
    expect(start({ Temperature: 4200 })).toBe(4200)
    expect(start()).toBe(5500)
  })

  it('marks what the picture ignores, but not what only describes the file', () => {
    expect(['Exposure2012', 'ProcessVersion'].map(isIgnored)).toEqual([false, false])
    expect(['Dehaze', 'CropTop', 'BrandNew2030'].map(isIgnored)).toEqual([true, true, true])
  })
})
