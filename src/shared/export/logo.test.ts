import { describe, expect, it } from 'vitest'
import { fakeJpeg } from '../../../tests/support/photo-files'
import { buildPng } from '../../../tests/support/pictures'
import { checkLogo, MAX_LOGO_BYTES, MAX_LOGO_SIDE } from './logo'

/** The first bytes of a file: text, and numbers at some places. */
function header(text: string, numbers: [at: number, size: 1 | 2 | 4, value: number][] = []) {
  const bytes = new Uint8Array(64)
  bytes.set([...text].map((letter) => letter.charCodeAt(0)))
  const view = new DataView(bytes.buffer)
  for (const [at, size, value] of numbers) {
    if (size === 1) view.setUint8(at, value)
    else if (size === 2) view.setUint16(at, value, true)
    else view.setInt32(at, value, true)
  }
  return bytes
}

const png = (width: number, height: number) => {
  const bytes = header('\x89PNG\r\n\x1a\n')
  new DataView(bytes.buffer).setUint32(16, width)
  new DataView(bytes.buffer).setUint32(20, height)
  return bytes
}
const webp = (kind: string) => `RIFF\0\0\0\0WEBP${kind}`

describe('checkLogo', () => {
  it('knows the formats by their content', async () => {
    const files = {
      png: [buildPng(3, 2, () => [1, 2, 3, 4]), png(MAX_LOGO_SIDE, 1)],
      jpg: [fakeJpeg()],
      gif: [header('GIF89a', [[6, 2, 30], [8, 2, 20]]), header('GIF87a', [[6, 2, 1], [8, 2, 1]])], // prettier-ignore
      bmp: [
        header('BM', [[14, 4, 40], [18, 4, 30], [22, 4, -20]]), // prettier-ignore
        header('BM', [[14, 4, 12], [18, 2, 30], [20, 2, 20]]) // prettier-ignore
      ],
      webp: [
        header(webp('VP8 '), [[26, 2, 30], [28, 2, 20]]), // prettier-ignore
        header(webp('VP8L'), [[20, 1, 0x2f], [21, 4, 29 | (19 << 14)]]), // prettier-ignore
        header(webp('VP8X'), [[24, 2, 29], [27, 2, 19]]) // prettier-ignore
      ]
    }
    for (const [format, list] of Object.entries(files)) {
      for (const file of list) expect(await checkLogo(file), format).toEqual({ format })
    }
  })

  it('rejects huge pictures, even in small files', async () => {
    const huge = MAX_LOGO_SIDE + 1
    const files = [
      png(huge, 1),
      png(1, huge),
      header('GIF89a', [[6, 2, huge], [8, 2, 20]]), // prettier-ignore
      header('BM', [[14, 4, 40], [18, 4, 30], [22, 4, -huge]]), // prettier-ignore
      header(webp('VP8 '), [[26, 2, huge], [28, 2, 20]]), // prettier-ignore
      header(webp('VP8L'), [[20, 1, 0x2f], [21, 4, 29 | ((huge - 1) << 14)]]), // prettier-ignore
      header(webp('VP8X'), [[24, 2, 0], [26, 1, 1], [27, 2, 19]]), // prettier-ignore
      new Uint8Array(MAX_LOGO_BYTES + 1)
    ]
    for (const file of files) expect(await checkLogo(file)).toEqual({ problem: 'too-large' })
  })

  it('rejects everything else', async () => {
    const files = [
      new Uint8Array(),
      new Uint8Array([0xff, 0xd8]),
      png(0, 5),
      png(9, 9).subarray(0, 20),
      fakeJpeg().subarray(0, 8),
      header(webp('WHAT')),
      header('GIF89a').subarray(0, 7),
      header('BM').subarray(0, 10),
      header('BM', [[14, 4, 40], [18, 4, -30], [22, 4, 20]]), // prettier-ignore
      header('<svg xmlns="http://www.w3.org/2000/svg">'),
      header('II*\0')
    ]
    for (const file of files) expect(await checkLogo(file)).toEqual({ problem: 'not-a-picture' })
  })
})
