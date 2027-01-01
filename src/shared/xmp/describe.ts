import type { Structure } from './values'

/** Nested data such as a mask or a look, in a form that people can read. */
export interface Entry {
  title: string
  /** For example "Circular Gradient". */
  type?: string
  isOn?: boolean
  amount?: string
  /** Everything else that has a meaning on its own. */
  details: { label: string; value: string }[]
  groups: { label: string; entries: Entry[] }[]
}

const TITLES = ['CorrectionName', 'MaskName', 'Name']
const SWITCHES = ['CorrectionActive', 'MaskActive', 'Active']
const AMOUNTS = ['CorrectionAmount', 'MaskValue', 'BlurAmount', 'Amount', 'Opacity']
const TYPE = 'What'

/** Long lists, such as the strokes of a brush, are cut here. The XML still has all of them. */
const MAX_LENGTH = 80

/** `label` names the entries that have no name of their own, for example "Mask 2". */
export function describeStructures(structures: readonly Structure[], label: string): Entry[] {
  return structures.map((fields, index) => {
    const texts = new Map<string, string>()
    const groups: Entry['groups'] = []
    for (const { name, value } of fields) {
      if (typeof value === 'string') {
        texts.set(name, value)
      } else if (value.length > 0) {
        const groupLabel = toLabel(name)
        groups.push({
          label: groupLabel,
          entries: describeStructures(value, groupLabel.replace(/s$/, ''))
        })
      }
    }
    const take = (names: string[]) => {
      const name = names.find((candidate) => texts.has(candidate))
      if (!name) return undefined
      const text = texts.get(name)
      texts.delete(name)
      return text?.trim()
    }

    const title = take(TITLES) || (structures.length > 1 ? `${label} ${index + 1}` : label)
    const isOn = take(SWITCHES)?.toLowerCase()
    const type = take([TYPE])
    return {
      title,
      // "Correction" only repeats that this is a mask.
      type: type && type !== 'Correction' ? splitWords(type.replace(/^Mask\//, '')) : undefined,
      isOn: isOn === 'true' ? true : isOn === 'false' ? false : undefined,
      amount: shorten(take(AMOUNTS)),
      details: [...texts]
        .filter(([name, text]) => isUseful(name, text))
        .map(([name, text]) => ({ label: toLabel(name), value: shorten(text) ?? '' })),
      groups
    }
  })
}

/** Camera Raw writes it into every mask. It changes nothing at 100. */
const REFINE_SATURATION = 'LocalCurveRefineSaturation'

/** Leaves out identifiers, and adjustments that a mask does not use. */
function isUseful(name: string, text: string): boolean {
  if (/(ID|Digest)$/.test(name) || text.trim() === '') return false
  return !(name.startsWith('Local') && Number(text) === (name === REFINE_SATURATION ? 100 : 0))
}

/** `LocalExposure2012` becomes "Exposure", and `MaskInverted` becomes "Inverted". */
function toLabel(name: string): string {
  return splitWords(name.replace(/^(Local|Mask|Correction)(?=[A-Z])/, '').replace(/2012$/, ''))
}

function splitWords(name: string): string {
  return name.replace(/([a-z])(?=[A-Z])/g, '$1 ')
}

function shorten(text: string | undefined): string | undefined {
  if (text === undefined) return undefined
  // Camera Raw pads many numbers: 1.000000
  const short = text.trim().replace(/^([+-]?\d+)\.0+$|^([+-]?\d+\.\d*[1-9])0+$/, '$1$2')
  return short.length > MAX_LENGTH ? `${short.slice(0, MAX_LENGTH)}…` : short
}
