import { useEffect, useMemo, useRef, useState } from 'react'
import { COPY_GROUPS } from '../../../shared/edit/copy'
import { fullLabel, PANELS } from '../../../shared/xmp/panels'
import type { Setting } from '../../../shared/xmp/values'
import {
  findSourceProblem,
  planBatch,
  useBatch,
  type BatchKind,
  type BatchPhoto,
  type BatchResult,
  type OpenEdits,
  type Plan
} from '../useBatch'
import type { ExportTarget } from '../useExport'

const TEXTS: Record<BatchKind, { title: string; from: string; note: string }> = {
  copy: {
    title: 'Copy settings',
    from: 'Copy from',
    note: 'Crop, masks, retouching, looks and profiles are not copied, because this app cannot change them. A setting that the chosen photo does not have is removed from the others.'
  },
  match: {
    title: 'Match exposure',
    from: 'Make as bright as',
    note: 'Exposure is calculated from shutter speed, aperture and ISO. This works if all photos show the same light. It cannot know about a flash, a filter on the lens, or light that changed.'
  }
}

const countPhotos = (count: number) => (count === 1 ? '1 photo' : `${count} photos`)

/** Changes several photos after one of them, and shows everything that will change before. */
export function BatchDialog({
  kind,
  targets,
  sourceId,
  open,
  groups,
  onGroups,
  onClose
}: {
  kind: BatchKind
  targets: readonly ExportTarget[]
  /** The photo to start with as the source. */
  sourceId: string | undefined
  open?: OpenEdits
  /** The titles of the groups to copy. */
  groups: ReadonlySet<string>
  onGroups: (groups: ReadonlySet<string>) => void
  /** `result` is missing if nothing was tried. */
  onClose: (result?: BatchResult) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const { state, apply, cancel } = useBatch(targets, open)
  const [chosenId, setChosenId] = useState(sourceId)
  const { title, from, note } = TEXTS[kind]
  const isRunning = state.phase === 'running'

  const photos = state.phase === 'ready' ? state.photos : undefined
  const source = photos?.find(({ id }) => id === chosenId) ?? photos?.[0]
  const problem = source && findSourceProblem(kind, source)
  const plans = useMemo(
    () => (photos && source ? planBatch(kind, source, photos, groups) : []),
    [kind, photos, source, groups]
  )
  const count = plans.filter(({ status }) => status === 'change').length

  return (
    <dialog
      ref={dialog}
      className={isRunning ? 'batch' : 'batch batch-setup'}
      aria-labelledby="batch-title"
      onCancel={(event) => {
        event.preventDefault()
        if (isRunning) cancel()
        else onClose()
      }}
    >
      <h2 id="batch-title">{title}</h2>
      {isRunning ? (
        <>
          <p role="status">
            Photo {state.index + 1} of {state.count}: {state.fileName}
          </p>
          <progress aria-label="Progress" value={state.index} max={state.count} />
          <div className="dialog-buttons">
            <button type="button" onClick={cancel}>
              Stop
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void apply(plans).then(onClose)
          }}
        >
          <div className="batch-body">
            <label className="batch-source">
              <span>{from}</span>
              <select
                value={source?.id ?? chosenId ?? targets[0]?.id}
                onChange={(event) => setChosenId(event.target.value)}
              >
                {targets.map(({ id, fileName }) => (
                  <option key={id} value={id}>
                    {fileName}
                  </option>
                ))}
              </select>
            </label>
            {problem && <p role="alert">This photo cannot be used here. {problem}</p>}
            {kind === 'copy' && <Groups groups={groups} onGroups={onGroups} />}
            <p className="batch-note">{note}</p>
            {state.phase === 'reading' ? (
              <p role="status">
                Reading photo {state.count} of {targets.length}…
              </p>
            ) : (
              <ul className="batch-list" aria-label="What will change">
                {plans.map((plan) => (
                  <PlanRow key={plan.photo.id} plan={plan} />
                ))}
              </ul>
            )}
          </div>
          <div className="dialog-buttons">
            <button type="submit" disabled={count === 0}>
              Change {countPhotos(count)}
            </button>
            <button type="button" onClick={() => onClose()}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

function Groups({
  groups,
  onGroups
}: {
  groups: ReadonlySet<string>
  onGroups: (groups: ReadonlySet<string>) => void
}) {
  const toggle = (title: string) => {
    const next = new Set(groups)
    if (!next.delete(title)) next.add(title)
    onGroups(next)
  }
  return (
    <fieldset className="batch-groups">
      <legend>Settings to copy</legend>
      {COPY_GROUPS.map(({ title }) => (
        <label key={title}>
          <input type="checkbox" checked={groups.has(title)} onChange={() => toggle(title)} />
          {title}
        </label>
      ))}
      <div className="batch-choose">
        <button
          type="button"
          onClick={() => onGroups(new Set(COPY_GROUPS.map(({ title }) => title)))}
        >
          All
        </button>
        <button type="button" onClick={() => onGroups(new Set())}>
          None
        </button>
      </div>
    </fieldset>
  )
}

function PlanRow({ plan }: { plan: Plan }) {
  const { photo } = plan
  /** Hundreds of photos with dozens of settings each are too much to put into the page at once. */
  const [isOpen, setIsOpen] = useState(false)
  if (plan.status !== 'change') {
    return (
      <li className="batch-unchanged">
        <strong>{photo.fileName}</strong>{' '}
        {plan.status === 'same' ? 'Nothing to change' : `Left out. ${plan.reason}`}
      </li>
    )
  }
  const names = Object.keys(plan.changes)
  const [only] = names
  if (names.length === 1 && only !== undefined) {
    return (
      <li>
        <strong>{photo.fileName}</strong> <Change plan={plan} name={only} />
      </li>
    )
  }
  return (
    <li>
      <details onToggle={(event) => setIsOpen(event.currentTarget.open)}>
        <summary>
          <strong>{photo.fileName}</strong> {names.length} settings
        </summary>
        {isOpen && (
          <ul>
            {names.map((name) => (
              <li key={name}>
                <Change plan={plan} name={name} />
              </li>
            ))}
          </ul>
        )}
      </details>
    </li>
  )
}

function Change({ plan, name }: { plan: Extract<Plan, { status: 'change' }>; name: string }) {
  const value = plan.changes[name]
  const after = typeof value === 'string' || !value ? value : value.join('; ')
  return (
    <>
      {fullLabel(name)}: {show(name, before(plan.photo, name)?.raw)} → {show(name, after)}
      {plan.isLimited && ' (the most that is possible)'}
    </>
  )
}

const before = ({ settings }: BatchPhoto, name: string): Setting | undefined =>
  settings.find((setting) => setting.name === name)

const NAMES = new Map(
  PANELS.flatMap(({ groups }) =>
    groups.flatMap(({ settings }) => settings.map(({ name, names }) => [name, names] as const))
  )
)

function show(name: string, raw: string | null | undefined): string {
  if (raw === undefined || raw === null) return 'Not set'
  const names = NAMES.get(name)
  return (names && Object.hasOwn(names, raw) ? names[raw] : undefined) ?? raw
}
