import { InvalidPhotoError } from '../photo/source'
import { join, writeDirectories, type Directories } from './directory'

const APP0 = 0xe0
const APP1 = 0xe1
const APP2 = 0xe2

/** Adds metadata and a color profile to a JPEG that the browser made. */
export function finishJpeg(
  jpeg: Uint8Array,
  { profile, metadata }: { profile: Uint8Array; metadata: Directories }
): Uint8Array {
  const { kept, rest } = splitSegments(jpeg)
  const isEmpty = [metadata.main, metadata.exif, metadata.gps].every((tags) => !tags?.size)
  return join([
    jpeg.subarray(0, 2),
    ...kept,
    ...(isEmpty ? [] : [segment(APP1, 'Exif\0\0', writeDirectories(metadata))]),
    segment(APP2, 'ICC_PROFILE\0\x01\x01', profile),
    rest
  ])
}

/** Leaves out metadata and a profile from the browser, because the new ones replace them. */
function splitSegments(jpeg: Uint8Array): { kept: Uint8Array[]; rest: Uint8Array } {
  const view = new DataView(jpeg.buffer, jpeg.byteOffset, jpeg.byteLength)
  if (jpeg.length < 4 || view.getUint16(0) !== 0xffd8) throw new InvalidPhotoError('Not a JPEG')
  const kept: Uint8Array[] = []
  let at = 2
  while (at + 4 <= jpeg.length) {
    const marker = view.getUint16(at) - 0xff00
    if (marker < APP0 || marker > 0xef) break
    const end = at + 2 + view.getUint16(at + 2)
    if (marker === APP0) kept.push(jpeg.subarray(at, end))
    at = end
  }
  return { kept, rest: jpeg.subarray(at) }
}

function segment(marker: number, name: string, data: Uint8Array): Uint8Array {
  const length = 2 + name.length + data.length
  if (length > 0xffff) throw new Error('Too much data for one part of a JPEG')
  const start = [0xff, marker, length >> 8, length & 0xff]
  return join([new Uint8Array([...start, ...[...name].map((c) => c.charCodeAt(0))]), data])
}
