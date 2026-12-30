import { describe, expect, it } from 'vitest'
import { PANELS } from '../xmp/panels'
import { convertList, convertText, type Setting } from '../xmp/values'
import { applyEdits, changesBetween, completeEdits, resetEdit, setEdit, type Edits } from './edits'
import { change, EMPTY_HISTORY, redo, undo, type History } from './history'

const text = (name: string, raw: string): Setting => ({ name, raw, value: convertText(raw) })
const CURVE: Setting = {
  name: 'ToneCurvePV2012',
  raw: '0, 0; 255, 255',
  value: convertList(['0, 0', '255, 255'])
}
const SETTINGS = [text('Tint', '+40'), text('Exposure2012', '0.5'), CURVE]

describe('edits', () => {
  it('changes a setting in place and adds missing ones at the end', () => {
    const edits = setEdit(SETTINGS, setEdit(SETTINGS, {}, 'Dehaze', '+5'), 'Tint', '-3')
    expect(applyEdits(SETTINGS, edits)).toEqual([
      text('Tint', '-3'),
      SETTINGS[1],
      CURVE,
      text('Dehaze', '+5')
    ])
  })

  it('forgets an edit that goes back to the value in the file', () => {
    const edits = setEdit(SETTINGS, {}, 'Exposure2012', '+0.60')
    expect(setEdit(SETTINGS, edits, 'Exposure2012', '+0.50')).toEqual({})
    const curve = setEdit(SETTINGS, {}, CURVE.name, ['0, 10', '255, 255'])
    expect(setEdit(SETTINGS, curve, CURVE.name, ['0, 0', '255, 255'])).toEqual({})
  })

  it('resets an added setting to "not set"', () => {
    const edits = resetEdit(setEdit(SETTINGS, {}, 'Dehaze', '+5'), 'Dehaze')
    expect(applyEdits(SETTINGS, edits)).toEqual(SETTINGS)
  })

  it('names the white balance and the curve "Custom" when they change', () => {
    expect(completeEdits(SETTINGS, { Tint: '0' })).toEqual({ Tint: '0', WhiteBalance: 'Custom' })
    expect(completeEdits(SETTINGS, { ToneCurvePV2012: [] })).toHaveProperty(
      'ToneCurveName2012',
      'Custom'
    )
    expect(completeEdits([text('WhiteBalance', 'Custom')], { Tint: '0' })).toEqual({ Tint: '0' })
    expect(completeEdits(SETTINGS, { Dehaze: '0' })).toEqual({ Dehaze: '0' })
  })

  it('adds the other half of the white balance from the camera', () => {
    const asShot = { Temperature: '5300', Tint: '+42' }
    const both = { Temperature: '6000', Tint: '+42', WhiteBalance: 'Custom' }
    expect(completeEdits([], { Temperature: '6000' }, asShot)).toEqual(both)
    // The file has a tint already, so it stays.
    expect(completeEdits(SETTINGS, { Temperature: '6000' }, asShot)).not.toHaveProperty('Tint')
    expect(completeEdits([], { Dehaze: '0' }, asShot)).toEqual({ Dehaze: '0' })
    // Undoing after saving removes what was added.
    expect(changesBetween([], both, {})).toEqual({
      Temperature: null,
      Tint: null,
      WhiteBalance: null
    })
  })

  it('only ever names settings that exist in PANELS', () => {
    const names = PANELS.flatMap((p) => p.groups.flatMap((g) => g.settings.map((s) => s.name)))
    expect(names).toEqual(expect.arrayContaining(['WhiteBalance', 'ToneCurveName2012']))
  })

  it('is not confused by names that every object has', () => {
    const settings = [text('constructor', '1'), text('toString', 'x')]
    expect(applyEdits(settings, { Tint: '0' })).toEqual([...settings, text('Tint', '0')])
  })
})

describe('changesBetween', () => {
  it('lists only what is not saved yet', () => {
    expect(changesBetween(SETTINGS, {}, { Tint: '0' })).toEqual({ Tint: '0' })
    expect(changesBetween(SETTINGS, { Tint: '0' }, { Tint: '0', Dehaze: '+1' })).toEqual({
      Dehaze: '+1'
    })
  })

  it('restores what was saved and then undone, exactly as it was', () => {
    const saved = { Exposure2012: '+2.00', Dehaze: '+1', ToneCurvePV2012: ['0, 9', '255, 255'] }
    expect(changesBetween(SETTINGS, saved, {})).toEqual({
      Exposure2012: '0.5',
      Dehaze: null,
      ToneCurvePV2012: ['0, 0', '255, 255']
    })
  })
})

describe('history', () => {
  const record = (...steps: [Edits, string][]): History =>
    steps.reduce((history, [next, step]) => change(history, next, step), EMPTY_HISTORY)

  it('undoes one drag at once, and redoes it', () => {
    const history = record([{ a: '1' }, 'drag 1'], [{ a: '2' }, 'drag 1'], [{ a: '9' }, 'drag 2'])
    expect(history.past).toHaveLength(2)
    expect(undo(history).present).toEqual({ a: '2' })
    expect(undo(undo(history)).present).toEqual({})
    expect(redo(undo(history)).present).toEqual({ a: '9' })
  })

  it('leaves no step when an action ends where it began', () => {
    const history = record([{ a: '1' }, 'drag'], [{}, 'drag'])
    expect(history).toEqual(EMPTY_HISTORY)
    // The same drag can still go on afterwards.
    expect(undo(change(history, { a: '2' }, 'drag')).present).toEqual({})
  })

  it('forgets undone steps after a new change', () => {
    const history = change(undo(record([{ a: '1' }, 'x'])), { b: '1' }, 'y')
    expect(redo(history).present).toEqual({ b: '1' })
  })

  it('does not join changes made after an undo', () => {
    const history = undo(record([{ a: '1' }, 'x'], [{ a: '2' }, 'y']))
    expect(undo(change(history, { a: '3' }, 'x')).present).toEqual({ a: '1' })
  })

  it('does nothing at both ends', () => {
    expect(undo(EMPTY_HISTORY)).toEqual(EMPTY_HISTORY)
    expect(redo(EMPTY_HISTORY)).toEqual(EMPTY_HISTORY)
  })
})
