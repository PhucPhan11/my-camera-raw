import type { Range } from '../xmp/panels'

/** Writes a number the way Camera Raw does: `+0.63`, `-60` or `0`. */
export function formatNumber(value: number, { min, max, decimals = 0, signed }: Range): string {
  const text = Math.min(max, Math.max(min, value)).toFixed(decimals)
  if (Number(text) === 0) return (0).toFixed(decimals)
  return Number(text) > 0 && (signed ?? min < 0) ? `+${text}` : text
}

/** Reads a number that a person typed. Accepts a comma as the decimal separator. */
export function parseNumber(text: string): number | undefined {
  const normal = text.trim().replace(',', '.').replace('\u2212', '-')
  return /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normal) ? Number(normal) : undefined
}

/** Position of a value within its range, from 0 to 1. */
export function toPosition(value: number, { min, max, log }: Range): number {
  const scale = log ? Math.log : (n: number) => n
  const clamped = Math.min(max, Math.max(min, value))
  return (scale(clamped) - scale(min)) / (scale(max) - scale(min))
}

/** The opposite of `toPosition`, rounded to a value that makes sense for the range. */
export function fromPosition(
  position: number,
  { min, max, log, decimals = 0, step }: Range
): number {
  const unit = log ? (step ?? 1) : 10 ** -decimals
  const value = log ? min * (max / min) ** position : min + (max - min) * position
  return Number((Math.round(value / unit) * unit).toFixed(decimals))
}

/** Where the slider of a setting without a value starts. */
export function startOf({ min, start }: Range): number {
  return start ?? Math.max(0, min)
}

/** One step with the arrow keys, or ten with Shift. */
export function stepOf({ step, decimals = 0 }: Range, isLarge: boolean): number {
  return (step ?? 10 ** -decimals) * (isLarge ? 10 : 1)
}
