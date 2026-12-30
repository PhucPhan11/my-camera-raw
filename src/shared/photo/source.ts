/** Random access to the bytes of a file, so that large photos are not read as a whole. */
export interface ByteSource {
  readonly size: number
  /** Reads exactly `length` bytes. Rejects if the range is outside the file. */
  read(offset: number, length: number): Promise<Uint8Array>
}

/** The file is not a photo this app can read, or it is damaged. */
export class InvalidPhotoError extends Error {}

export function assertRange(size: number, offset: number, length: number): void {
  if (offset < 0 || length < 0 || offset + length > size) {
    throw new InvalidPhotoError(`Bytes ${offset} to ${offset + length} are outside the file`)
  }
}

export function sourceFromBytes(bytes: Uint8Array): ByteSource {
  return {
    size: bytes.length,
    read(offset, length) {
      try {
        assertRange(bytes.length, offset, length)
      } catch (error) {
        return Promise.reject(error)
      }
      return Promise.resolve(bytes.subarray(offset, offset + length))
    }
  }
}

/** A part of another source, for data that is embedded in a file and has its own offsets. */
export function sourceSlice(source: ByteSource, start: number, size: number): ByteSource {
  assertRange(source.size, start, size)
  return {
    size,
    async read(offset, length) {
      assertRange(size, offset, length)
      return source.read(start + offset, length)
    }
  }
}
