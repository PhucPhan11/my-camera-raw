import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NS } from './names'
import { parseXmp } from './parse'
import {
  checkOnlyChanged,
  newSidecar,
  toXmpDate,
  UnsafeChangeError,
  updateXmp,
  type XmpChanges
} from './write'

const EXAMPLE = readFileSync('example/PP_06598.xmp', 'utf8')
const NEWER = readFileSync('tests/fixtures/newer-settings.xmp', 'utf8')
const CAMERA_RAW = readFileSync('tests/fixtures/camera-raw-18.6.xmp', 'utf8')
const NOW = new Date('2026-12-30T01:02:03Z')

const rawSettings = (xml: string): Record<string, string> => {
  const result = parseXmp(xml)
  if (!result.ok) throw new Error(result.error)
  return Object.fromEntries(result.settings.map(({ name, raw }) => [name, raw]))
}

/** The lines that differ, without the date. */
function changedLines(before: string, after: string): string[] {
  const old = new Set(before.split('\n'))
  return after.split('\n').filter((line) => !old.has(line) && !line.includes('MetadataDate'))
}

const wrap = (rdf: string, attributes = '') =>
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="${NS.rdf}"${attributes}>${rdf}</rdf:RDF></x:xmpmeta>`

describe('updateXmp', () => {
  it('returns the same text when nothing changes', () => {
    expect(updateXmp(EXAMPLE, {}, NOW)).toBe(EXAMPLE)
    expect(updateXmp(EXAMPLE, { crs: { NotThere: null } }, NOW)).toBe(EXAMPLE)
  })

  it('changes only the line of the edited setting, and the date', () => {
    const updated = updateXmp(EXAMPLE, { crs: { Exposure2012: '+1.25' } }, NOW)
    expect(changedLines(EXAMPLE, updated)).toEqual(['   crs:Exposure2012="+1.25"'])
    expect(updated).toContain(`xmp:MetadataDate="${toXmpDate(NOW)}"`)
    expect(updated.split('\n')).toHaveLength(EXAMPLE.split('\n').length)
    expect(rawSettings(updated)).toEqual({ ...rawSettings(EXAMPLE), Exposure2012: '+1.25' })
  })

  it('keeps everything that Camera Raw 18.6 wrote', () => {
    const updated = updateXmp(CAMERA_RAW, { crs: { Exposure2012: '+1.25' } }, NOW)
    expect(rawSettings(updated)).toEqual({ ...rawSettings(CAMERA_RAW), Exposure2012: '+1.25' })
    expect(changedLines(CAMERA_RAW, updated)).toEqual([
      '         <crs:Exposure2012>+1.25</crs:Exposure2012>'
    ])
  })

  it('adds a setting beside the others, and removes it without a trace', () => {
    const added = updateXmp(EXAMPLE, { crs: { RedHue: '-7' } }, NOW)
    expect(changedLines(EXAMPLE, added)).toEqual([
      '   crs:AlreadyApplied="False"',
      '   crs:RedHue="-7">'
    ])
    const date = /MetadataDate="[^"]*"/
    expect(updateXmp(added, { crs: { RedHue: null } }, NOW).replace(date, '')).toBe(
      EXAMPLE.replace(date, '')
    )
  })

  it('changes the tone curve, and keeps the layout of the file', () => {
    const points = ['0, 0', '64, 50', '255, 255']
    const updated = updateXmp(EXAMPLE, { crs: { ToneCurvePV2012: points } }, NOW)
    expect(changedLines(EXAMPLE, updated)).toEqual(['     <rdf:li>64, 50</rdf:li>'])
  })

  it('changes properties written as elements', () => {
    const updated = updateXmp(NEWER, { crs: { Exposure2012: '-1.00', Dehaze: '+3' } }, NOW)
    expect(changedLines(NEWER, updated)).toEqual([
      '  <crs:Exposure2012>-1.00</crs:Exposure2012>',
      '  <crs:Dehaze>+3</crs:Dehaze>',
      // This file has no process version, and Camera Raw needs one.
      '  <crs:ProcessVersion>11.0</crs:ProcessVersion>'
    ])
    expect(updateXmp(NEWER, { crs: { Exposure2012: null } }, NOW)).not.toContain(
      '<crs:Exposure2012>'
    )
  })

  it('writes ratings and labels', () => {
    const rated = updateXmp(EXAMPLE, { xmp: { Rating: '4', Label: 'A & "B"' } }, NOW)
    expect(rated).toContain('xmp:Rating="4"')
    expect(rated).toContain('xmp:Label="A &amp; &quot;B&quot;"')
    expect(rawSettings(rated)).toEqual(rawSettings(EXAMPLE))
  })

  it('adds what Camera Raw needs to a file that had no settings', () => {
    const rated = wrap(`<rdf:Description xmlns:xmp="${NS.xmp}" xmp:Rating="3"/>`)
    const updated = updateXmp(rated, { crs: { Tint: '+4' } }, NOW)
    expect(rawSettings(updated)).toEqual({
      Tint: '+4',
      Version: '15.0',
      ProcessVersion: '11.0',
      HasSettings: 'True'
    })
    expect(updated).toContain('xmp:Rating="3"')
    const off = wrap(
      `<rdf:Description xmlns:crs="${NS.crs}" crs:ProcessVersion="15.4" crs:HasSettings="False"/>`
    )
    expect(rawSettings(updateXmp(off, { crs: { Tint: '0' } }, NOW))).toEqual({
      Tint: '0',
      ProcessVersion: '15.4',
      HasSettings: 'True'
    })
  })

  it('makes a new sidecar', () => {
    const created = updateXmp(newSidecar('arw', NOW), { crs: { Exposure2012: '+0.50' } }, NOW)
    expect(created).toContain('photoshop:SidecarForExtension="ARW"')
    expect(rawSettings(created)).toMatchObject({ Exposure2012: '+0.50', HasSettings: 'True' })
  })

  it('keeps byte order marks, Windows line ends, padding, comments and quotes', () => {
    const odd = `\uFEFF<?xpacket begin="\uFEFF" id="x"?>\r\n${wrap(
      `\r\n <!-- <rdf:Description> --><rdf:Description xmlns:crs='${NS.crs}'\r\n  crs:Tint = '+4' crs:ProcessVersion='11.0' crs:Name='a > b &#39;'/>\r\n`
    )}\r\n${' '.repeat(2000)}<?xpacket end='w'?>`
    const updated = updateXmp(odd, { crs: { Tint: '-1' } }, NOW)
    expect(updated).toBe(odd.replace("'+4'", "'-1'"))
    expect(rawSettings(updated)['Name']).toBe("a > b '")
  })

  it('leaves settings inside masks and looks alone', () => {
    const nested = wrap(`<rdf:Description xmlns:crs="${NS.crs}" crs:Tint="+1">
      <crs:Look><rdf:Description crs:Tint="+99" crs:Dehaze="+98"/></crs:Look></rdf:Description>`)
    const updated = updateXmp(nested, { crs: { Tint: '+2', Dehaze: '+3' } }, NOW)
    expect(updated).toContain('<rdf:Description crs:Tint="+99" crs:Dehaze="+98"/>')
    expect(rawSettings(updated)).toMatchObject({ Tint: '+2', Dehaze: '+3' })
  })

  it.each([
    ['not XML', 'hello'],
    ['cut off', EXAMPLE.slice(0, 2000)],
    ['a document type', `<!DOCTYPE a>${EXAMPLE}`],
    ['no description', wrap('')],
    ['not XMP', '<note/>']
  ])('refuses %s', (_case, xml) => {
    expect(() => updateXmp(xml, { crs: { Tint: '0' } }, NOW)).toThrow(UnsafeChangeError)
  })
})

describe('checkOnlyChanged', () => {
  const tint = [{ namespace: 'crs', name: 'Tint', value: '-9' }] as const
  const good = EXAMPLE.replace('crs:Tint="+40"', 'crs:Tint="-9"')

  it('accepts the change that was asked for', () => {
    expect(() => checkOnlyChanged(EXAMPLE, good, tint)).not.toThrow()
  })

  it.each([
    ['another value', good.replace('"+0.63"', '"+0.64"')],
    ['a lost setting', good.replace(/\s+crs:Dehaze="0"/, '')],
    ['an added property', good.replace('crs:Dehaze', 'crs:New="1" crs:Dehaze')],
    ['another namespace', good.replace('"ARW"', '"NEF"')],
    ['a changed list', good.replace('<rdf:li>0, 0</rdf:li>', '')],
    ['the change itself is missing', EXAMPLE]
  ])('refuses %s', (_case, after) => {
    expect(() => checkOnlyChanged(EXAMPLE, after, tint)).toThrow(UnsafeChangeError)
  })
})

describe('any form of XMP', () => {
  // A small repeatable generator, so that a failure can be looked at again.
  const generator = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const NAMES = ['Tint', 'Exposure2012', 'Dehaze', 'RedHue', 'Texture', 'Mask', 'Curve']

  it('changes what was asked and nothing else', () => {
    for (let seed = 1; seed <= 600; seed++) {
      const random = generator(seed)
      const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T
      const crs = pick(['crs', 'raw', 'c'])
      const space = pick([' ', '\n   ', '\r\n\t'])
      const quote = pick(['"', "'"])

      const description = (names: string[]) => {
        const attributes: string[] = []
        const children: string[] = []
        for (const name of names) {
          const value = pick(['+1', '0', 'a &amp; b', ''])
          if (name === 'Mask') {
            children.push(
              `<${crs}:Mask><rdf:Seq><rdf:li ${crs}:Tint="+9"/></rdf:Seq></${crs}:Mask>`
            )
          } else if (name === 'Curve') {
            children.push(
              `<${crs}:Curve><rdf:Seq><rdf:li>0, 0</rdf:li><rdf:li>9, 9</rdf:li></rdf:Seq></${crs}:Curve>`
            )
          } else if (random() < 0.5) {
            attributes.push(`${crs}:${name}=${quote}${value}${quote}`)
          } else {
            children.push(value ? `<${crs}:${name}>${value}</${crs}:${name}>` : `<${crs}:${name}/>`)
          }
        }
        const start = [`<rdf:Description rdf:about=""`, ...attributes].join(space)
        return children.length > 0
          ? `${start}>${space}${children.join(space)}${space}</rdf:Description>`
          : `${start}/>`
      }
      const names = NAMES.filter(() => random() < 0.6)
      const cut = Math.floor(random() * (names.length + 1))
      const xml = wrap(
        space + [description(names.slice(0, cut)), description(names.slice(cut))].join(space),
        ` xmlns:${crs}="${NS.crs}"`
      )

      const changes: Record<string, string | string[] | null> = { ProcessVersion: '11.0' }
      for (const name of NAMES) {
        if (random() < 0.5 && name !== 'Mask') {
          changes[name] = pick([null, '-3', `<"&'>`, ['0, 0', '5, 6', '255, 255']])
        }
      }

      const expected = new Map(Object.entries(rawSettings(xml)))
      for (const [name, value] of Object.entries(changes)) {
        if (value === null) expected.delete(name)
        else expected.set(name, typeof value === 'string' ? value : value.join('; '))
      }
      const updated = updateXmp(xml, { crs: changes } satisfies XmpChanges, NOW)
      expect(rawSettings(updated), `seed ${seed}\n${xml}`).toEqual({
        ...(updated === xml ? {} : { Version: '15.0', HasSettings: 'True' }),
        ...Object.fromEntries(expected)
      })
    }
  })
})
