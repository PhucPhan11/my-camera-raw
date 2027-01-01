import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { describeStructures } from './describe'
import { parseXmp } from './parse'

const read = (name: string) => parseXmp(readFileSync(`tests/fixtures/${name}.xmp`, 'utf8'))
const NEWER = read('newer-settings')

function entriesOf(name: string, label: string, result = NEWER) {
  const setting = result.ok ? result.settings.find((candidate) => candidate.name === name) : null
  if (setting?.value.kind !== 'structure') throw new Error(`${name} is not nested`)
  return describeStructures(setting.value.entries, label)
}

describe('describeStructures', () => {
  it('describes masks, with their name, type, state and amount', () => {
    expect(entriesOf('MaskGroupBasedCorrections', 'Mask')).toMatchObject([
      {
        title: 'Sky',
        type: undefined,
        isOn: true,
        amount: '1',
        // The unused tint and the identifier are left out.
        details: [
          { label: 'Dehaze', value: '0.2' },
          { label: 'Exposure', value: '-0.125' }
        ],
        groups: [
          {
            label: 'Masks',
            entries: [
              { title: 'Linear Gradient 1', type: 'Gradient', isOn: true, amount: '1' },
              { title: 'Brush 1', type: 'Paint', isOn: false, amount: '0.5' }
            ]
          }
        ]
      },
      {
        title: 'Mask 2',
        isOn: false,
        amount: '0.4',
        details: [{ label: 'Shadows', value: '0.3' }],
        groups: [{ entries: [{ title: 'Mask', type: 'Circular Gradient' }] }]
      }
    ])
  })

  it('describes the masks of Camera Raw 18.6, without what they do not change', () => {
    const entries = entriesOf('MaskGroupBasedCorrections', 'Mask', read('camera-raw-18.6'))
    expect(entries).toMatchObject([
      {
        title: 'Mask 1',
        details: [{ label: 'Exposure', value: '-0.125' }],
        groups: [{ entries: [{ title: 'Linear Gradient 1', type: 'Gradient', isOn: true }] }]
      },
      {
        title: 'Mask 2',
        details: [{ label: 'Shadows', value: '0.3' }],
        groups: [{ entries: [{ title: 'Radial Gradient 1', type: 'Circular Gradient' }] }]
      }
    ])
    // `toMatchObject` checks that lists have the same length, but it is easy to overlook.
    expect(entries.map(({ details }) => details.length)).toEqual([1, 1])
  })

  it('describes a look and a lens blur', () => {
    expect(entriesOf('Look', 'Look')).toMatchObject([
      { title: 'Adobe Color', amount: '1', groups: [{ label: 'Parameters' }] }
    ])
    expect(entriesOf('LensBlur', 'Lens Blur')).toMatchObject([
      { title: 'Lens Blur', isOn: true, amount: '50' }
    ])
  })

  it('keeps unknown fields, and shortens long ones', () => {
    const [entry] = describeStructures(
      [
        [
          { name: 'BrandNew', value: '1200' },
          { name: 'Dabs', value: 'd 0.1; '.repeat(1000) }
        ]
      ],
      'Thing'
    )
    expect(entry?.details[0]).toEqual({ label: 'Brand New', value: '1200' })
    expect(entry?.details[1]?.value).toHaveLength(81)
  })
})
