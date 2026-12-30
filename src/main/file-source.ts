import { open } from 'node:fs/promises'
import { assertRange, type ByteSource } from '../shared/photo/source'

/** Photo tags and small images are usually near the start, so that part is read at once. */
const HEAD_BYTES = 256 * 1024

/** Opens a file for reading parts of it, and closes it when `use` is done. */
export async function withFileSource<T>(
  path: string,
  use: (source: ByteSource) => Promise<T>,
  /** Use 0 if it is known what to read. */
  headBytes = HEAD_BYTES
): Promise<T> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const readRange = async (offset: number, length: number): Promise<Uint8Array> => {
      const bytes = new Uint8Array(length)
      let done = 0
      while (done < length) {
        const { bytesRead } = await file.read(bytes, done, length - done, offset + done)
        if (bytesRead === 0) throw new Error('The file became shorter while it was read')
        done += bytesRead
      }
      return bytes
    }
    const head = await readRange(0, Math.min(size, headBytes))
    return await use({
      size,
      async read(offset, length) {
        assertRange(size, offset, length)
        return offset + length <= head.length
          ? head.slice(offset, offset + length)
          : readRange(offset, length)
      }
    })
  } finally {
    await file.close()
  }
}
