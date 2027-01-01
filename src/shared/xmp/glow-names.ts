import { GLOW, GLOW_STYLE_NAMES } from './names'
import { convertText, type Setting } from './values'
import type { PropertyChange } from './write'

/*
 * Inside the app, every glow has the names in `GLOW`. In a file, a style that Camera Raw does not
 * know has names of our own instead, so that Camera Raw never finds a value that it did not make.
 * Versions of this app before Camera Raw's names were known used them for every style.
 */

/** The names of our own in a file, by the name inside the app. */
const OWN: Readonly<Record<string, string>> = {
  [GLOW.style]: 'mcr:GlowStyle',
  [GLOW.amount]: 'mcr:GlowAmount',
  [GLOW.range]: 'mcr:GlowRange',
  [GLOW.spread]: 'mcr:GlowSpread',
  [GLOW.warmth]: 'mcr:GlowWarmth'
}

type Changes = Readonly<Record<string, PropertyChange>>

/** Gives the glow of a file the names that it has inside the app. */
export function readGlow(settings: readonly Setting[]): Setting[] {
  if (!usesOwnNames(settings)) return [...settings]
  const inside = new Map(Object.entries(OWN).map(([name, own]) => [own, name]))
  return settings
    .filter(({ name }) => !Object.hasOwn(OWN, name))
    .map((setting) => {
      const name = inside.get(setting.name)
      if (name === undefined) return setting
      const number = Object.entries(GLOW_STYLE_NAMES).find(([, style]) => style === setting.raw)
      if (name !== GLOW.style || !number) return { ...setting, name }
      return { name, raw: number[0], value: convertText(number[0]) }
    })
}

/** The opposite of `readGlow`, for changes to a file that has these settings. */
export function writeGlow(settings: readonly Setting[], changes: Changes): Changes {
  if (!Object.keys(OWN).some((name) => Object.hasOwn(changes, name))) return changes
  const before = new Map(readGlow(settings).map(({ name, raw }) => [name, raw]))
  const after = (name: string) =>
    Object.hasOwn(changes, name) ? (changes[name] ?? null) : (before.get(name) ?? null)

  const stored = new Map(settings.map(({ name, raw }) => [name, raw]))
  const isOwn = !isStyleOfAdobe(after(GLOW.style))
  const others = Object.entries(changes).filter(([name]) => !Object.hasOwn(OWN, name))
  const glow = Object.entries(OWN).flatMap(([name, own]): [string, PropertyChange][] => {
    const [used, unused] = isOwn ? [own, name] : [name, own]
    const isSame = after(name) === (stored.get(used) ?? null)
    return isSame ? [[unused, null]] : [[used, after(name)], [unused, null]] // prettier-ignore
  })
  return Object.fromEntries([...others, ...glow])
}

/** Camera Raw does not know our names. So if it has a glow too, that one was made later. */
function usesOwnNames(settings: readonly Setting[]): boolean {
  const isOn = settings.some(({ name, value }) => {
    return name === GLOW.amount && value.kind === 'number' && value.number > 0
  })
  return !isOn && settings.some(({ name }) => name === OWN[GLOW.style] || name === OWN[GLOW.amount])
}

/** Camera Raw stores styles as numbers. Without one, it uses the first. */
const isStyleOfAdobe = (style: PropertyChange): boolean =>
  style === null || (typeof style === 'string' && /^\d+$/.test(style))
