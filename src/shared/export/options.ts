import { FIRST_NUMBER, findPatternProblem } from './names'

/** What the user can choose when exporting. */
export interface ExportOptions {
  format: 'jpeg' | 'tiff'
  /** From 1 to 100. Only for JPEG. */
  quality: number
  /** The longer side in pixels. Missing for the full size. Photos are never enlarged. */
  longSide?: number
  colorSpace: ColorSpaceName
  metadata: 'all' | 'copyright' | 'none'
  /** Whether to include the place where the photo was taken. Only with all metadata. */
  includeLocation: boolean
  /** What to do if there already is a file with the name. */
  existing: 'number' | 'skip' | 'replace'
  /** The names of the files, without their extension. See `names.ts`. */
  namePattern: string
  /** The number of the first photo, for `{n}`. */
  firstNumber: number
}

export type ColorSpaceName = 'srgb' | 'display-p3'

export const DEFAULT_EXPORT: ExportOptions = {
  format: 'jpeg',
  quality: 90,
  colorSpace: 'srgb',
  metadata: 'all',
  includeLocation: false,
  existing: 'number',
  namePattern: '{name}',
  firstNumber: 1
}

export const LONG_SIDE = { min: 16, max: 30000 }

/** Checks options from the page, which could be anything. */
export function isExportOptions(value: unknown): value is ExportOptions {
  if (typeof value !== 'object' || value === null) return false
  const options = value as Partial<Record<keyof ExportOptions, unknown>>
  const { quality, longSide, namePattern, firstNumber } = options
  return (
    isOneOf(options.format, ['jpeg', 'tiff']) &&
    isWhole(quality, 1, 100) &&
    (longSide === undefined || isWhole(longSide, LONG_SIDE.min, LONG_SIDE.max)) &&
    isOneOf(options.colorSpace, ['srgb', 'display-p3']) &&
    isOneOf(options.metadata, ['all', 'copyright', 'none']) &&
    typeof options.includeLocation === 'boolean' &&
    isOneOf(options.existing, ['number', 'skip', 'replace']) &&
    typeof namePattern === 'string' &&
    findPatternProblem(namePattern) === undefined &&
    isWhole(firstNumber, FIRST_NUMBER.min, FIRST_NUMBER.max)
  )
}

const isOneOf = (value: unknown, allowed: readonly string[]): boolean =>
  typeof value === 'string' && allowed.includes(value)

const isWhole = (value: unknown, min: number, max: number): boolean =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max

/** The size of the exported picture. */
export function exportSize(
  { width, height }: { width: number; height: number },
  longSide: number | undefined
): { width: number; height: number } {
  const scale = longSide === undefined ? 1 : Math.min(1, longSide / Math.max(width, height))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  }
}
