import { readJpegSize, type PixelSize } from '../photo/read'
import { InvalidPhotoError, sourceFromBytes } from '../photo/source'

/** A logo that can be chosen. The page never sees where its file is. */
export interface Logo {
  id: string
  name: string
  /** Comes with the app, and cannot be removed. */
  isBuiltIn: boolean
}

/** The formats that the browser can show, with the extension for new files. */
export const LOGO_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg', 'bmp', 'gif']

export type LogoFormat = 'png' | 'webp' | 'jpg' | 'bmp' | 'gif'

/** Logos are chosen by the user, but can come from anywhere. Larger ones are not logos. */
export const MAX_LOGO_BYTES = 20 * 1024 * 1024
/** A small file can hold a huge picture, which would use up the memory. */
export const MAX_LOGO_SIDE = 8192

export type LogoProblem = 'not-a-picture' | 'too-large'

/** Checks a file by its content, because its extension can be wrong. */
export async function checkLogo(
  bytes: Uint8Array
): Promise<{ format: LogoFormat } | { problem: LogoProblem }> {
  if (bytes.length > MAX_LOGO_BYTES) return { problem: 'too-large' }
  const logo = await readHeader(bytes)
  if (!logo || logo.width <= 0 || logo.height <= 0) return { problem: 'not-a-picture' }
  if (Math.max(logo.width, logo.height) > MAX_LOGO_SIDE) return { problem: 'too-large' }
  return { format: logo.format }
}

async function readHeader(
  bytes: Uint8Array
): Promise<(PixelSize & { format: LogoFormat }) | undefined> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const text = (start: number, length: number) =>
    String.fromCharCode(...bytes.subarray(start, start + length))
  try {
    if (text(0, 8) === '\x89PNG\r\n\x1a\n') {
      return { format: 'png', width: view.getUint32(16), height: view.getUint32(20) }
    }
    if (/^GIF8[79]a$/.test(text(0, 6))) {
      return { format: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) }
    }
    if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
      return { format: 'webp', ...readWebpSize(view, text(12, 4)) }
    }
    if (text(0, 2) === 'BM') return { format: 'bmp', ...readBmpSize(view) }
    if (text(0, 3) === '\xff\xd8\xff') {
      return { format: 'jpg', ...(await readJpegSize(sourceFromBytes(bytes))) }
    }
  } catch (error) {
    // The file ends too early.
    if (!(error instanceof RangeError || error instanceof InvalidPhotoError)) throw error
  }
  return undefined
}

/** There are three kinds of WebP: with loss, without loss, and with more parts such as alpha. */
function readWebpSize(view: DataView, kind: string): PixelSize {
  if (kind === 'VP8 ') {
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff }
  }
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true)
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 }
  }
  if (kind === 'VP8X') {
    const side = (at: number) => view.getUint16(at, true) + view.getUint8(at + 2) * 0x10000 + 1
    return { width: side(24), height: side(27) }
  }
  return { width: 0, height: 0 }
}

function readBmpSize(view: DataView): PixelSize {
  const isOld = view.getUint32(14, true) === 12
  if (isOld) return { width: view.getUint16(18, true), height: view.getUint16(20, true) }
  // The height is negative if the rows start at the top.
  return { width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) }
}
