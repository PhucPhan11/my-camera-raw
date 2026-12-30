import { useEffect, useRef } from 'react'

/** Asks before unsaved changes are lost. */
export function DiscardDialog({
  onDiscard,
  onCancel
}: {
  onDiscard: () => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])

  return (
    <dialog ref={dialog} aria-labelledby="discard-title" onCancel={onCancel}>
      <h2 id="discard-title">Discard your changes?</h2>
      <p>This file has changes that are not saved.</p>
      <div className="dialog-buttons">
        <button type="button" onClick={onDiscard}>
          Discard changes
        </button>
        <button type="button" onClick={onCancel} autoFocus>
          Keep editing
        </button>
      </div>
    </dialog>
  )
}
