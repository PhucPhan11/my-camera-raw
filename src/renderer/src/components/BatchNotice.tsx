import { useEffect, useRef } from 'react'
import type { BatchKind, BatchResult } from '../useBatch'

/** What a batch did, or what undoing it did. */
export interface BatchReport extends BatchResult {
  kind: BatchKind | 'undo'
}

const DONE: Record<BatchReport['kind'], string> = {
  copy: 'Settings copied to',
  match: 'Exposure matched in',
  undo: 'Old settings are back in'
}

/** Says what a batch changed, and offers to undo all of it at once. */
export function BatchNotice({
  report: { kind, applied, problems, wasStopped },
  onUndo,
  onClose
}: {
  report: BatchReport
  onUndo: () => void
  onClose: () => void
}) {
  const count = applied.length
  return (
    <div className="batch-notice" role="status">
      <div>
        <span>
          {wasStopped && 'Stopped. '}
          {DONE[kind]} {count === 1 ? '1 photo' : `${count} photos`}.
        </span>
        {problems.length > 0 && (
          <ul>
            {problems.map(({ fileName, reason }) => (
              <li key={fileName}>
                {fileName}: Not changed. {reason}
              </li>
            ))}
          </ul>
        )}
      </div>
      {kind !== 'undo' && count > 0 && (
        <button type="button" onClick={onUndo}>
          Undo all
        </button>
      )}
      <button type="button" onClick={onClose}>
        Close
      </button>
    </div>
  )
}

/** Blocks the window, because a change that is made during the undo could get lost. */
export function UndoDialog({ count, total }: { count: number; total: number }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      className="batch"
      aria-labelledby="undo-title"
      onCancel={(event) => event.preventDefault()}
    >
      <h2 id="undo-title">Undoing</h2>
      <p role="status">
        Photo {count + 1} of {total}
      </p>
      <progress aria-label="Progress" value={count} max={total} />
    </dialog>
  )
}
