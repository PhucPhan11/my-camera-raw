import { describe, expect, it } from 'vitest'
import { buildRaw, buildTiff, fakeJpeg, long, short } from '../../../tests/support/photo-files'
import { readSensorCrop } from './sensor'
import { InvalidPhotoError, sourceFromBytes } from './source'

const read = (bytes: Uint8Array) => readSensorCrop(sourceFromBytes(bytes))

const raw = (sensorTags = {}) =>
  buildRaw({ width: 60, height: 40, light: () => [0.5, 0.5, 0.5], sensorTags })

describe('readSensorCrop', () => {
  it('finds the part of the sensor data that belongs to the photo', async () => {
    const tags = { 0xc61f: long(6, 4), 0xc620: long(48, 32) }
    expect(await read(raw(tags))).toEqual({ x: 6, y: 4, width: 48, height: 32 })
  })

  it('has no crop if the file has none, or one outside the sensor data', async () => {
    expect(await read(raw())).toBeUndefined()
    const outside = { 0xc61f: long(20, 4), 0xc620: long(48, 32) }
    expect(await read(raw(outside))).toBeUndefined()
    const empty = { 0xc61f: long(0, 0), 0xc620: long(0, 32) }
    expect(await read(raw(empty))).toBeUndefined()
  })

  it('rejects a file that is cut off, which LibRaw would decode', async () => {
    // The last bytes are the main directory, so the sensor data is moved outside instead.
    const bytes = raw({ 0x111: long(100), 0x117: long(1_000_000) })
    await expect(read(bytes)).rejects.toThrow(InvalidPhotoError)
  })

  it('checks tiles too', async () => {
    const none = { 0x111: short(), 0x117: short() }
    const tiles = (length: number) => ({ ...none, 0x144: long(8, 16), 0x145: long(8, length) })
    expect(await read(raw(tiles(8)))).toBeUndefined()
    await expect(read(raw(tiles(1_000_000)))).rejects.toThrow(InvalidPhotoError)
    await expect(read(raw(none))).rejects.toThrow('No sensor data')
  })

  it('rejects a file without sensor data', async () => {
    await expect(read(buildTiff({ preview: fakeJpeg() }))).rejects.toThrow('No sensor data')
  })
})
