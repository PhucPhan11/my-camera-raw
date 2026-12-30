/** Writes an exposure time as photographers do: `1/160 s`, `0.5 s` or `30 s`. */
export function formatExposureTime(seconds: number): string {
  return seconds < 0.3 ? `1/${Math.round(1 / seconds)} s` : `${round(seconds)} s`
}

export const formatAperture = (aperture: number): string => `f/${round(aperture)}`

export const formatFocalLength = (millimeters: number): string => `${round(millimeters)} mm`

export function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`
  return bytes < 1e6 ? `${Math.round(bytes / 1000)} KB` : `${(bytes / 1e6).toFixed(1)} MB`
}

const round = (value: number): number => Math.round(value * 10) / 10
