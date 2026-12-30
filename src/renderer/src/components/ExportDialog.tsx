import { useEffect, useRef, type ReactNode } from 'react'
import type { OpenedFile } from '../../../shared/api'
import { LONG_SIDE, type ExportOptions } from '../../../shared/export/options'
import type { Setting } from '../../../shared/xmp/values'
import { useExport, type ExportCheck, type ExportState, type ExportTarget } from '../useExport'

type Done = Extract<ExportState, { phase: 'done' }>

const PROBLEMS: Record<Done['problems'][number]['problem'], string> = {
  jpeg: 'JPEG photos are not exported, because this app cannot apply their settings.',
  settings: 'Its settings cannot be read.',
  decode: 'It cannot be decoded, or the graphics card failed.',
  unreadable: 'It cannot be read. Check that it still exists.',
  unwritable: 'The file cannot be written. Check that you can write to the folder.',
  'disk-full': 'There is no space left.'
}

const photos = (count: number) => (count === 1 ? '1 photo' : `${count} photos`)

/** Exports photos as JPEG or TIFF files. */
export function ExportDialog({
  targets,
  open,
  options,
  onOptions,
  onClose
}: {
  targets: readonly ExportTarget[]
  /** The photo that is open, with its settings as they are now. */
  open?: { file: OpenedFile; settings: readonly Setting[] }
  options: ExportOptions
  onOptions: (options: ExportOptions) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const { state, run, cancel } = useExport(targets, open)
  const isRunning = state.phase === 'running'

  return (
    <dialog
      ref={dialog}
      className="export"
      aria-labelledby="export-title"
      onCancel={(event) => {
        event.preventDefault()
        if (isRunning) cancel()
        else onClose()
      }}
    >
      <h2 id="export-title">Export {photos(targets.length)}</h2>
      {state.phase === 'done' ? (
        <Result state={state} onClose={onClose} />
      ) : isRunning ? (
        <>
          <p role="status">
            Photo {state.index + 1} of {state.check.count}: {state.fileName}
          </p>
          <progress aria-label="Progress" value={state.index} max={state.check.count} />
          <div className="dialog-buttons">
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void run(options)
          }}
        >
          <Options options={options} onOptions={onOptions} />
          {state.phase === 'ready' ? <Notes check={state.check} /> : <p>Reading the settings…</p>}
          <div className="dialog-buttons">
            <button type="submit" disabled={state.phase !== 'ready' || state.check.count === 0}>
              Choose folder and export…
            </button>
            <button type="button" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </dialog>
  )
}

function Options({
  options,
  onOptions
}: {
  options: ExportOptions
  onOptions: (options: ExportOptions) => void
}) {
  const change = (part: Partial<ExportOptions>) => onOptions({ ...options, ...part })
  const { format, quality, longSide, colorSpace, metadata, includeLocation, existing } = options

  return (
    <div className="export-options">
      <Field label="Format">
        <select
          value={format}
          onChange={(event) => change({ format: event.target.value as ExportOptions['format'] })}
        >
          <option value="jpeg">JPEG</option>
          <option value="tiff">TIFF, 16 bit</option>
        </select>
      </Field>
      {format === 'jpeg' && (
        <Field label="Quality">
          <input
            type="number"
            min={1}
            max={100}
            required
            value={quality || ''}
            onChange={(event) => change({ quality: event.target.valueAsNumber || 0 })}
          />
        </Field>
      )}
      <Field label="Size">
        <select
          value={longSide === undefined ? 'full' : 'limited'}
          onChange={(event) =>
            change({ longSide: event.target.value === 'full' ? undefined : 2048 })
          }
        >
          <option value="full">Full size</option>
          <option value="limited">Limit the longer side</option>
        </select>
      </Field>
      {longSide !== undefined && (
        <Field label="Longer side in pixels">
          <input
            type="number"
            {...LONG_SIDE}
            required
            value={longSide || ''}
            onChange={(event) => change({ longSide: event.target.valueAsNumber || 0 })}
          />
        </Field>
      )}
      <Field label="Colors">
        <select
          value={colorSpace}
          onChange={(event) =>
            change({ colorSpace: event.target.value as ExportOptions['colorSpace'] })
          }
        >
          <option value="srgb">sRGB, for everything</option>
          <option value="display-p3">Display P3, for newer screens</option>
        </select>
      </Field>
      <Field label="Metadata">
        <select
          value={metadata}
          onChange={(event) =>
            change({
              metadata: event.target.value as ExportOptions['metadata'],
              includeLocation: false
            })
          }
        >
          <option value="all">Photo info and copyright</option>
          <option value="copyright">Copyright only</option>
          <option value="none">None</option>
        </select>
      </Field>
      {metadata === 'all' && (
        <label className="export-check">
          <input
            type="checkbox"
            checked={includeLocation}
            onChange={(event) => change({ includeLocation: event.target.checked })}
          />
          Include the place where the photo was taken
        </label>
      )}
      <Field label="If a file already exists">
        <select
          value={existing}
          onChange={(event) =>
            change({ existing: event.target.value as ExportOptions['existing'] })
          }
        >
          <option value="number">Add a number to the name</option>
          <option value="skip">Skip the photo</option>
          <option value="replace">Replace the file</option>
        </select>
      </Field>
    </div>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label>
      <span>{label}</span>
      {children}
    </label>
  )
}

/** What the user should know before starting. */
function Notes({ check: { jpegs, missing, count } }: { check: ExportCheck }) {
  return (
    <div className="export-notes">
      {jpegs.length > 0 && (
        <p role="note">
          {photos(jpegs.length)} will be left out: {jpegs.join(', ')}. {PROBLEMS.jpeg}
        </p>
      )}
      {missing.size > 0 && (
        <p role="note">
          This app cannot apply these settings yet, so the exported pictures will be without them:{' '}
          {[...missing]
            .map(([effect, photos]) => (count > 1 ? `${effect} (${photos})` : effect))
            .join(', ')}
          .
        </p>
      )}
    </div>
  )
}

function Result({ state, onClose }: { state: Done; onClose: () => void }) {
  const { saved, skipped, problems, folderName, wasCancelled } = state
  return (
    <>
      <p role="status">
        {wasCancelled && 'Stopped. '}
        {photos(saved)} exported to “{folderName}”.
      </p>
      {(skipped.length > 0 || problems.length > 0) && (
        <ul className="export-problems">
          {skipped.map((fileName) => (
            <li key={fileName}>{fileName}: Skipped, because the file already exists.</li>
          ))}
          {problems.map(({ fileName, problem }) => (
            <li key={fileName}>
              {fileName}: {PROBLEMS[problem]}
            </li>
          ))}
        </ul>
      )}
      <div className="dialog-buttons">
        <button type="button" onClick={onClose} autoFocus>
          Close
        </button>
      </div>
    </>
  )
}
