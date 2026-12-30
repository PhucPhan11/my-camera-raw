import { DOMParser, onErrorStopParsing, type Document, type Element } from '@xmldom/xmldom'
import { convertList, convertText, type Setting } from './values'

const CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/'
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const XML = 'http://www.w3.org/XML/1998/namespace'
const DC = 'http://purl.org/dc/elements/1.1/'
const EXIF = 'http://ns.adobe.com/exif/1.0/'
const XMLNS = 'http://www.w3.org/2000/xmlns/'

export interface XmpData {
  /** Camera Raw settings. Empty if the document has none. */
  settings: Setting[]
  /** The description of the photo, `dc:description`. */
  caption?: string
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
  for (const rdf of document.getElementsByTagNameNS(RDF, 'RDF')) {
    for (const description of childElements(rdf)) {
      if (!isRdf(description, 'Description')) continue
      for (const { namespaceURI, localName, value } of description.attributes) {
        if (namespaceURI === EXIF && localName?.startsWith('GPSL')) hasLocation = true
        if (namespaceURI === DC && localName === 'description') caption = value
        if (namespaceURI === CRS && localName) {
          settings.set(localName, { name: localName, raw: value, value: convertText(value) })
        }
      }
      for (const element of childElements(description)) {
        const { namespaceURI, localName } = element
        if (namespaceURI === EXIF && localName?.startsWith('GPSL')) hasLocation = true
        if (namespaceURI === DC && localName === 'description') caption = readCaption(element)
        if (element.namespaceURI === CRS && element.localName) {
          settings.set(element.localName, readElement(element.localName, element))
        }
      }
    }
  }

  return {
    ok: true,
    settings: [...settings.values()],
    caption: caption?.trim() || undefined,
    hasLocation
  }
}

/** Captions can exist in several languages. The default one is marked, or else comes first. */
function readCaption(element: Element): string {
  const entries = [...element.getElementsByTagNameNS(RDF, 'li')]
  const chosen =
    entries.find((entry) => entry.getAttributeNS(XML, 'lang') === 'x-default') ?? entries[0]
  return (chosen ?? element).textContent ?? ''
}

function readElement(name: string, element: Element): Setting {
  const children = childElements(element)
  const [container] = children

  if (!container && !hasDataAttributes(element)) {
    const raw = element.textContent ?? ''
    return { name, raw, value: convertText(raw) }
  }

  if (
    container &&
    children.length === 1 &&
    (isRdf(container, 'Seq') || isRdf(container, 'Bag') || isRdf(container, 'Alt'))
  ) {
    const entries = childElements(container)
    const isPlain = entries.every(
      (entry) => childElements(entry).length === 0 && !hasDataAttributes(entry)
    )
    if (isPlain) {
      const items = entries.map((entry) => entry.textContent ?? '')
      return { name, raw: items.join('; '), value: convertList(items) }
    }
  }

  return { name, raw: element.toString(), value: { kind: 'structure' } }
}

function childElements(parent: Element): Element[] {
  return [...parent.childNodes].filter((node): node is Element => node.nodeType === 1)
}

function isRdf(element: Element, localName: string): boolean {
  return element.namespaceURI === RDF && element.localName === localName
}

/** Whether an element carries data in attributes, ignoring `xmlns:*` and `xml:lang`. */
function hasDataAttributes(element: Element): boolean {
  return [...element.attributes].some(
    ({ namespaceURI }) => namespaceURI !== XMLNS && namespaceURI !== XML
  )
}
