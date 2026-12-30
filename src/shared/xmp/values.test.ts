import { describe, expect, it } from 'vitest'
import { convertList, convertText } from './values'

describe('convertText', () => {
  it.each([
    ['+0.63', 0.63],
    ['-60', -60],
    ['0', 0],
    ['5900', 5900],
    ['.5', 0.5],
    [' +4 ', 4]
  ])('reads %j as a number', (raw, number) => {
    expect(convertText(raw)).toEqual({ kind: 'number', number })
  })

  it.each([
    ['True', true],
    ['False', false],
    ['true', true]
  ])('reads %j as a boolean', (raw, boolean) => {
    expect(convertText(raw)).toEqual({ kind: 'boolean', boolean })
  })

  it.each(['Adobe Standard', 'Linear', '', '+', '1.2.3', '12abc', '0x10', 'Infinity', '1e5'])(
    'keeps %j as text',
    (raw) => {
      expect(convertText(raw)).toEqual({ kind: 'text' })
    }
  )
})

describe('convertList', () => {
  it('reads coordinate pairs as a curve', () => {
    expect(convertList(['0, 0', '64,56', '255, 255'])).toEqual({
      kind: 'curve',
      points: [
        [0, 0],
        [64, 56],
        [255, 255]
      ]
    })
  })

  it('keeps anything else as a list', () => {
    expect(convertList(['0, 0', 'oops'])).toEqual({ kind: 'list', items: ['0, 0', 'oops'] })
    expect(convertList([])).toEqual({ kind: 'list', items: [] })
  })
})
