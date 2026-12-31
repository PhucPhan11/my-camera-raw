import { PANELS } from '../xmp/panels'
import type { Setting } from '../xmp/values'
import { originalValue, sameValue, type EditValue } from './edits'
import { EDITABLE, type SettingChanges } from './validate'

/** Settings that are copied together. */
export interface CopyGroup {
  title: string
  names: readonly string[]
}

/** The groups of these panels have little to do with each other, so each one can be chosen. */
const SEPARATE: ReadonlySet<string> = new Set([
  'Basic',
  'Detail',
  'Effects',
  'Profile and Calibration'
])

/** Everything that this app can change. Crop, masks and profiles are not a part of it. */
export const COPY_GROUPS: readonly CopyGroup[] = PANELS.flatMap(({ title, groups }) =>
  SEPARATE.has(title)
    ? groups.map((group) => ({ title: group.title ?? title, settings: group.settings }))
    : [{ title, settings: groups.flatMap(({ settings }) => settings) }]
).flatMap(({ title, settings }) => {
  const names = settings.map(({ name }) => name).filter((name) => EDITABLE.has(name))
  return names.length > 0 ? [{ title, names }] : []
})

const WHITE_BALANCE = ['WhiteBalance', 'Temperature', 'Tint']

/**
 * What to change in a photo so that it has the same settings as another one. A setting that the
 * other photo does not have is removed. `titles` are those of the groups to copy.
 */
export function copyChanges(
  source: readonly Setting[],
  target: readonly Setting[],
  titles: ReadonlySet<string>
): SettingChanges {
  const wanted = new Map<string, EditValue | null>()
  for (const { title, names } of COPY_GROUPS) {
    if (!titles.has(title)) continue
    for (const name of names) {
      // The app cannot write nested data, so it could not bring it back either.
      if ([source, target].some((all) => find(all, name)?.value.kind === 'structure')) continue
      wanted.set(name, originalValue(source, name))
    }
  }
  if (wanted.has('WhiteBalance')) copyWhiteBalance(wanted, target)
  return Object.fromEntries([...wanted].filter(([name, value]) => !hasValue(target, name, value)))
}

/** The numbers beside "As Shot" and "Auto" belong to the photo that they were made for. */
function copyWhiteBalance(wanted: Map<string, EditValue | null>, target: readonly Setting[]): void {
  const name = wanted.get('WhiteBalance')
  if (name === 'As Shot') {
    if (find(target, 'WhiteBalance')?.raw === name)
      for (const part of WHITE_BALANCE) wanted.delete(part) // prettier-ignore
    else for (const part of ['Temperature', 'Tint']) wanted.set(part, null)
  } else if (name === 'Auto' || (name === null && wanted.get('Temperature') !== null)) {
    // Other programs would calculate "Auto" again, and get another light.
    wanted.set('WhiteBalance', 'Custom')
  }
}

/** What brings back the values from before some changes. */
export function changesBack(before: readonly Setting[], changes: SettingChanges): SettingChanges {
  return Object.fromEntries(
    Object.keys(changes).map((name) => [name, originalValue(before, name)] as const)
  )
}

/** Whether nobody changed the settings again since the changes were saved. */
export function stillHas(settings: readonly Setting[], changes: SettingChanges): boolean {
  return Object.entries(changes).every(([name, value]) => hasValue(settings, name, value))
}

function hasValue(
  settings: readonly Setting[],
  name: string,
  value: string | readonly string[] | null
): boolean {
  const setting = find(settings, name)
  return setting && value !== null ? sameValue(setting, value) : !setting && value === null
}

const find = (settings: readonly Setting[], name: string): Setting | undefined =>
  settings.find((setting) => setting.name === name)
