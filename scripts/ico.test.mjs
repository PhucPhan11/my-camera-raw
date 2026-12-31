import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { packIco } from './ico.mjs'

/** Reads the list of pictures at the start of an `.ico` file. */
function entriesOf(ico) {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, index) => {
    const entry = 6 + 16 * index
    const offset = ico.readUInt32LE(entry + 12)
    return {
      size: ico.readUInt8(entry) || 256,
      data: ico.subarray(offset, offset + ico.readUInt32LE(entry + 8))
    }
  })
}

describe('packIco', () => {
  it('lists every picture with its size and place', () => {
    const ico = packIco([
      { size: 16, png: Buffer.from('small') },
      { size: 256, png: Buffer.from('large picture') }
    ])
    expect([...ico.subarray(0, 4)]).toEqual([0, 0, 1, 0])
    expect(entriesOf(ico).map(({ size, data }) => [size, data.toString()])).toEqual([
      [16, 'small'],
      [256, 'large picture']
    ])
  })

  it('refuses sizes that the format cannot store', () => {
    expect(() => packIco([{ size: 512, png: Buffer.from('') }])).toThrow('512')
  })
})

describe('resources/icon.ico', () => {
  it('holds PNG pictures that are as wide as the list says', () => {
    const entries = entriesOf(readFileSync('resources/icon.ico'))
    expect(entries.map(({ size }) => size)).toEqual([16, 20, 24, 32, 40, 48, 64, 256])
    for (const { size, data } of entries) {
      expect(data.toString('latin1', 1, 4)).toBe('PNG')
      expect(data.readUInt32BE(16)).toBe(size)
    }
  })
})
