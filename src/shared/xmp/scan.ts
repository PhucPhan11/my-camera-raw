import { NS } from './names'

/** Where the parts of an XML document are in its text, so that single parts can be replaced. */
export interface ScannedElement {
  /** The name as written, for example `crs:Look`. */
  name: string
  namespace: string | undefined
  local: string
  /** From `<` to after the last `>`. */
  start: number
  end: number
  /** After the `>` of the start tag. */
  contentStart: number
  /** At the `<` of the end tag. The same as `contentStart` in `<empty/>` elements. */
  contentEnd: number
  isEmptyTag: boolean
  attributes: ScannedAttribute[]
  children: ScannedElement[]
  /** The namespaces that prefixes stand for here. The default namespace has the prefix "". */
  prefixes: ReadonlyMap<string, string>
}

export interface ScannedAttribute {
  namespace: string | undefined
  local: string
  /** Includes the white space before the attribute. */
  start: number
  end: number
  /** The text between the quotes. */
  valueStart: number
  valueEnd: number
  quote: string
}

export class ScanError extends Error {}

const TAG_NAME = /[^\s/>]+/y
const ATTRIBUTE = /\s+([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y
const TAG_END = /\s*(\/?)>/y

/**
 * Finds all elements of a document that is known to be well-formed. Anything unusual, such as a
 * document type, throws a `ScanError`, because guessing could damage the file.
 */
export function scan(xml: string): ScannedElement {
  const open: ScannedElement[] = []
  let root: ScannedElement | undefined
  let at = 0

  const skipPast = (text: string) => {
    const found = xml.indexOf(text, at)
    if (found === -1) throw new ScanError(`No ${text}`)
    at = found + text.length
  }
  const match = (pattern: RegExp) => {
    pattern.lastIndex = at
    const result = pattern.exec(xml)
    if (result) at = pattern.lastIndex
    return result
  }

  for (;;) {
    at = xml.indexOf('<', at)
    if (at === -1) break
    if (xml.startsWith('<!--', at)) skipPast('-->')
    else if (xml.startsWith('<![CDATA[', at)) skipPast(']]>')
    else if (xml.startsWith('<?', at)) skipPast('?>')
    else if (xml.startsWith('<!', at)) throw new ScanError('Document types are not supported')
    else if (xml.startsWith('</', at)) {
      const element = open.pop()
      if (!element) throw new ScanError('Unexpected end tag')
      element.contentEnd = at
      skipPast('>')
      element.end = at
    } else {
      const parent = open.at(-1)
      const element = readStartTag(parent?.prefixes ?? new Map([['xml', NS.xml]]))
      if (parent) parent.children.push(element)
      else if (root) throw new ScanError('More than one root element')
      else root = element
      if (!element.isEmptyTag) open.push(element)
    }
  }
  if (!root || open.length > 0) throw new ScanError('Not a complete document')
  return root

  function readStartTag(inherited: ReadonlyMap<string, string>): ScannedElement {
    const start = at++
    const name = match(TAG_NAME)?.[0]
    if (!name) throw new ScanError('No tag name')

    const found: (Omit<ScannedAttribute, 'namespace'> & { prefix: string })[] = []
    let prefixes = inherited
    for (;;) {
      const attributeStart = at
      const result = match(ATTRIBUTE)
      if (!result) break
      const [prefix, local] = splitName(result[1] ?? '')
      const value = result[2] ?? result[3] ?? ''
      const valueEnd = at - 1
      if (prefix === 'xmlns' || (prefix === '' && local === 'xmlns')) {
        prefixes = new Map(prefixes).set(prefix === '' ? '' : local, value)
      }
      found.push({
        prefix,
        local,
        start: attributeStart,
        end: at,
        valueStart: valueEnd - value.length,
        valueEnd,
        quote: xml.charAt(valueEnd)
      })
    }
    const end = match(TAG_END)
    if (!end) throw new ScanError('No end of the tag')

    const [prefix, local] = splitName(name)
    return {
      name,
      namespace: prefixes.get(prefix),
      local,
      start,
      end: at,
      contentStart: at,
      contentEnd: at,
      isEmptyTag: end[1] === '/',
      attributes: found.map(({ prefix, ...attribute }) => ({
        ...attribute,
        // An attribute without a prefix has no namespace, whatever the default one is.
        namespace: prefix === 'xmlns' ? NS.xmlns : prefix ? prefixes.get(prefix) : undefined
      })),
      children: [],
      prefixes
    }
  }
}

function splitName(name: string): [prefix: string, local: string] {
  const colon = name.indexOf(':')
  return colon === -1 ? ['', name] : [name.slice(0, colon), name.slice(colon + 1)]
}
