import { DOMParser, onErrorStopParsing, type Element, type Node } from '@xmldom/xmldom'
import { writeGlow } from './glow-names'
import { NS, OWN_PREFIX } from './names'
import { parseXmp } from './parse'
import { scan, type ScannedElement } from './scan'

/** New text, new list items, or `null` to remove the property. */
export type PropertyChange = string | readonly string[] | null

/** Changes to properties, by namespace and name. */
export interface XmpChanges {
  crs?: Readonly<Record<string, PropertyChange>>
  /** Settings of this app itself. */
  mcr?: Readonly<Record<string, PropertyChange>>
  xmp?: Readonly<Record<string, PropertyChange>>
}

/** Sorts changes to settings, which have their names inside the app, by namespace. */
export function settingChanges(changes: Readonly<Record<string, PropertyChange>>): XmpChanges {
  const isOwn = (name: string) => name.startsWith(OWN_PREFIX)
  const entries = Object.entries(changes)
  return {
    crs: Object.fromEntries(entries.filter(([name]) => !isOwn(name))),
    mcr: Object.fromEntries(
      entries
        .filter(([name]) => isOwn(name))
        .map(([name, value]) => [name.slice(OWN_PREFIX.length), value] as const)
    )
  }
}

/** The change could not be made without a risk to the rest of the file. */
export class UnsafeChangeError extends Error {}

type Namespace = 'crs' | 'mcr' | 'xmp'
export interface Change {
  namespace: Namespace
  name: string
  value: PropertyChange
}
interface Patch {
  start: number
  end: number
  text: string
}

/**
 * Camera Raw needs these to use the settings of a file. Without a process version, it would apply
 * the oldest one, which ignores most settings. The values are those of the example sidecar.
 */
const REQUIRED = { Version: '15.0', ProcessVersion: '11.0', HasSettings: 'True' }

/**
 * Changes properties of an XMP document and nothing else. It replaces only their text, so the
 * order, formatting and all unknown data stay as they are. The result is then compared with the
 * original, and an `UnsafeChangeError` is thrown if anything else is different.
 */
export function updateXmp(xml: string, changes: XmpChanges, now: Date): string {
  let updated: string
  let list: Change[]
  try {
    const document = scan(xml)
    const descriptions = findAll(document, 'RDF').flatMap((rdf) =>
      rdf.children.filter((child) => isRdf(child, 'Description'))
    )
    list = toList(changes, descriptions, xml)
    if (list.length === 0) return xml
    if (find(descriptions, 'xmp', 'MetadataDate').length > 0) {
      list.push({ namespace: 'xmp', name: 'MetadataDate', value: toXmpDate(now) })
    }
    updated = applyPatches(xml, new Patcher(xml, descriptions).patches(list))
  } catch (error) {
    throw new UnsafeChangeError('The file has an unusual form', { cause: error })
  }
  checkOnlyChanged(xml, updated, list)
  return updated
}

/** A sidecar without any settings yet, for a photo with this file extension. */
export function newSidecar(photoExtension: string, now: Date): string {
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="My Camera Raw">
 <rdf:RDF xmlns:rdf="${NS.rdf}">
  <rdf:Description rdf:about=""
    xmlns:xmp="${NS.xmp}"
    xmlns:photoshop="${NS.photoshop}"
    xmlns:crs="${NS.crs}"
   xmp:MetadataDate="${toXmpDate(now)}"
   photoshop:SidecarForExtension="${escapeXml(photoExtension.toUpperCase())}"/>
 </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>
`
}

function toList(changes: XmpChanges, descriptions: ScannedElement[], xml: string): Change[] {
  const result = parseXmp(xml)
  const settings = result.ok ? result.settings : []
  const own = Object.entries(changes.mcr ?? {}).map(([name, value]) => [OWN_PREFIX + name, value])
  const stored = settingChanges(writeGlow(settings, { ...changes.crs, ...Object.fromEntries(own) }))
  const crs: Record<string, PropertyChange> = { ...stored.crs }
  if (Object.values(crs).some((value) => value !== null)) {
    const has = (name: string) => find(descriptions, 'crs', name).length > 0
    if (!has('ProcessVersion')) {
      for (const [name, value] of Object.entries(REQUIRED)) if (!has(name)) crs[name] ??= value
    }
    const flag = settings.find(({ name }) => name === 'HasSettings')
    if (flag?.raw.toLowerCase() === 'false') crs['HasSettings'] ??= REQUIRED.HasSettings
  }
  const toChanges = (namespace: Namespace, record: Readonly<Record<string, PropertyChange>>) =>
    Object.entries(record)
      .map(([name, value]) => ({ namespace, name, value }))
      .filter(({ name, value }) => value !== null || find(descriptions, namespace, name).length > 0)
  return [
    ...toChanges('crs', crs),
    ...toChanges('mcr', stored.mcr ?? {}),
    ...toChanges('xmp', changes.xmp ?? {})
  ]
}

/** Works out which parts of the text to replace. */
class Patcher {
  private readonly declared = new Map<Namespace, string>()
  private readonly newAttributes: string[] = []
  private readonly newChildren: string[] = []
  private readonly target: ScannedElement

  constructor(
    private readonly xml: string,
    private readonly descriptions: ScannedElement[]
  ) {
    // New settings go where the others are.
    const [first] = descriptions
    const target = descriptions.find((description) => hasProperties(description, 'crs')) ?? first
    if (!target) throw new Error('No rdf:Description')
    this.target = target
  }

  patches(changes: Change[]): Patch[] {
    const patches = changes.flatMap((change) => this.patchesFor(change))
    return [...patches, ...this.additions()]
  }

  private patchesFor(change: Change): Patch[] {
    const { namespace, name, value } = change
    const patches: Patch[] = []
    let isWritten = false
    // A property should exist only once. If it does not, all copies get the new value.
    for (const { owner, attribute, element } of find(this.descriptions, namespace, name)) {
      if (attribute) {
        if (typeof value === 'string') {
          const { valueStart, valueEnd, quote } = attribute
          patches.push({ start: valueStart, end: valueEnd, text: escapeXml(value, quote) })
          isWritten = true
        } else {
          patches.push({ start: attribute.start, end: attribute.end, text: '' })
        }
      } else if (element) {
        const before = this.spaceBefore(element.start)
        patches.push(
          value === null
            ? { start: element.start - before.length, end: element.end, text: '' }
            : {
                start: element.start,
                end: element.end,
                text: this.toElement(owner, change, before || '\n')
              }
        )
        isWritten ||= value !== null
      }
    }
    if (!isWritten && value !== null) this.add(change)
    return patches
  }

  private add(change: Change): void {
    const { namespace, name, value } = change
    const { attributes } = this.target
    const usesElements =
      !attributes.some((attribute) => attribute.namespace === NS[namespace]) &&
      this.target.children.some((child) => child.namespace === NS[namespace])
    if (typeof value === 'string' && !usesElements) {
      const prefix = this.prefixFor(this.target, namespace, false)
      this.newAttributes.push(`${prefix}:${name}="${escapeXml(value)}"`)
    } else {
      this.newChildren.push(this.toElement(this.target, change, this.childIndent()))
    }
  }

  private additions(): Patch[] {
    const { target, xml } = this
    const patches: Patch[] = []
    if (this.newAttributes.length > 0) {
      const last =
        target.attributes.filter(({ namespace }) => namespace === NS.crs).at(-1) ??
        target.attributes.at(-1)
      const at = last?.end ?? target.start + 1 + target.name.length
      const space = last ? (/^\s+/.exec(xml.slice(last.start))?.[0] ?? ' ') : ' '
      patches.push({
        start: at,
        end: at,
        text: this.newAttributes.map((text) => space + text).join('')
      })
    }
    if (this.newChildren.length > 0) {
      const indent = this.childIndent()
      const children = this.newChildren.map((text) => indent + text).join('')
      if (target.isEmptyTag) {
        const slash = xml.lastIndexOf('/', target.end)
        const text = `>${children}${this.spaceBefore(target.start)}</${target.name}>`
        patches.push({ start: slash, end: target.end, text })
      } else {
        const at = target.contentEnd - this.spaceBefore(target.contentEnd).length
        const start = Math.max(at, target.contentStart)
        patches.push({ start, end: start, text: children })
      }
    }
    return patches
  }

  private toElement(owner: ScannedElement, change: Change, indent: string): string {
    const { namespace, name, value } = change
    const prefix = this.prefixFor(owner, namespace, true)
    const tag = prefix ? `${prefix}:${name}` : name
    if (typeof value === 'string') return `<${tag}>${escapeXml(value)}</${tag}>`
    const rdfPrefix = findPrefix(owner, NS.rdf, true)
    if (rdfPrefix === undefined) throw new Error('No prefix for RDF')
    const rdf = rdfPrefix && `${rdfPrefix}:`
    const items = (value ?? []).map((item) => `${indent}  <${rdf}li>${escapeXml(item)}</${rdf}li>`)
    return `<${tag}>${indent} <${rdf}Seq>${items.join('')}${indent} </${rdf}Seq>${indent}</${tag}>`
  }

  /** Finds the prefix for a namespace, or declares a new one on the target. */
  private prefixFor(owner: ScannedElement, namespace: Namespace, allowDefault: boolean): string {
    const existing = findPrefix(owner, NS[namespace], allowDefault)
    if (existing !== undefined) return existing
    if (owner !== this.target) throw new Error('No prefix for the property')
    const declared = this.declared.get(namespace)
    if (declared) return declared
    let prefix: string = namespace
    while (owner.prefixes.has(prefix)) prefix += 'x'
    this.declared.set(namespace, prefix)
    this.newAttributes.push(`xmlns:${prefix}="${NS[namespace]}"`)
    return prefix
  }

  /** The line break and spaces before a child, copied from one that exists. */
  private childIndent(): string {
    const [first] = this.target.children
    const space = first ? this.spaceBefore(first.start) : ''
    return space || `${this.spaceBefore(this.target.start) || '\n'} `
  }

  private spaceBefore(position: number): string {
    let start = position
    while (start > 0 && /\s/.test(this.xml.charAt(start - 1))) start--
    return this.xml.slice(start, position)
  }
}

function applyPatches(xml: string, patches: Patch[]): string {
  let result = ''
  let at = 0
  for (const { start, end, text } of patches.toSorted(
    (a, b) => a.start - b.start || a.end - b.end
  )) {
    if (start < at) throw new Error('Two changes overlap')
    result += xml.slice(at, start) + text
    at = end
  }
  return result + xml.slice(at)
}

/** Throws unless the changes are all there, and everything else is as before. */
export function checkOnlyChanged(before: string, after: string, changes: readonly Change[]): void {
  const changed = new Set(changes.map(({ namespace, name }) => `${NS[namespace]}${name}`))
  const original = parseDocument(before)
  const updated = parseDocument(after)
  if (summarize(original, changed) !== summarize(updated, changed)) {
    throw new UnsafeChangeError('Saving would change something else')
  }

  const result = parseXmp(after)
  const settings = new Map(result.ok ? result.settings.map(({ name, raw }) => [name, raw]) : [])
  const properties = new Map([
    ['Rating', result.ok ? result.rating?.toString() : undefined],
    ['Label', result.ok ? result.label : undefined]
  ])
  for (const { namespace, name, value } of changes) {
    if (namespace === 'xmp') {
      if (properties.has(name) && properties.get(name) !== (value ?? undefined)) {
        throw new UnsafeChangeError(`${name} was not saved`)
      }
      continue
    }
    const expected =
      value === null ? undefined : typeof value === 'string' ? value : value.join('; ')
    const setting = settings.get(namespace === 'mcr' ? OWN_PREFIX + name : name)
    if (setting !== expected) throw new UnsafeChangeError(`${name} was not saved`)
  }
}

function parseDocument(xml: string): Element {
  const { documentElement } = new DOMParser({ onError: onErrorStopParsing }).parseFromString(
    xml.replace(/^\uFEFF/, ''),
    'text/xml'
  )
  if (!documentElement) throw new UnsafeChangeError('Empty document')
  return documentElement
}

/** Lists all elements, attributes and text, except for the changed properties and white space. */
function summarize(root: Element, changed: ReadonlySet<string>): string {
  const lines: string[] = []
  const pending: { node: Node; isProperty: boolean }[] = [{ node: root, isProperty: false }]
  for (let next = pending.pop(); next; next = pending.pop()) {
    const { node, isProperty } = next
    if (node.nodeType !== 1) {
      const text = node.nodeValue ?? ''
      if (text.trim() !== '') lines.push(JSON.stringify([node.nodeType, text]))
      continue
    }
    const element = node as Element
    const id = `${element.namespaceURI}${element.localName}`
    if (isProperty && changed.has(id)) continue
    const parent = element.parentNode as Element | null
    const isDescription =
      id === `${NS.rdf}Description` && parent?.namespaceURI === NS.rdf && parent.localName === 'RDF'
    const attributes = [...element.attributes]
      .filter(({ namespaceURI }) => namespaceURI !== NS.xmlns)
      .map(({ namespaceURI, localName, value }) => [`${namespaceURI ?? ''}${localName}`, value])
      .filter(([name = '']) => !(isDescription && changed.has(name)))
      .map((pair) => JSON.stringify(pair))
      .toSorted()
    lines.push(JSON.stringify([id, attributes]))
    // Marks where the element ends, so that moving a child elsewhere is noticed.
    const children = [...element.childNodes].map((child) => ({
      node: child,
      isProperty: isDescription
    }))
    lines.push(String(children.filter(({ node }) => !isIgnored(node, isDescription)).length))
    pending.push(...children.toReversed())
  }
  return lines.join('\n')

  function isIgnored(node: Node, inDescription: boolean): boolean {
    if (node.nodeType !== 1) return (node.nodeValue ?? '').trim() === ''
    const { namespaceURI, localName } = node as Element
    return inDescription && changed.has(`${namespaceURI}${localName}`)
  }
}

function find(descriptions: readonly ScannedElement[], namespace: Namespace, name: string) {
  const uri = NS[namespace]
  return descriptions.flatMap((owner) => [
    ...owner.attributes
      .filter((attribute) => attribute.namespace === uri && attribute.local === name)
      .map((attribute) => ({ owner, attribute, element: undefined })),
    ...owner.children
      .filter((element) => element.namespace === uri && element.local === name)
      .map((element) => ({ owner, attribute: undefined, element }))
  ])
}

function hasProperties({ attributes, children }: ScannedElement, namespace: Namespace): boolean {
  return [...attributes, ...children].some((property) => property.namespace === NS[namespace])
}

function findAll(root: ScannedElement, rdfName: string): ScannedElement[] {
  const found: ScannedElement[] = []
  const pending = [root]
  for (let element = pending.pop(); element; element = pending.pop()) {
    if (isRdf(element, rdfName)) found.push(element)
    pending.push(...element.children)
  }
  return found.toSorted((a, b) => a.start - b.start)
}

const isRdf = ({ namespace, local }: ScannedElement, name: string): boolean =>
  namespace === NS.rdf && local === name

function findPrefix(
  { prefixes }: ScannedElement,
  uri: string,
  allowDefault: boolean
): string | undefined {
  for (const [prefix, value] of prefixes) {
    if (value === uri && (prefix !== '' || allowDefault)) return prefix
  }
  return undefined
}

function escapeXml(text: string, quote = '"'): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(quote === "'" ? /'/g : /"/g, quote === "'" ? '&apos;' : '&quot;')
}

/** XMP dates use local time with its offset: `2026-12-30T09:15:00+07:00`. */
export function toXmpDate(date: Date): string {
  const two = (value: number) => String(Math.trunc(Math.abs(value))).padStart(2, '0')
  const offset = -date.getTimezoneOffset()
  const local = new Date(date.getTime() + offset * 60_000).toISOString().slice(0, 19)
  return `${local}${offset < 0 ? '-' : '+'}${two(offset / 60)}:${two(offset % 60)}`
}
