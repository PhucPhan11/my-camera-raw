import { describe, expect, it } from 'vitest'
import { findPatternProblem, makeName, MAX_PATTERN_LENGTH, type NameValues } from './names'

const values: NameValues = {
  name: 'PP_06598',
  folder: 'Giáng sinh',
  number: 7,
  highest: 12,
  takenAt: '2026-12-27 14:23:17'
}
const make = (pattern: string, other: Partial<NameValues> = {}) =>
  makeName(pattern, { ...values, ...other })

describe('findPatternProblem', () => {
  it('accepts text and known parts', () => {
    for (const pattern of [
      '{name}',
      'Wedding',
      '{folder}_{date}_{time}_{n}',
      'a{b',
      '../x',
      'CON'
    ]) {
      expect(findPatternProblem(pattern), pattern).toBeUndefined()
    }
  })

  it('explains what is wrong', () => {
    expect(findPatternProblem('')).toContain('Type a file name')
    expect(findPatternProblem('  ')).toContain('Type a file name')
    expect(findPatternProblem('{name}_{place}')).toContain('cannot have {place}. Use {name}, {n}')
    expect(findPatternProblem('{N}')).toContain('{N}')
    expect(findPatternProblem('{}')).toContain('{}')
    expect(findPatternProblem('x'.repeat(MAX_PATTERN_LENGTH))).toBeUndefined()
    expect(findPatternProblem('x'.repeat(MAX_PATTERN_LENGTH + 1))).toContain('too long')
  })
})

describe('makeName', () => {
  it('fills in every part', () => {
    expect(make('{folder}-{name}_{date}_{time}_{n}')).toBe(
      'Giáng sinh-PP_06598_2026-12-27_142317_007'
    )
    expect(make('{n}{n}')).toBe('007007')
  })

  it('leaves the name of the photo alone if there is nothing else', () => {
    for (const name of ['.hidden', 'a.b', 'x'.repeat(240), ' space ']) {
      expect(make('{name}', { name })).toBe(name)
    }
  })

  it('gives all numbers the same length, but at least three digits', () => {
    expect(make('{n}', { number: 1, highest: 1 })).toBe('001')
    expect(make('{n}', { number: 1, highest: 999 })).toBe('001')
    expect(make('{n}', { number: 1, highest: 1500 })).toBe('0001')
    expect(make('{n}', { number: 1500, highest: 1500 })).toBe('1500')
    expect(make('{n}', { number: 0, highest: 0 })).toBe('000')
  })

  it('does not fill in parts that are in the name of a photo or folder', () => {
    expect(make('{name}_{n}', { name: '{n}' })).toBe('{n}_007')
    expect(make('x{name}', { name: '$&' })).toBe('x$&')
  })

  it('never leads to another folder', () => {
    expect(make('../../{name}')).toBe('_.._PP_06598')
    expect(make('..\\{name}')).toBe('_PP_06598')
    expect(make('C:\\x')).toBe('C__x')
    expect(make('/etc/x')).toBe('_etc_x')
    // The folder of a photo directly on a drive has no name.
    expect(make('{folder}{name}', { folder: '' })).toBe('PP_06598')
  })

  it('replaces characters that Windows forbids', () => {
    expect(make('a<b>c:d"e/f\\g|h?i*j\nk\0l')).toBe('a_b_c_d_e_f_g_h_i_j_k_l')
    expect(make(' .a. ')).toBe('a')
    expect(make('© Đoàn {n}')).toBe('© Đoàn 007')
  })

  it('uses the name of the photo if nothing is left', () => {
    for (const pattern of ['..', '. .', '{folder}']) {
      expect(make(pattern, { folder: '' })).toBe('PP_06598')
    }
  })

  it('avoids the names of devices', () => {
    for (const name of ['CON', 'nul', 'Com1', 'LPT9', 'com¹', 'aux.old', 'CONIN$', 'prn .x']) {
      expect(make(name)).toBe(`_${name}`)
    }
    for (const name of ['CONCERT', 'com', 'com10', 'nullo', 'my con']) expect(make(name)).toBe(name)
    expect(make('C{name}', { name: 'ON' })).toBe('_CON')
  })

  it('limits the length without cutting a letter in half', () => {
    const name = 'x'.repeat(180)
    expect(make('{name}{name}', { name })).toBe('x'.repeat(200))
    expect(make('{name}.  .{name}', { name: 'x'.repeat(199) })).toBe('x'.repeat(199))
    expect(make('{name}🎄🎄', { name: 'x'.repeat(199) })).toBe('x'.repeat(199))
    expect(make('{name}🎄🎄', { name: 'x'.repeat(198) })).toBe(`${'x'.repeat(198)}🎄`)
  })
})
