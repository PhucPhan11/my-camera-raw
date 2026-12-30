export type CurvePoint = readonly [x: number, y: number]

export type SettingValue =
  | { kind: 'number'; number: number }
  | { kind: 'boolean'; boolean: boolean }
  | { kind: 'text' }
  | { kind: 'curve'; points: CurvePoint[] }
  | { kind: 'list'; items: string[] }
  /** Nested data such as masks. It is not interpreted; `raw` holds its XML. */
  | { kind: 'structure' }

export interface Setting {
  /** Property name without its namespace prefix, for example `Exposure2012`. */
  name: string
  /** The value exactly as written in the file. */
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
