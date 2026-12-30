export type CurvePoint = readonly [x: number, y: number]

export type SettingValue =
  | { kind: 'number'; number: number }
  | { kind: 'boolean'; boolean: boolean }
  | { kind: 'text' }
  | { kind: 'curve'; points: CurvePoint[] }
  | { kind: 'list'; items: string[] }
  /** Nested data such as masks: one entry for a single structure, or one for each list item. */
  | { kind: 'structure'; entries: Structure[] }

/** The fields of one piece of nested data, in the order of the file. */
export type Structure = { name: string; value: string | Structure[] }[]

export interface Setting {
  /** Property name without its namespace prefix, for example `Exposure2012`. */
  name: string
  /** The value exactly as written in the file. For nested data, its XML. */
  raw: string
  value: SettingValue
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)$/
const POINT = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/

export function convertText(raw: string): SettingValue {
  const text = raw.trim()
  if (NUMBER.test(text)) return { kind: 'number', number: Number(text) }
  if (/^true$/i.test(text)) return { kind: 'boolean', boolean: true }
  if (/^false$/i.test(text)) return { kind: 'boolean', boolean: false }
  return { kind: 'text' }
}

export function convertList(items: string[]): SettingValue {
  const points: CurvePoint[] = []
  for (const item of items) {
    const match = POINT.exec(item)
    if (!match) return { kind: 'list', items }
    points.push([Number(match[1]), Number(match[2])])
  }
  return points.length >= 2 ? { kind: 'curve', points } : { kind: 'list', items }
}
