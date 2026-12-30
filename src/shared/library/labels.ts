/** A color label. Files store only its name, so the color is a setting of this app. */
export interface Label {
  name: string
  /** For example `#d9534f`. */
  color: string
}

/** The names that Lightroom uses in English. These can be renamed, but not removed. */
export const DEFAULT_LABELS: readonly Label[] = [
  { name: 'Red', color: '#e0524d' },
  { name: 'Yellow', color: '#e3b341' },
  { name: 'Green', color: '#57ab5a' },
  { name: 'Blue', color: '#539bf5' },
  { name: 'Purple', color: '#a371f7' }
]

export const MAX_LABELS = 10
export const MAX_LABEL_LENGTH = 40

/** What is wrong with a list of labels, or `undefined` if it can be used. */
export function findLabelProblem(labels: readonly Label[]): string | undefined {
  if (labels.length < DEFAULT_LABELS.length || labels.length > MAX_LABELS) {
    return `There must be ${DEFAULT_LABELS.length} to ${MAX_LABELS} labels.`
  }
  const names = labels.map(({ name }) => name.trim().toLowerCase())
  if (names.includes('')) return 'Every label needs a name.'
  if (new Set(names).size < names.length) return 'Two labels have the same name.'
  if (labels.some(({ name }) => !isLabelName(name)))
    return 'A name is too long or has odd characters.'
  return undefined
}

export const isLabelName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name.trim() !== '' &&
  name.length <= MAX_LABEL_LENGTH &&
  !/\p{Cc}/u.test(name)

/** Checks data from a file or from the page. */
export function isLabelList(data: unknown): data is Label[] {
  return (
    Array.isArray(data) &&
    data.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        'name' in item &&
        isLabelName(item.name) &&
        'color' in item &&
        typeof item.color === 'string' &&
        /^#[0-9a-f]{6}$/i.test(item.color)
    ) &&
    findLabelProblem(data as Label[]) === undefined
  )
}
