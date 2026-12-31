import { DOMParser, onErrorStopParsing, type Document, type Element } from '@xmldom/xmldom'
import { NS, OWN_PREFIX } from './names'
import { convertList, convertText, type Setting, type Structure } from './values'

/** Attributes in these say how to read the XML. They are not data. */
const XML_ONLY: ReadonlySet<string> = new Set([NS.xmlns, NS.xml, NS.rdf])

/** Real files stay far below this. Deeper data is only available as XML. */
const MAX_DEPTH = 12

export interface XmpData {
  /** Camera Raw settings, and those of this app itself. Empty if the document has none. */
  settings: Setting[]
  /** The description of the photo, `dc:description`. */
  caption?: string
  /** Stars from 0 to 5, or -1 for a rejected photo. */
  rating?: number
  /** The name of the color label. */
  label?: string
  /** Whether the document contains the place where the photo was taken. */
  hasLocation: boolean
}

export type ParseResult = ({ ok: true } & XmpData) | { ok: false; error: 'invalid-xml' }

/**
 * Reads the Camera Raw settings and a few other properties from an XMP document.
 *
 * XMP allows a property to be an attribute of `rdf:Description` or a child element of it, and
 * any prefix can stand for the Camera Raw namespace. Both forms are read, by namespace URI.
 */
export function parseXmp(xml: string): ParseResult {
  let document: Document
  try {
    document = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
      xml.replace(/^\uFEFF/, ''),
      'text/xml'
    )
  } catch {
    return { ok: false, error: 'invalid-xml' }
  }

  const settings = new Map<string, Setting>()
  let caption: string | undefined
  let hasLocation = false
  const xmp = new Map<string, string>()
  for (const rdf of document.getElementsByTagNameNS(NS.rdf, 'RDF')) {
    for (const description of childElements(rdf)) {
      if (!isRdf(description, 'Description')) continue
      for (const { namespaceURI, localName, value } of description.attributes) {
        if (namespaceURI === NS.exif && localName?.startsWith('GPSL')) hasLocation = true
        if (namespaceURI === NS.dc && localName === 'description') caption = value
        if (namespaceURI === NS.xmp && localName) xmp.set(localName, value)
        const name = settingName(namespaceURI, localName)
        if (name) settings.set(name, { name, raw: value, value: convertText(value) })
      }
      for (const element of childElements(description)) {
        const { namespaceURI, localName } = element
        if (namespaceURI === NS.exif && localName?.startsWith('GPSL')) hasLocation = true
        if (namespaceURI === NS.dc && localName === 'description') caption = readCaption(element)
        if (namespaceURI === NS.xmp && localName) xmp.set(localName, element.textContent ?? '')
        const name = settingName(namespaceURI, localName)
        if (name) settings.set(name, readElement(name, element))
      }
    }
  }

  return {
    ok: true,
    settings: [...settings.values()],
    caption: caption?.trim() || undefined,
    rating: toRating(xmp.get('Rating')),
    label: xmp.get('Label')?.trim() || undefined,
    hasLocation
  }
}

/** The name of a setting inside the app, or `undefined` for other properties. */
function settingName(namespace: string | null, name: string | null): string | undefined {
  if (!name) return undefined
  if (namespace === NS.crs) return name
  return namespace === NS.mcr ? OWN_PREFIX + name : undefined
}

function toRating(text: string | undefined): number | undefined {
  const rating = Math.round(Number(text?.trim() || NaN))
  return rating >= -1 && rating <= 5 ? rating : undefined
}

/** Captions can exist in several languages. The default one is marked, or else comes first. */
function readCaption(element: Element): string {
  const entries = [...element.getElementsByTagNameNS(NS.rdf, 'li')]
  const chosen =
    entries.find((entry) => entry.getAttributeNS(NS.xml, 'lang') === 'x-default') ?? entries[0]
  return (chosen ?? element).textContent ?? ''
}

function readElement(name: string, element: Element): Setting {
  if (isPlain(element)) {
    const raw = element.textContent ?? ''
    return { name, raw, value: convertText(raw) }
  }
  const list = listItems(element)
  if (list?.every(isPlain)) {
    const items = list.map((item) => item.textContent ?? '')
    return { name, raw: items.join('; '), value: convertList(items) }
  }
  const entries = (list ?? [element]).map((entry) => readStructure(entry, 1))
  return { name, raw: element.toString(), value: { kind: 'structure', entries } }
}

/** Fields can be attributes, child elements, or either of them on a nested `rdf:Description`. */
function readStructure(element: Element, depth: number): Structure {
  const fields: Structure = []
  if (isPlain(element)) return [{ name: 'Value', value: element.textContent ?? '' }]
  for (const { namespaceURI, localName, value } of element.attributes) {
    if (localName && !XML_ONLY.has(namespaceURI ?? '')) {
      fields.push({ name: localName, value })
    }
  }
  if (depth > MAX_DEPTH) return fields
  for (const child of childElements(element)) {
    const name = child.localName ?? child.nodeName
    const list = listItems(child)
    if (isRdf(child, 'Description')) {
      fields.push(...readStructure(child, depth + 1))
    } else if (isPlain(child)) {
      fields.push({ name, value: child.textContent ?? '' })
    } else if (list?.every(isPlain)) {
      fields.push({ name, value: list.map((item) => item.textContent ?? '').join('; ') })
    } else {
      const entries = (list ?? [child]).map((entry) => readStructure(entry, depth + 1))
      fields.push({ name, value: entries })
    }
  }
  return fields
}

/** The items if an element holds an RDF list and nothing else. */
function listItems(element: Element): Element[] | undefined {
  const [container, ...others] = childElements(element)
  const isList =
    container &&
    others.length === 0 &&
    (isRdf(container, 'Seq') || isRdf(container, 'Bag') || isRdf(container, 'Alt'))
  return isList ? childElements(container) : undefined
}

/** Whether an element holds only text. */
function isPlain(element: Element): boolean {
  return childElements(element).length === 0 && !hasDataAttributes(element)
}

function childElements(parent: Element): Element[] {
  return [...parent.childNodes].filter((node): node is Element => node.nodeType === 1)
}

function isRdf(element: Element, localName: string): boolean {
  return element.namespaceURI === NS.rdf && element.localName === localName
}

/** Whether an element carries data in attributes, ignoring `xmlns:*` and `xml:lang`. */
function hasDataAttributes(element: Element): boolean {
  return [...element.attributes].some(
    ({ namespaceURI }) => namespaceURI !== NS.xmlns && namespaceURI !== NS.xml
  )
}
