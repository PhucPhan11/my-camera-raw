import { useEffect, useRef, useState } from 'react'
import {
  DEFAULT_LABELS,
  findLabelProblem,
  MAX_LABEL_LENGTH,
  MAX_LABELS,
  type Label
} from '../../../shared/library/labels'

/** Changes the names and colors of the labels, and adds or removes extra ones. */
export function LabelsDialog({
  labels,
  onSave,
  onCancel
}: {
  labels: readonly Label[]
  onSave: (labels: Label[]) => void
  onCancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState([...labels])
  useEffect(() => dialog.current?.showModal(), [])

  const problem = findLabelProblem(draft)
  const change = (index: number, part: Partial<Label>) =>
    setDraft(draft.map((label, i) => (i === index ? { ...label, ...part } : label)))

  return (
    <dialog
      ref={dialog}
      aria-labelledby="labels-title"
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!problem) onSave(draft.map((label) => ({ ...label, name: label.name.trim() })))
        }}
      >
        <h2 id="labels-title">Labels</h2>
        <p>Photos store the name of their label. After a change here, they keep the old name.</p>
        <ul className="label-list">
          {draft.map((label, index) => (
            <li key={index}>
              <input
                type="color"
                aria-label={`Color of label ${index + 1}`}
                value={label.color}
                onChange={(event) => change(index, { color: event.target.value })}
              />
              <input
                type="text"
                aria-label={`Name of label ${index + 1}`}
                maxLength={MAX_LABEL_LENGTH}
                value={label.name}
                onChange={(event) => change(index, { name: event.target.value })}
              />
              {index >= DEFAULT_LABELS.length && (
                <button
                  type="button"
                  aria-label={`Remove label ${index + 1}`}
                  onClick={() => setDraft(draft.toSpliced(index, 1))}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
        {problem && <p role="alert">{problem}</p>}
        <div className="dialog-buttons">
          <button
            type="button"
            className="first"
            disabled={draft.length >= MAX_LABELS}
            onClick={() => setDraft([...draft, { name: '', color: '#888888' }])}
          >
            Add label
          </button>
          <button type="submit" disabled={problem !== undefined}>
            Save
          </button>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  )
}
