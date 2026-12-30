import { describe, expect, it } from 'vitest'
import type { PhotoSummary } from '../api'
import { arrange, NO_FILTER, type Arrangement, type Filter } from './arrange'
import { DEFAULT_LABELS, findLabelProblem, isLabelList } from './labels'
import { isRatingChange } from './rating'

const PHOTOS = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, fileName: id }))
const SUMMARIES = new Map<string, PhotoSummary>(
  [
    { id: 'a', rating: 5, label: 'Red' },
    { id: 'b', rating: 3, capturedAt: '2026-01-01 00:00:00' },
    { id: 'c', rating: -1, label: 'Old name' },
    { id: 'd', rating: 0 },
    { id: 'e' }
  ].map((summary) => [summary.id, summary])
)

const shown = (filter: Partial<Filter>, more: Partial<Arrangement> = {}) =>
  arrange(PHOTOS, {
    sort: 'name',
    filter: { ...NO_FILTER, ...filter },
    hidden: new Set(),
    summaries: SUMMARIES,
    labelNames: DEFAULT_LABELS.map(({ name }) => name),
    ...more
  })
    .map(({ id }) => id)
    .join('')

describe('arrange', () => {
  it('filters by rating', () => {
    expect(shown({})).toBe('abcde')
    expect(shown({ rating: 1 })).toBe('ab')
    expect(shown({ rating: 4 })).toBe('a')
    // A rejected photo is rated.
    expect(shown({ rating: 'none' })).toBe('de')
  })

  it('filters by label', () => {
    expect(shown({ label: { kind: 'name', name: 'Red' } })).toBe('a')
    expect(shown({ label: { kind: 'none' } })).toBe('bde')
    expect(shown({ label: { kind: 'other' } })).toBe('c')
    expect(shown({ rating: 1, label: { kind: 'none' } })).toBe('b')
  })

  it('leaves out hidden photos, and unread ones while filtering', () => {
    expect(shown({}, { hidden: new Set(['b']) })).toBe('acde')
    const summaries = new Map([...SUMMARIES].slice(0, 1))
    expect(shown({}, { summaries })).toBe('abcde')
    expect(shown({ rating: 'none' }, { summaries })).toBe('')
  })

  it('sorts by time only when all photos were read', () => {
    expect(shown({}, { sort: 'time' })).toBe('bacde')
    const summaries = new Map([...SUMMARIES].slice(0, 2))
    expect(shown({}, { sort: 'time', summaries })).toBe('abcde')
  })
})

describe('labels', () => {
  const extra = (name: string, color = '#123456') => [...DEFAULT_LABELS, { name, color }]

  it('accepts renamed and added labels', () => {
    expect(isLabelList(DEFAULT_LABELS)).toBe(true)
    expect(isLabelList(extra('Chờ duyệt'))).toBe(true)
  })

  it.each([
    ['too few', DEFAULT_LABELS.slice(1)],
    [
      'too many',
      [...DEFAULT_LABELS, ...'abcdef'].map((l) =>
        typeof l === 'string' ? { name: l, color: '#000000' } : l
      )
    ],
    ['no name', extra(' ')],
    ['the same name', extra('red')],
    ['a long name', extra('x'.repeat(41))],
    ['a control character', extra('a\nb')],
    ['a color that is not one', extra('x', 'url(x)')],
    ['not a list', { name: 'Red' }],
    ['not labels', [1, 2, 3, 4, 5]]
  ])('refuses %s', (_case, data) => {
    expect(isLabelList(data)).toBe(false)
  })

  it('explains what is wrong', () => {
    expect(findLabelProblem(extra('red'))).toContain('same name')
    expect(findLabelProblem(DEFAULT_LABELS)).toBeUndefined()
  })
})

describe('isRatingChange', () => {
  it.each([[{ rating: 0 }], [{ rating: 5, label: 'Red' }], [{ label: null }], [{}]])(
    'accepts %j',
    (data) => expect(isRatingChange(data)).toBe(true)
  )

  it.each([[null], [5], [{ rating: 6 }], [{ rating: -1 }], [{ rating: 2.5 }], [{ label: '' }]])(
    'refuses %j',
    (data) => expect(isRatingChange(data)).toBe(false)
  )
})
