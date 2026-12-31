import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyEdits, completeEdits } from '../edit/edits'
import { isSettingChanges } from '../edit/validate'
import { lookOf } from '../color/look'
import { GLOW, NS, OWN_PREFIX } from './names'
import { buildPanels, PANELS } from './panels'
import { parseXmp } from './parse'
import { newSidecar, settingChanges, updateXmp } from './write'

const EXAMPLE = readFileSync('example/PP_06598.xmp', 'utf8')
const NOW = new Date('2026-12-30T01:02:03Z')
const CHANGES = { [GLOW.style]: 'Bloom', [GLOW.amount]: '40', Exposure2012: '+1.00' }

const settingsOf = (xml: string) => {
  const result = parseXmp(xml)
  if (!result.ok) throw new Error(result.error)
  return result.settings
}
const rawOf = (xml: string) =>
  Object.fromEntries(settingsOf(xml).map(({ name, raw }) => [name, raw]))

describe('the settings of this app itself', () => {
  it('are written in our own namespace, and read again', () => {
    expect(isSettingChanges(CHANGES)).toBe(true)
    const updated = updateXmp(EXAMPLE, settingChanges(CHANGES), NOW)
    expect(updated).toContain(`xmlns:mcr="${NS.mcr}"`)
    expect(updated).toContain('mcr:GlowAmount="40"')
    // Never make up names in Adobe's namespaces.
    expect(updated).not.toMatch(/crs:\w*Glow/)
    expect(rawOf(updated)).toEqual({ ...rawOf(EXAMPLE), ...CHANGES })
  })

  it('can be changed and removed again', () => {
    const added = updateXmp(EXAMPLE, settingChanges(CHANGES), NOW)
    const changed = updateXmp(added, settingChanges({ [GLOW.amount]: '7' }), NOW)
    expect(rawOf(changed)).toMatchObject({ [GLOW.amount]: '7', [GLOW.style]: 'Bloom' })
    const nothing = { [GLOW.amount]: null, [GLOW.style]: null, Exposure2012: '+0.63' }
    expect(rawOf(updateXmp(changed, settingChanges(nothing), NOW))).toEqual(rawOf(EXAMPLE))
  })

  it('do not claim to be settings of Camera Raw in a new sidecar', () => {
    const updated = updateXmp(newSidecar('arw', NOW), settingChanges({ [GLOW.amount]: '7' }), NOW)
    expect(rawOf(updated)).toEqual({ [GLOW.amount]: '7' })
  })

  it('are matched by namespace, and kept apart from a name of Adobe', () => {
    const xml = `<rdf:RDF xmlns:rdf="${NS.rdf}"><rdf:Description xmlns:crs="${NS.crs}" xmlns:own="${NS.mcr}"
      xmlns:mcr="http://example.com/" crs:GlowAmount="1" own:GlowAmount="2" mcr:GlowAmount="3">
      <own:GlowStyle>Halation</own:GlowStyle></rdf:Description></rdf:RDF>`
    const expected = { GlowAmount: '1', [GLOW.amount]: '2', [GLOW.style]: 'Halation' }
    expect(rawOf(xml)).toEqual(expected)
    const updated = updateXmp(xml, settingChanges({ [GLOW.amount]: '9' }), NOW)
    expect(rawOf(updated)).toEqual({ ...expected, [GLOW.amount]: '9' })
    expect(updated).toContain('mcr:GlowAmount="3"')
  })

  it('all have the prefix, and are listed in a panel with a note', () => {
    const group = PANELS.flatMap(({ groups }) => groups).find(({ title }) => title === 'Glow')
    expect(group?.settings.map(({ name }) => name)).toEqual(Object.values(GLOW))
    expect(group?.note).toContain('Camera Raw')
    for (const name of Object.values(GLOW)) expect(name.startsWith(OWN_PREFIX)).toBe(true)
  })

  it('are hidden when they are missing and cannot be added, as in a JPEG', () => {
    const titles = (settings: Parameters<typeof buildPanels>[0], canEdit: boolean) =>
      buildPanels(settings, canEdit).flatMap(({ groups }) => groups.map(({ title }) => title))
    expect(titles([], false)).not.toContain('Glow')
    expect(titles([], true)).toContain('Glow')
    const updated = updateXmp(EXAMPLE, settingChanges(CHANGES), NOW)
    expect(titles(settingsOf(updated), false)).toContain('Glow')
  })
})

describe('changing the glow', () => {
  it('lists Direction and Softness only for the styles that use them', () => {
    const labels = (style: string) =>
      buildPanels(applyEdits([], { [GLOW.style]: style, [GLOW.direction]: '45' }), true)
        .flatMap(({ groups }) => groups.flatMap(({ rows }) => rows))
        .map(({ name }) => name)
    for (const style of ['Motion', 'Streak']) {
      expect(labels(style)).toEqual(expect.arrayContaining([GLOW.direction, GLOW.softness]))
    }
    // Not under "Other" either.
    expect(labels('Bloom')).not.toContain(GLOW.direction)
    expect(labels('Bloom')).not.toContain(GLOW.softness)
  })

  it('completes a style with an amount, and an amount with a style', () => {
    const [style, amount] = [{ [GLOW.style]: 'Halation' }, { [GLOW.amount]: '20' }]
    expect(completeEdits([], style)).toEqual({ ...style, [GLOW.amount]: '50' })
    expect(completeEdits([], amount)).toEqual({ ...amount, [GLOW.style]: 'Diffusion' })
    // What is there already stays.
    const settings = applyEdits([], { ...style, ...amount })
    expect(completeEdits(settings, { [GLOW.style]: 'Bloom' })).toEqual({ [GLOW.style]: 'Bloom' })
    expect(completeEdits(settings, { [GLOW.amount]: '0' })).toEqual({ [GLOW.amount]: '0' })
    expect(completeEdits([], { Exposure2012: '+1.00' })).toEqual({ Exposure2012: '+1.00' })
  })

  it('shows nothing for a style of a newer version', () => {
    const asShot = { temperature: 5000, tint: 0 }
    const look = (style: string) =>
      lookOf(applyEdits([], { [GLOW.style]: style, [GLOW.amount]: '80' }), asShot).glow
    expect(look('Bloom')).toMatchObject({ style: 'Bloom', amount: 0.8, range: 0.5, spread: 0.5 })
    expect(look('Sparkle').amount).toBe(0)
  })
})
