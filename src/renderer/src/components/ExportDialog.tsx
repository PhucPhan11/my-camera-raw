import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction
} from 'react'
import {
  FIRST_NUMBER,
  findPatternProblem,
  MAX_PATTERN_LENGTH,
  NAME_PARTS
} from '../../../shared/export/names'
import { DEFAULT_EXPORT, LONG_SIDE, type ExportOptions } from '../../../shared/export/options'
import { findWatermarkProblem, hasMarks, type Watermark } from '../../../shared/export/watermark'
import { Marker } from '../render/marks'
import {
  exportedTargets,
  useExport,
  type ExportCheck,
  type ExportState,
  type ExportTarget
} from '../useExport'
import { useLogos } from '../useWatermark'
import { WatermarkOptions } from './WatermarkOptions'
import { WatermarkPreview, type OpenPhoto } from './WatermarkPreview'

type Done = Extract<ExportState, { phase: 'done' }>

const PROBLEMS: Record<Done['problems'][number]['problem'], string> = {
  jpeg: 'JPEG photos are not exported without a watermark, because this app cannot apply their settings.',
  settings: 'Its settings cannot be read.',
  decode: 'It cannot be decoded, or the graphics card failed.',
  unreadable: 'It cannot be read. Check that it still exists.',
  unwritable: 'The file cannot be written. Check that you can write to the folder.',
  'disk-full': 'There is no space left.'
}

const photos = (count: number) => (count === 1 ? '1 photo' : `${count} photos`)
const jpegPhotos = (count: number) => (count === 1 ? '1 JPEG photo' : `${count} JPEG photos`)

/** Exports photos as JPEG or TIFF files. */
export function ExportDialog({
  targets,
  open,
  options,
  onOptions,
  watermark,
  onWatermark,
  onStart,
  onClose
}: {
  targets: readonly ExportTarget[]
  open?: OpenPhoto
  options: ExportOptions
  onOptions: (options: ExportOptions) => void
  watermark: Watermark
  onWatermark: Dispatch<SetStateAction<Watermark>>
  /** Called when the options are final. */
  onStart: () => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  const { state, run, cancel } = useExport(targets, open)
  const isRunning = state.phase === 'running'
  const { logo } = watermark
  // Adding and removing take a moment, in which the other options can change.
  const logos = useLogos(logo.id, (id) =>
    onWatermark((now) => ({ ...now, logo: { ...now.logo, id } }))
  )
  const { picture, isBroken } = logos
  const marker = useMemo(() => new Marker(watermark, picture), [watermark, picture])
  const problem =
    findPatternProblem(options.namePattern) ??
    (logo.isOn && isBroken
      ? 'This logo is damaged or was deleted. Choose another one.'
      : findWatermarkProblem(watermark))
  const isLoading = logo.isOn && !picture
  const isMarked = hasMarks(watermark)
  const exported = state.phase === 'ready' ? exportedTargets(targets, state.check, isMarked) : []
  const canStart = exported.length > 0 && !problem && !isLoading
  const [first = targets[0]] = exported

  return (
    <dialog
      ref={dialog}
      className={state.phase === 'done' || isRunning ? 'export' : 'export export-setup'}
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
            Photo {state.index + 1} of {state.count}: {state.fileName}
          </p>
          <progress aria-label="Progress" value={state.index} max={state.count} />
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
            onStart()
            void run(options, isMarked ? marker : undefined)
          }}
        >
          <div className="export-body">
            <Options options={options} onOptions={onOptions} exported={exported} />
            <section className="watermark" aria-labelledby="watermark-title">
              <h3 id="watermark-title">Watermark</h3>
              {first && (
                <WatermarkPreview key={first.id} target={first} open={open} marker={marker} />
              )}
              <WatermarkOptions watermark={watermark} onWatermark={onWatermark} logos={logos} />
            </section>
            {state.phase === 'ready' ? (
              <Notes check={state.check} targets={targets} isMarked={isMarked} />
            ) : (
              <p>Reading the settings…</p>
            )}
          </div>
          {problem && <p role="alert">{problem}</p>}
          <div className="dialog-buttons">
            <button type="submit" disabled={!canStart}>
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
  onOptions,
  exported
}: {
  options: ExportOptions
  onOptions: (options: ExportOptions) => void
  exported: readonly ExportTarget[]
}) {
  const change = (part: Partial<ExportOptions>) => onOptions({ ...options, ...part })
  const { format, quality, longSide, colorSpace, metadata, includeLocation, existing } = options
  const { namePattern, firstNumber } = options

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
      <Field label="File name">
        <input
          type="text"
          maxLength={MAX_PATTERN_LENGTH}
          spellCheck={false}
          value={namePattern}
          onChange={(event) => change({ namePattern: event.target.value })}
        />
      </Field>
      {namePattern.includes('{n}') && (
        <Field label="First number">
          <input
            type="number"
            {...FIRST_NUMBER}
            required
            value={Number.isNaN(firstNumber) ? '' : firstNumber}
            onChange={(event) => change({ firstNumber: event.target.valueAsNumber })}
          />
        </Field>
      )}
      <NameExample options={options} exported={exported} />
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

/** The name of the first file. The main process makes it, because the page knows no folders. */
function NameExample({
  options: { format, namePattern, firstNumber },
  exported
}: {
  options: ExportOptions
  exported: readonly ExportTarget[]
}) {
  const [example, setExample] = useState<string>()
  const [first] = exported
  const id = first?.id
  const count = exported.length

  useEffect(() => {
    if (id === undefined) return
    let isCurrent = true
    const options = { ...DEFAULT_EXPORT, format, namePattern, firstNumber }
    window.api.getExportName(id, options, { index: 0, count }).then(
      (name) => isCurrent && setExample(name),
      // The pattern cannot be used, or the number is missing.
      () => isCurrent && setExample(undefined)
    )
    return () => {
      isCurrent = false
    }
  }, [id, count, format, namePattern, firstNumber])

  return (
    <p className="export-example">
      {example && (
        <>
          Example: <output>{example}</output>
        </>
      )}
      <small>You can use {NAME_PARTS.join(' ')}</small>
    </p>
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
function Notes({
  check,
  targets,
  isMarked
}: {
  check: ExportCheck
  targets: readonly ExportTarget[]
  isMarked: boolean
}) {
  const { jpegs, missing } = check
  /** Missing effects are only listed for RAW photos. */
  const count = targets.length - jpegs.size
  const jpegNames = targets.filter(({ id }) => jpegs.has(id)).map(({ fileName }) => fileName)
  return (
    <div className="export-notes">
      {jpegNames.length > 0 && (
        <p role="note">
          {isMarked
            ? `${jpegPhotos(jpegNames.length)} will be exported without Camera Raw settings, because this app can only apply them to RAW photos.`
            : `${photos(jpegNames.length)} will be left out: ${jpegNames.join(', ')}. ${PROBLEMS.jpeg}`}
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
