/** What a pattern for file names can contain besides text. */
export const NAME_PARTS = ['{name}', '{n}', '{date}', '{time}', '{folder}'] as const

export const MAX_PATTERN_LENGTH = 200

/** The number that `{n}` starts at. */
export const FIRST_NUMBER = { min: 0, max: 99999 }

/** Leaves space for a number, the extension, and the name of the temporary file. */
const MAX_NAME_LENGTH = 200

const PART = /\{([^{}]*)\}/g

/** Windows does not allow these. `/` and `\` would also lead to another folder. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/g

/** Windows uses these names for devices, whatever comes after the first dot. */
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|(com|lpt)[0-9¹²³])\s*(\.|$)/i

/** What the name of an exported file is made from. */
export interface NameValues {
  /** The name of the photo, without its extension. */
  name: string
  /** The name of the folder that the photo is in. */
  folder: string
  /** The number of this photo, and of the last one. */
  number: number
  highest: number
  /** Local time: `2026-12-27 14:23:17`. */
  takenAt: string
}

/** Says why a pattern cannot be used, if it cannot. */
export function findPatternProblem(pattern: string): string | undefined {
  if (pattern.trim() === '') return 'Type a file name. {name} is the name of the photo.'
  if (pattern.length > MAX_PATTERN_LENGTH) return 'The file name is too long.'
  const parts = NAME_PARTS as readonly string[]
  const unknown = pattern.match(PART)?.find((part) => !parts.includes(part))
  return unknown && `The file name cannot have ${unknown}. Use ${NAME_PARTS.join(', ')}.`
}

/** Makes the name of an exported file, without its extension. The pattern must have no problem. */
export function makeName(pattern: string, values: NameValues): string {
  const { name, folder, number, highest, takenAt } = values
  // The file with this name exists, so there is nothing to correct.
  if (pattern === '{name}') return name
  const [date = '', time = ''] = takenAt.split(' ')
  const parts: Record<string, string> = {
    '{name}': name,
    '{n}': String(number).padStart(Math.max(3, String(highest).length), '0'),
    '{date}': date,
    '{time}': time.replaceAll(':', ''),
    '{folder}': folder
  }
  // All parts at once, because a photo can be named "{n}".
  const text = pattern.replace(PART, (part) => parts[part] ?? part).replace(FORBIDDEN, '_')
  const made = trim(shorten(trim(text)))
  if (made === '') return name
  return RESERVED.test(made) ? `_${made}` : made
}

/** Windows ignores dots and spaces at the end. At the start, a dot hides the file elsewhere. */
const trim = (text: string): string => text.replace(/^[\s.]+|[\s.]+$/g, '')

/** Does not cut a letter in half that takes two characters, such as an emoji. */
function shorten(text: string): string {
  const short = text.slice(0, MAX_NAME_LENGTH)
  return /[\uD800-\uDBFF]$/.test(short) ? short.slice(0, -1) : short
}
