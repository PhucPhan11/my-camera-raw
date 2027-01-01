import { PANELS } from '../xmp/panels'
import type { PropertyChange } from '../xmp/write'
import { PRESET_NAMES } from './edits'

export type SettingChanges = Readonly<Record<string, PropertyChange>>

/** The settings that this app can change. */
export const EDITABLE: ReadonlySet<string> = new Set([
  ...PANELS.flatMap((panel) =>
    panel.groups.flatMap((group) =>
      group.settings.flatMap(({ name, range, names, readOnly }) =>
        (range || names) && !readOnly ? [name] : []
      )
    )
  ),
  ...PRESET_NAMES.flatMap(({ name, settings }) => [name, ...settings])
])

const MAX_ITEMS = 256

/** Whether data from the page is a set of changes that the app itself could have made. */
export function isSettingChanges(data: unknown): data is SettingChanges {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false
  return Object.entries(data).every(
    ([name, value]: [string, unknown]) =>
      EDITABLE.has(name) &&
      (value === null ||
        isShortText(value) ||
        (Array.isArray(value) && value.length <= MAX_ITEMS && value.every(isShortText)))
  )
}

/** Control characters have no place in a setting, and some of them are not allowed in XML. */
const isShortText = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 200 && !/\p{Cc}/u.test(value)
