import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parseXmp } from './parse'
import type { Setting } from './values'

const EXAMPLE = readFileSync('example/PP_06598.xmp', 'utf8')

function xmp(rdfContent: string, prefix = 'crs'): string {
  return `<x:xmpmeta xmlns:x="adobe:ns:meta/">
    <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
      xmlns:${prefix}="http://ns.adobe.com/camera-raw-settings/1.0/">${rdfContent}</rdf:RDF>
  </x:xmpmeta>`
}

function settingsOf(xml: string): Record<string, Setting> {
  const result = parseXmp(xml)
  if (!result.ok) throw new Error(result.error)
  return Object.fromEntries(result.settings.map((setting) => [setting.name, setting]))
}

describe('the example sidecar', () => {
  const settings = settingsOf(EXAMPLE)

  it.each([
    ['Temperature', '5900', 5900],
    ['Tint', '+40', 40],
    ['Exposure2012', '+0.63', 0.63],
    ['Contrast2012', '+24', 24],
    ['Highlights2012', '-60', -60],
    ['Shadows2012', '+34', 34],
    ['Whites2012', '+14', 14],
    ['Blacks2012', '-20', -20],
    ['Vibrance', '+15', 15]
  ])('has %s %s', (name, raw, number) => {
    expect(settings[name]).toEqual({ name, raw, value: { kind: 'number', number } })
  })

  it('has the tone curve and the profile', () => {
    expect(settings['ToneCurvePV2012']?.value).toEqual({
      kind: 'curve',
      points: [
        [0, 0],
        [255, 255]
      ]
    })
    expect(settings['CameraProfile']?.raw).toBe('Adobe Standard')
    expect(settings['HasCrop']?.value).toEqual({ kind: 'boolean', boolean: false })
  })

  it('has every crs attribute with its exact text, plus the tone curve', () => {
    // Read independently of the parser, straight from the file's text.
    const attributes = [...EXAMPLE.matchAll(/\bcrs:(\w+)="([^"]*)"/g)]
    expect(attributes).toHaveLength(85)
    for (const [, name, raw] of attributes) expect(settings[name ?? '']?.raw).toBe(raw)
    expect(Object.keys(settings)).toHaveLength(86)
  })
})

describe('XMP forms', () => {
  it('reads properties written as elements', () => {
    const settings = settingsOf(
      xmp(`<rdf:Description><crs:Exposure2012>+1.25</crs:Exposure2012></rdf:Description>`)
    )
    expect(settings['Exposure2012']).toEqual({
      name: 'Exposure2012',
      raw: '+1.25',
      value: { kind: 'number', number: 1.25 }
    })
  })

  it.each(['Seq', 'Bag', 'Alt'])('reads rdf:%s', (type) => {
    const settings = settingsOf(
      xmp(`<rdf:Description><crs:Things><rdf:${type}>
        <rdf:li xml:lang="x-default">one</rdf:li><rdf:li>two</rdf:li>
      </rdf:${type}></crs:Things></rdf:Description>`)
    )
    expect(settings['Things']).toEqual({
      name: 'Things',
      raw: 'one; two',
      value: { kind: 'list', items: ['one', 'two'] }
    })
  })

  it('finds the namespace under any prefix', () => {
    const settings = settingsOf(xmp(`<rdf:Description raw:Tint="+7"/>`, 'raw'))
    expect(settings['Tint']?.raw).toBe('+7')
  })

  it('ignores a crs prefix that stands for another namespace', () => {
    const xml = xmp(`<rdf:Description crs:Tint="+7"/>`).replace('ns.adobe.com', 'example.com')
    expect(parseXmp(xml)).toMatchObject({ ok: true, settings: [] })
  })

  it('merges several descriptions', () => {
    const settings = settingsOf(
      xmp(`<rdf:Description crs:Tint="+7"/><rdf:Description crs:Texture="0"/>`)
    )
    expect(Object.keys(settings)).toEqual(['Tint', 'Texture'])
  })

  it('keeps nested structures raw, without mixing in the settings inside them', () => {
    const settings = settingsOf(
      xmp(`<rdf:Description crs:Tint="+7">
        <crs:Look><rdf:Description crs:Name="Vivid" crs:Tint="+99"/></crs:Look>
        <crs:Masks><rdf:Seq><rdf:li crs:Amount="1"/></rdf:Seq></crs:Masks>
        <crs:Point rdf:parseType="Resource"><crs:X>1</crs:X></crs:Point>
      </rdf:Description>`)
    )
    expect(Object.keys(settings)).toEqual(['Tint', 'Look', 'Masks', 'Point'])
    expect(settings['Tint']?.raw).toBe('+7')
    const entriesOf = (name: string) => {
      const value = settings[name]?.value
      return value?.kind === 'structure' ? value.entries : undefined
    }
    expect(entriesOf('Look')).toEqual([
      [
        { name: 'Name', value: 'Vivid' },
        { name: 'Tint', value: '+99' }
      ]
    ])
    expect(entriesOf('Masks')).toEqual([[{ name: 'Amount', value: '1' }]])
    expect(entriesOf('Point')).toEqual([[{ name: 'X', value: '1' }]])
    expect(settings['Look']?.raw).toContain('Vivid')
  })

  it('stops reading at a safe depth', () => {
    const deep = `${'<crs:A crs:B="1">'.repeat(5000)}${'</crs:A>'.repeat(5000)}`
    const settings = settingsOf(xmp(`<rdf:Description>${deep}</rdf:Description>`))
    expect(settings['A']?.raw).toContain('crs:B="1"')
    expect(JSON.stringify(settings['A']?.value).length).toBeLessThan(2000)
  })

  it('distinguishes a missing setting from zero', () => {
    const settings = settingsOf(xmp(`<rdf:Description crs:Texture="0"/>`))
    expect(settings['Texture']?.value).toEqual({ kind: 'number', number: 0 })
    expect(settings).not.toHaveProperty('Dehaze')
  })

  it('accepts a byte order mark and an xpacket wrapper', () => {
    const body = xmp(`<rdf:Description crs:Tint="+7"/>`)
    const settings = settingsOf(
      `\uFEFF<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>\n${body}\n<?xpacket end="w"?>\n`
    )
    expect(settings['Tint']?.raw).toBe('+7')
  })

  it('decodes escaped characters', () => {
    const settings = settingsOf(xmp(`<rdf:Description crs:CameraProfile="A &amp; B"/>`))
    expect(settings['CameraProfile']?.raw).toBe('A & B')
  })
})

describe('caption and location', () => {
  const NAMESPACES =
    'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:exif="http://ns.adobe.com/exif/1.0/"'
  const read = (attributes: string, content = '') =>
    parseXmp(xmp(`<rdf:Description ${NAMESPACES} ${attributes}>${content}</rdf:Description>`))

  it('prefers the default language of the caption', () => {
    const list = `<rdf:Alt><rdf:li xml:lang="vi">Chào</rdf:li><rdf:li xml:lang="x-default">Hello</rdf:li></rdf:Alt>`
    expect(read('', `<dc:description>${list}</dc:description>`)).toMatchObject({ caption: 'Hello' })
    const other = `<rdf:Alt><rdf:li xml:lang="vi">Chào</rdf:li></rdf:Alt>`
    expect(read('', `<dc:description>${other}</dc:description>`)).toMatchObject({ caption: 'Chào' })
    expect(read('dc:description="Short"')).toMatchObject({ caption: 'Short' })
  })

  it('notices a location in both XMP forms', () => {
    expect(read('exif:GPSLatitude="1,2N"')).toMatchObject({ hasLocation: true })
    expect(read('', '<exif:GPSLongitude>1,2E</exif:GPSLongitude>')).toMatchObject({
      hasLocation: true
    })
    expect(read('exif:GPSVersionID="2.3.0.0"')).toMatchObject({ hasLocation: false })
  })
})

describe('files that cannot be shown', () => {
  it.each([
    ['empty', ''],
    ['only whitespace', '  \n'],
    ['not XML', 'hello'],
    ['cut off', EXAMPLE.slice(0, 2000)],
    ['mismatched tags', '<a><b></a>'],
    ['undeclared prefix', '<a><b:c/></a>'],
    ['undefined entity', '<a>&nope;</a>'],
    ['two root elements', '<a/><b/>']
  ])('reports invalid XML: %s', (_case, xml) => {
    expect(parseXmp(xml)).toEqual({ ok: false, error: 'invalid-xml' })
  })

  it.each([
    ['unrelated XML', '<note>hi</note>'],
    ['XMP without crs', xmp(`<rdf:Description rdf:about=""/>`)]
  ])('finds no Camera Raw settings: %s', (_case, xml) => {
    expect(parseXmp(xml)).toEqual({ ok: true, settings: [], hasLocation: false })
  })

  it('does not expand nested entities', () => {
    const xml = `<!DOCTYPE a [<!ENTITY x "xxxxxxxxxx"><!ENTITY y "&x;&x;&x;&x;">]><a>&y;</a>`
    expect(parseXmp(xml).ok).toBe(false)
  })
})
