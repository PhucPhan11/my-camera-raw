import { useEffect, useRef } from 'react'

export interface Choice {
  label: string
  onChoose: () => void
}

/** Asks before something is lost. Escape is the same as the last choice, which is the safe one. */
export function ConfirmDialog({
  title,
  message,
  choices
}: {
  title: string
  message: string
  choices: readonly Choice[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const safe = choices.at(-1)
  useEffect(() => dialog.current?.showModal(), [])

  return (
    <dialog
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        safe?.onChoose()
      }}
    >
      <h2 id="dialog-title">{title}</h2>
      <p>{message}</p>
      <div className="dialog-buttons">
        {choices.map((choice) => (
          <button
            key={choice.label}
            type="button"
            onClick={choice.onChoose}
            autoFocus={choice === safe}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </dialog>
  )
}
