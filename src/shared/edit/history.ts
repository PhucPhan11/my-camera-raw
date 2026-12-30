import { sameEdits, type Edits } from './edits'

/** The changes made to one file, with undo and redo. */
export interface History {
  past: readonly Edits[]
  present: Edits
  future: readonly Edits[]
  /** Names the action that made the last step. More changes by the same action join that step. */
  step?: string
}

export const EMPTY_HISTORY: History = { past: [], present: {}, future: [] }

const MAX_STEPS = 1000

/** Records a change. One drag makes many changes with the same `step`, which are undone at once. */
export function change(history: History, next: Edits, step: string): History {
  const { past, present } = history
  if (sameEdits(present, next)) return history

  if (step !== history.step) {
    return { past: [...past, present].slice(-MAX_STEPS), present: next, future: [], step }
  }
  // The action went back to where it began, so there is nothing to undo.
  const before = past.at(-1)
  if (before && sameEdits(before, next)) {
    return { past: past.slice(0, -1), present: before, future: [] }
  }
  return { past, present: next, future: [], step }
}

export function undo({ past, present, future }: History): History {
  const before = past.at(-1)
  return before
    ? { past: past.slice(0, -1), present: before, future: [present, ...future] }
    : { past, present, future }
}

export function redo({ past, present, future }: History): History {
  const [next, ...rest] = future
  return next
    ? { past: [...past, present], present: next, future: rest }
    : { past, present, future }
}
