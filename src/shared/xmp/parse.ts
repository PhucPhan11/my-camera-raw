import { DOMParser, onErrorStopParsing, type Document, type Element } from '@xmldom/xmldom'
import { convertList, convertText, type Setting } from './values'

const CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/'
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#'
const XML = 'http://www.w3.org/XML/1998/namespace'
const XMLNS = 'http://www.w3.org/2000/xmlns/'

export type XmpError = 'invalid-xml' | 'no-camera-raw-settings'

export type ParseResult = { ok: true; settings: Setting[] } | { ok: false; error: XmpError }

/**
 * Reads the Camera Raw settings from an XMP document.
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
  for (const rdf of document.getElementsByTagNameNS(RDF, 'RDF')) {
    for (const description of childElements(rdf)) {
      if (!isRdf(description, 'Description')) continue
      for (const { namespaceURI, localName, value } of description.attributes) {
        if (namespaceURI === CRS && localName) {
          settings.set(localName, { name: localName, raw: value, value: convertText(value) })
        }
      }
      for (const element of childElements(description)) {
        if (element.namespaceURI === CRS && element.localName) {
          settings.set(element.localName, readElement(element.localName, element))
        }
      }
    }
  }

  return settings.size > 0
    ? { ok: true, settings: [...settings.values()] }
    : { ok: false, error: 'no-camera-raw-settings' }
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
