import { GLOW } from '../xmp/names'
import type { PropertyChange } from '../xmp/write'
import { convertList, convertText, type Setting } from '../xmp/values'

/** New text for a setting, or new items for a list such as the points of a curve. */
export type EditValue = string | readonly string[]

/** The settings that differ from the opened file, by name. */
export type Edits = Readonly<Record<string, EditValue>>

/** Camera Raw calls these "Custom" as soon as one of the settings they stand for is changed. */
export const PRESET_NAMES = [
  { name: 'WhiteBalance', settings: ['Temperature', 'Tint'] },
  {
    name: 'ToneCurveName2012',
    settings: [
      'ToneCurvePV2012',
      'ToneCurvePV2012Red',
      'ToneCurvePV2012Green',
      'ToneCurvePV2012Blue'
    ]
  }
]

/** Changes one setting. Going back to the value in the file removes the edit. */
export function setEdit(
  settings: readonly Setting[],
  edits: Edits,
  name: string,
  value: EditValue
): Edits {
  const original = settings.find((setting) => setting.name === name)
  // A new style of the glow would bring its own amount, if there was no edit that says 0.
  const isNeeded = name === GLOW.amount && GLOW.style in edits
  return original && !isNeeded && sameValue(original, value)
    ? resetEdit(edits, name)
    : { ...edits, [name]: value }
}

/** Goes back to the value in the file, or to "Not set" if the file does not have the setting. */
export function resetEdit(edits: Edits, name: string): Edits {
  return Object.fromEntries(Object.entries(edits).filter(([key]) => key !== name))
}

/** Adds the changes that follow from other ones, so that the settings fit together. */
export function completeEdits(
  settings: readonly Setting[],
  edits: Edits,
  /** The white balance of the camera, if it is known. */
  asShot: Edits = {}
): Edits {
  const complete: Record<string, EditValue> = { ...edits }
  // One without the other says nothing about the light. The picture uses the value of the camera
  // for the missing one, so the file has to say so too.
  if (Object.keys(asShot).some((name) => name in edits)) {
    for (const [name, value] of Object.entries(asShot)) {
      if (!(name in edits) && !settings.some((setting) => setting.name === name)) {
        complete[name] = value
      }
    }
  }
  // A glow needs both a style and an amount. Choosing a style should show something at once.
  if (Object.values(GLOW).some((name) => name in edits)) {
    const rawOf = (name: string) => settings.find((setting) => setting.name === name)?.raw
    if (!(GLOW.style in edits) && rawOf(GLOW.style) === undefined) complete[GLOW.style] = '0'
    // Camera Raw writes an amount of 0 for every photo without a glow.
    const isOff = Number(rawOf(GLOW.amount) ?? 0) === 0
    if (GLOW.style in edits && !(GLOW.amount in edits) && isOff) complete[GLOW.amount] = '50'
  }
  for (const preset of PRESET_NAMES) {
    const isCustom = settings.some(({ name, raw }) => name === preset.name && raw === 'Custom')
    if (!isCustom && preset.settings.some((name) => name in edits)) complete[preset.name] = 'Custom'
  }
  return complete
}

/** The settings as they are after the edits. */
export function applyEdits(settings: readonly Setting[], edits: Edits): Setting[] {
  const known = new Set(settings.map(({ name }) => name))
  const added = Object.keys(edits).filter((name) => !known.has(name))
  return [
    ...settings.map((setting) => {
      // Names come from the file, so one could be "constructor".
      const value = Object.hasOwn(edits, setting.name) ? edits[setting.name] : undefined
      return value === undefined ? setting : toSetting(setting.name, value)
    }),
    ...added.map((name) => toSetting(name, edits[name] ?? ''))
  ]
}

/**
 * What to write to a file that already has the edits `saved`, so that it has `current` instead.
 * An edit that was saved and then undone gets its old value back, or `null` if it had none.
 */
export function changesBetween(
  settings: readonly Setting[],
  saved: Edits,
  current: Edits
): Record<string, PropertyChange> {
  const changes: Record<string, PropertyChange> = {}
  for (const name of new Set([...Object.keys(saved), ...Object.keys(current)])) {
    const value = current[name] ?? originalValue(settings, name)
    const before = saved[name]
    if (before === undefined || value === null || toRaw(before) !== toRaw(value)) {
      changes[name] = value
    }
  }
  return changes
}

/** The value of a setting in the form of an edit, or `null` if there is none. */
export function originalValue(settings: readonly Setting[], name: string): EditValue | null {
  const setting = settings.find((candidate) => candidate.name === name)
  if (!setting) return null
  const isList = setting.value.kind === 'curve' || setting.value.kind === 'list'
  return isList ? setting.raw.split('; ') : setting.raw
}

export function sameEdits(a: Edits, b: Edits): boolean {
  const names = Object.keys(a)
  return (
    names.length === Object.keys(b).length &&
    names.every((name) => {
      const [first, second] = [a[name], b[name]]
      return first !== undefined && second !== undefined && toRaw(first) === toRaw(second)
    })
  )
}

function toSetting(name: string, value: EditValue): Setting {
  return {
    name,
    raw: toRaw(value),
    value: typeof value === 'string' ? convertText(value) : convertList([...value])
  }
}

const toRaw = (value: EditValue): string => (typeof value === 'string' ? value : value.join('; '))

/** `0.5` and `+0.50` are the same value. */
export function sameValue(setting: Setting, value: EditValue): boolean {
  const edited = toSetting(setting.name, value)
  if (setting.value.kind === 'number' && edited.value.kind === 'number') {
    return setting.value.number === edited.value.number
  }
  if (setting.value.kind === 'text') return setting.raw === edited.raw
  return JSON.stringify(setting.value) === JSON.stringify(edited.value)
}
