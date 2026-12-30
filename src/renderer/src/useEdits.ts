import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  applyEdits,
  changesBetween,
  completeEdits,
  resetEdit,
  sameEdits,
  setEdit,
  type Edits,
  type EditValue
} from '../../shared/edit/edits'
import { change, EMPTY_HISTORY, redo, undo } from '../../shared/edit/history'
import type { Setting } from '../../shared/xmp/values'

const NOTHING: Edits = {}

export interface EditActions {
  set: (name: string, value: EditValue) => void
  reset: (name: string) => void
}

/** Two presses this close together, in milliseconds and pixels, are a double-click. */
const DOUBLE_CLICK = { time: 500, distance: 5 }

/** Keeps the changes to the settings of the open file. `settings` are the ones in the file. */
export function useEdits(settings: readonly Setting[], asShot?: Edits) {
  const [history, setHistory] = useState(EMPTY_HISTORY)
  /** The edits that the file already has. Undo still works after saving. */
  const [saved, setSaved] = useState(NOTHING)
  const action = useActionCounter()

  const update = useCallback(
    (name: string, next: (edits: Edits) => Edits) => {
      const step = `${name} ${action.current}`
      setHistory((history) => change(history, next(history.present), step))
    },
    [action]
  )
  const actions = useMemo<EditActions>(
    () => ({
      set: (name, value) => update(name, (edits) => setEdit(settings, edits, name, value)),
      reset: (name) => update(name, (edits) => resetEdit(edits, name))
    }),
    [settings, update]
  )

  const edits = history.present
  const complete = useMemo(() => completeEdits(settings, edits, asShot), [settings, edits, asShot])
  return {
    actions,
    /** The settings as they are now. */
    current: useMemo(() => applyEdits(settings, complete), [settings, complete]),
    /** Everything that differs from the file, including what follows from other changes. */
    changed: complete,
    /** What the user changed, and can reset. */
    edits,
    /** Whether something is not saved yet. */
    hasChanges: !sameEdits(saved, complete),
    wasSaved: saved !== NOTHING,
    /** What to write to the file. */
    unsaved: () => changesBetween(settings, saved, complete),
    markSaved: setSaved,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo: useCallback(() => setHistory(undo), []),
    redo: useCallback(() => setHistory(redo), []),
    clear: useCallback(() => {
      setHistory(EMPTY_HISTORY)
      setSaved(NOTHING)
    }, [])
  }
}

/**
 * Counts what the user does, so that one action is one step to undo. A drag, a double-click and
 * holding a key down each count as one.
 */
function useActionCounter() {
  const count = useRef(0)

  useEffect(() => {
    let last = { time: -Infinity, x: 0, y: 0 }
    const onPointerDown = ({ timeStamp, clientX, clientY }: PointerEvent) => {
      const isSecondClick =
        timeStamp - last.time < DOUBLE_CLICK.time &&
        Math.hypot(clientX - last.x, clientY - last.y) < DOUBLE_CLICK.distance
      if (!isSecondClick) count.current++
      last = { time: timeStamp, x: clientX, y: clientY }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.repeat) count.current++
    }
    // Capturing runs these before the controls react to the same event.
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])

  return count
}
