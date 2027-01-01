import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lookOf } from '../color/look'
import { changesBack, COPY_GROUPS, copyChanges, stillHas } from '../edit/copy'
import { applyEdits, completeEdits, setEdit, type Edits } from '../edit/edits'
import { isSettingChanges, type SettingChanges } from '../edit/validate'
import { missingEffects } from './effects'
import { readGlow } from './glow-names'
import { GLOW, GLOW_STYLE_NAMES, NS } from './names'
import { buildPanels, PANELS } from './panels'
import { parseXmp } from './parse'
import type { Setting } from './values'
import { newSidecar, settingChanges, updateXmp } from './write'

const EXAMPLE = readFileSync('example/PP_06598.xmp', 'utf8')
const NOW = new Date('2026-12-30T01:02:03Z')
const AS_SHOT = { temperature: 5000, tint: 0 }
const BLOOM = { [GLOW.style]: '1', [GLOW.amount]: '40' }
const MOTION = { [GLOW.style]: 'Motion', [GLOW.amount]: '40', [GLOW.direction]: '30' }

/** The settings with the names of the file. */
const stored = (xml: string): Setting[] => {
  const result = parseXmp(xml)
  if (!result.ok) throw new Error(result.error)
  return result.settings
}
const rawOf = (settings: readonly Setting[]) =>
  Object.fromEntries(settings.map(({ name, raw }) => [name, raw]))
const glowIn = (xml: string) =>
  Object.fromEntries(Object.entries(rawOf(stored(xml))).filter(([name]) => /Glow/.test(name)))
/** The settings with the names inside the app. */
const inside = (xml: string) => rawOf(readGlow(stored(xml)))

const save = (xml: string, changes: SettingChanges) => {
  expect(isSettingChanges(changes)).toBe(true)
  return updateXmp(xml, settingChanges(changes), NOW)
}
/** A file as this app wrote it before the names of Camera Raw were known. */
const older = (attributes: string) =>
  `<rdf:RDF xmlns:rdf="${NS.rdf}"><rdf:Description xmlns:crs="${NS.crs}" xmlns:mcr="${NS.mcr}" ${attributes}/></rdf:RDF>`

describe('the names of the glow in a file', () => {
  it('are those of Camera Raw for its styles', () => {
    for (const style of ['0', '1', '2']) {
      const changes = { ...BLOOM, [GLOW.style]: style, [GLOW.warmth]: '-5' }
      const xml = save(EXAMPLE, changes)
      expect(glowIn(xml)).toEqual({ GlowStyle: style, Glow: '40', GlowWarmth: '-5' })
      expect(xml).not.toContain(NS.mcr)
      expect(inside(xml)).toEqual({ ...inside(EXAMPLE), ...changes })
    }
  })

  it('are our own for the others, so that nothing is made up in the namespace of Adobe', () => {
    const all = { ...MOTION, [GLOW.range]: '60', [GLOW.spread]: '70', [GLOW.warmth]: '-5' }
    const xml = save(EXAMPLE, all)
    expect(xml).toContain(`xmlns:mcr="${NS.mcr}"`)
    expect(glowIn(xml)).toEqual({
      'mcr:GlowStyle': 'Motion',
      'mcr:GlowAmount': '40',
      'mcr:GlowRange': '60',
      'mcr:GlowSpread': '70',
      'mcr:GlowWarmth': '-5',
      'mcr:GlowDirection': '30'
    })
    expect(inside(xml)).toEqual({ ...inside(EXAMPLE), ...all })
    for (const style of ['Motion', 'Streak', 'Sparkle', '', 'Bloom']) {
      expect(save(EXAMPLE, { ...BLOOM, [GLOW.style]: style }), style).not.toContain('crs:Glow')
    }
  })

  it('change when a style of the other kind is chosen, and back again', () => {
    const before = save(EXAMPLE, { ...MOTION, [GLOW.range]: '60' })
    const after = save(before, { [GLOW.style]: '1' })
    // The direction stays, for when the user goes back.
    expect(glowIn(after)).toEqual({
      GlowStyle: '1',
      Glow: '40',
      GlowRange: '60',
      'mcr:GlowDirection': '30'
    })
    expect(glowIn(save(after, { [GLOW.style]: 'Motion' }))).toEqual(glowIn(before))
  })

  it('leave nothing behind when the glow is removed', () => {
    const nothing = Object.fromEntries(Object.values(GLOW).map((name) => [name, null]))
    for (const changes of [BLOOM, MOTION]) {
      expect(glowIn(save(save(EXAMPLE, changes), nothing))).toEqual({})
    }
  })

  it('do not claim to be settings of Camera Raw in a new sidecar', () => {
    const sidecar = newSidecar('arw', NOW)
    expect(rawOf(stored(save(sidecar, MOTION)))).not.toHaveProperty('ProcessVersion')
    // Camera Raw needs this to use its own.
    expect(rawOf(stored(save(sidecar, BLOOM)))).toHaveProperty('ProcessVersion')
  })

  it('are matched by namespace, and never by the prefix', () => {
    const xml = `<rdf:RDF xmlns:rdf="${NS.rdf}"><rdf:Description xmlns:crs="${NS.crs}" xmlns:own="${NS.mcr}"
      xmlns:mcr="http://example.com/" crs:GlowAmount="1" own:GlowAmount="2" mcr:GlowAmount="3">
      <own:GlowStyle>Streak</own:GlowStyle></rdf:Description></rdf:RDF>`
    expect(inside(xml)).toEqual({ GlowAmount: '1', Glow: '2', GlowStyle: 'Streak' })
    const changed = save(xml, { [GLOW.amount]: '9' })
    expect(inside(changed)).toEqual({ GlowAmount: '1', Glow: '9', GlowStyle: 'Streak' })
    expect(changed).toContain('mcr:GlowAmount="3"')
  })
})

describe('files with names of our own for every style', () => {
  const file = older(
    'mcr:GlowStyle="Halation" mcr:GlowAmount="80" mcr:GlowWarmth="+20" crs:Tint="+4"'
  )

  it('still open with the same settings', () => {
    expect(inside(file)).toEqual({
      GlowStyle: '2',
      Glow: '80',
      GlowWarmth: '+20',
      Tint: '+4'
    })
    const amountOnly = readGlow(stored(older('mcr:GlowAmount="30"')))
    expect(lookOf(amountOnly, AS_SHOT).glow).toMatchObject({ style: 'Diffusion', amount: 0.3 })
  })

  it('get the names of Camera Raw with the next change of the glow, and not before', () => {
    expect(glowIn(save(file, { Tint: '0' }))).toEqual(glowIn(file))
    expect(glowIn(save(file, { [GLOW.amount]: '70' }))).toEqual({
      GlowStyle: '2',
      Glow: '70',
      GlowWarmth: '+20'
    })
  })
})

describe('a file that Camera Raw changed too', () => {
  const own = 'mcr:GlowStyle="Motion" mcr:GlowAmount="80"'

  it('keeps a glow that Camera Raw does not know', () => {
    // It writes an amount of 0 for every photo without a glow.
    const file = older(`${own} crs:Glow="0"`)
    expect(inside(file)).toEqual({ GlowStyle: 'Motion', Glow: '80' })
    const off = save(file, { [GLOW.amount]: '0' })
    expect(inside(off)).toEqual({ GlowStyle: 'Motion', Glow: '0' })
  })

  it('uses the glow of Camera Raw if it has one, because that is newer', () => {
    const file = older(`${own} crs:Glow="30" crs:GlowStyle="1"`)
    expect(inside(file)).toMatchObject({ GlowStyle: '1', Glow: '30', 'mcr:GlowAmount': '80' })
    expect(glowIn(save(file, { [GLOW.amount]: '20' }))).toEqual({ GlowStyle: '1', Glow: '20' })
  })
})

it('copies a glow to a photo with one of the other kind, and undoes it', () => {
  const titles = new Set(COPY_GROUPS.map(({ title }) => title))
  const files = [save(EXAMPLE, BLOOM), save(EXAMPLE, MOTION), EXAMPLE]
  const read = (xml: string) => readGlow(stored(xml))
  for (const source of files) {
    for (const target of files) {
      const changes = copyChanges(read(source), read(target), titles)
      const copied = save(target, changes)
      expect(inside(copied)).toEqual(inside(source))
      expect(stillHas(read(copied), changes)).toBe(true)
      const undone = save(copied, changesBack(read(target), changes))
      expect(glowIn(undone)).toEqual(glowIn(target))
    }
  }
})

describe('changing the glow', () => {
  const glowRows = (edits: Edits) =>
    buildPanels(applyEdits([], edits), true)
      .flatMap(({ groups }) => groups.flatMap(({ rows }) => rows))
      .map(({ name }) => name)

  it('is possible in one group, which says what Camera Raw ignores', () => {
    const group = PANELS.flatMap(({ groups }) => groups).find(({ title }) => title === 'Glow')
    expect(group?.settings.map(({ name }) => name)).toEqual(Object.values(GLOW))
    expect(group?.note).toContain('Camera Raw')
    expect(Object.values(group?.settings[0]?.names ?? {})).toEqual(Object.values(GLOW_STYLE_NAMES))
  })

  it('lists Direction and Softness only for the styles that use them', () => {
    for (const style of ['Motion', 'Streak']) {
      const rows = glowRows({ [GLOW.style]: style, [GLOW.direction]: '45' })
      expect(rows).toEqual(expect.arrayContaining([GLOW.direction, GLOW.softness]))
    }
    // Not under "Other" either.
    const rows = glowRows({ [GLOW.style]: '1', [GLOW.direction]: '45' })
    expect(rows).not.toContain(GLOW.direction)
    expect(rows).not.toContain(GLOW.softness)
  })

  it('completes a style with an amount, and an amount with a style', () => {
    const [style, amount] = [{ [GLOW.style]: '2' }, { [GLOW.amount]: '20' }]
    expect(completeEdits([], style)).toEqual({ ...style, [GLOW.amount]: '50' })
    expect(completeEdits([], amount)).toEqual({ ...amount, [GLOW.style]: '0' })
    // What is there already stays.
    const settings = applyEdits([], { ...style, ...amount })
    expect(completeEdits(settings, { [GLOW.style]: '1' })).toEqual({ [GLOW.style]: '1' })
    expect(completeEdits(settings, { [GLOW.amount]: '0' })).toEqual({ [GLOW.amount]: '0' })
    expect(completeEdits([], { Exposure2012: '+1.00' })).toEqual({ Exposure2012: '+1.00' })
  })

  it('shows a chosen style even if Camera Raw wrote that the glow is off, and can go back to 0', () => {
    const settings = applyEdits([], { [GLOW.amount]: '0' })
    const edits = setEdit(settings, {}, GLOW.style, '1')
    expect(completeEdits(settings, edits)).toEqual({ [GLOW.style]: '1', [GLOW.amount]: '50' })
    const off = setEdit(settings, edits, GLOW.amount, '0')
    expect(completeEdits(settings, off)).toEqual({ [GLOW.style]: '1', [GLOW.amount]: '0' })
  })
})

describe('the look of a glow', () => {
  const settings = (style: string, amount = '80') =>
    applyEdits([], { [GLOW.style]: style, [GLOW.amount]: amount })
  const look = (style: string, amount?: string) => lookOf(settings(style, amount), AS_SHOT).glow

  it('follows from the values of Camera Raw', () => {
    expect(look('1')).toMatchObject({ style: 'Bloom', amount: 0.8, range: 0.5, spread: 0.5 })
    // Camera Raw does not use the nearest number either.
    expect(look('1', '101').amount).toBe(0)
    expect(look('1', '-1').amount).toBe(0)
  })

  it('is missing for a style of a newer version, and an export says so', () => {
    for (const style of ['3', 'Sparkle']) {
      expect(look(style).amount).toBe(0)
      expect(missingEffects(settings(style))).toEqual(['Glow'])
      expect(missingEffects(settings(style, '0'))).toEqual([])
    }
    for (const style of Object.keys(GLOW_STYLE_NAMES)) {
      expect(missingEffects(settings(style))).toEqual([])
    }
  })
})
