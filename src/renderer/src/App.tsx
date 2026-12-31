import { useEffect, useMemo, useRef, useState } from 'react'
// A small picture would become a data: address, which the Content Security Policy blocks.
import appIcon from '../../../resources/icon.svg?no-inline'
import type {
  AppInfo,
  OpenedFile,
  OpenError,
  RatingResult,
  SaveError,
  SettingsState
} from '../../shared/api'
import { NEUTRAL, prepareDevelop } from '../../shared/color/develop'
import { lookOf } from '../../shared/color/look'
import { COPY_GROUPS } from '../../shared/edit/copy'
import type { Edits } from '../../shared/edit/edits'
import { DEFAULT_EXPORT } from '../../shared/export/options'
import type { Label } from '../../shared/library/labels'
import type { RatingChange } from '../../shared/library/rating'
import type { Selection } from '../../shared/library/selection'
import { buildPanels } from '../../shared/xmp/panels'
import type { Setting } from '../../shared/xmp/values'
import { BatchDialog } from './components/BatchDialog'
import { BatchNotice, UndoDialog, type BatchReport } from './components/BatchNotice'
import { ConfirmDialog } from './components/ConfirmDialog'
import { ExportDialog } from './components/ExportDialog'
import { InfoPanel } from './components/InfoPanel'
import { LabelsDialog } from './components/LabelsDialog'
import { LibraryBar } from './components/LibraryBar'
import { PhotoList } from './components/PhotoList'
import { PhotoView } from './components/PhotoView'
import { ScopePanel } from './components/ScopePanel'
import { SettingsPanel } from './components/SettingsPanel'
import type { Warnings } from './render/renderer'
import { undoBatch, type BatchKind, type BatchResult } from './useBatch'
import { useDecoded } from './useDecoded'
import type { ExportTarget } from './useExport'
import { useEdits } from './useEdits'
import { useLibrary, type ViewChange } from './useLibrary'
import { useWatermark } from './useWatermark'

const ERROR_MESSAGES: Record<OpenError, string> = {
  'invalid-xml': 'It is not valid XML. The file may be damaged or incomplete.',
  'no-camera-raw-settings': 'It has no Camera Raw settings.',
  'too-large': 'It is larger than 50 MB.',
  unreadable: 'It could not be read. Check that it still exists and that you have access to it.',
  'invalid-photo': 'It has no preview that can be shown. The file may be damaged or incomplete.',
  unsupported: 'Only ARW, JPEG and XMP files can be opened.'
}

const SAVE_ERRORS: Record<SaveError, string> = {
  missing: 'The file was moved or deleted. Open the photo again.',
  unreadable: 'The file could not be read. Check that you have access to it.',
  unsafe: 'The file has an unusual form, and saving could damage it. It was not changed.',
  unwritable:
    'The file could not be written. It was not changed. Check that it is not write-protected or open in another program.'
}

const NO_SETTINGS: Setting[] = []

const ALL_GROUPS: ReadonlySet<string> = new Set(COPY_GROUPS.map(({ title }) => title))

const FOLDER_ERRORS = {
  'no-photos': 'It has no ARW or JPEG photos. Photos in folders inside it are not listed.',
  unreadable: 'It could not be read. Check that you have access to it.'
}

type Failure = { title: string; message: string }

/** Several photos that will be changed after one of them. */
type Batching = { kind: BatchKind; targets: ExportTarget[]; sourceId: string | undefined }

/**
 * `discard`: going on would lose changes. `proceed` does what the user asked for.
 * `outside`: another program changed the file since it was opened.
 */
type Question = { kind: 'discard'; proceed: () => void } | { kind: 'outside' }

export function App() {
  const [info, setInfo] = useState<AppInfo>()
  const [file, setFile] = useState<OpenedFile>()
  const [failure, setFailure] = useState<Failure>()
  const [isOpening, setIsOpening] = useState(false)

  const [isSaving, setIsSaving] = useState(false)
  const [question, setQuestion] = useState<Question>()
  const [view, setView] = useState<'photo' | 'grid'>('photo')
  const [isEditingLabels, setIsEditingLabels] = useState(false)
  const [exporting, setExporting] = useState<ExportTarget[]>()
  const [exportOptions, setExportOptions] = useState(DEFAULT_EXPORT)
  const { watermark, setWatermark, save: storeWatermark, isLoaded } = useWatermark()
  const [batching, setBatching] = useState<Batching>()
  const [copyGroups, setCopyGroups] = useState(ALL_GROUPS)
  /** What the last batch did, until it is closed or another folder is opened. */
  const [batch, setBatch] = useState<BatchReport>()
  /** How many photos were undone already, while that is running. */
  const [undoCount, setUndoCount] = useState<number>()
  /** Ratings that are being saved. */
  const [ratingCount, setRatingCount] = useState(0)
  const library = useLibrary()
  const hasFolder = library.folder !== undefined
  const isGrid = view === 'grid' && hasFolder
  /** Counts requests to open a photo, so that only the newest one is shown. */
  const requests = useRef(0)
  /** The open file, for work that ends after another file was opened. */
  const openId = useRef<string>(undefined)

  const settings = file?.settings.status === 'found' ? file.settings.settings : NO_SETTINGS
  const canEdit = file !== undefined && isEditable(file)
  const [decoded, onDecoded] = useDecoded(file?.id)
  const [isBefore, setIsBefore] = useState(false)
  const [warnings, setWarnings] = useState<Warnings>({ dark: false, bright: false })
  const {
    actions,
    current,
    changed,
    edits,
    hasChanges,
    wasSaved,
    unsaved,
    markSaved,
    canUndo,
    canRedo,
    undo,
    redo,
    clear
  } = useEdits(settings, decoded?.asShot)
  const panels = useMemo(
    () => (canEdit || settings.length > 0 ? buildPanels(current, canEdit, decoded?.starts) : []),
    [canEdit, settings, current, decoded]
  )
  const profile = decoded?.photo.profile
  const develop = useMemo(
    () => profile && prepareDevelop(isBefore ? NEUTRAL : lookOf(current, profile.asShot), profile),
    [profile, current, isBefore]
  )
  const rows = useMemo(() => {
    const all = panels.flatMap(({ groups }) => groups.flatMap(({ rows }) => rows))
    return new Map(all.map((row) => [row.name, row]))
  }, [panels])

  useEffect(() => {
    void window.api.getAppInfo().then(setInfo)
  }, [])

  useEffect(() => {
    if (!hasChanges) return
    // The main process then asks whether to close the window. See `will-prevent-unload` there.
    const keepOpen = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', keepOpen)
    return () => window.removeEventListener('beforeunload', keepOpen)
  }, [hasChanges])

  /** Returns whether everything is saved now. */
  async function save(mergeOutsideChanges = false): Promise<boolean> {
    if (!file || !hasChanges || isSaving) return !hasChanges
    const saving = changed
    setIsSaving(true)
    try {
      const result = await window.api.saveSettings(file.id, unsaved(), mergeOutsideChanges)
      if (openId.current !== file.id) return false
      if (result.status === 'changed-outside') {
        setQuestion({ kind: 'outside' })
        return false
      }
      if (result.status === 'failed') {
        setQuestion(undefined)
        setFailure({ title: "Can't save the settings", message: SAVE_ERRORS[result.error] })
        return false
      }
      setFailure(undefined)
      setQuestion(undefined)
      if (mergeOutsideChanges) {
        // The file has other values now, so this is like opening it again.
        setFile({ ...file, settings: result.settings })
        clear()
      } else {
        setFile({ ...file, settings: addNew(file.settings, result.settings, saving) })
        markSaved(saving)
      }
      return true
    } catch {
      setQuestion(undefined)
      setFailure({ title: "Can't save the settings", message: 'Something went wrong. Try again.' })
      return false
    } finally {
      setIsSaving(false)
    }
  }

  /** Runs something that closes the open file. Asks first if that would lose changes. */
  function leaveFile(proceed: () => void) {
    if (hasChanges) setQuestion({ kind: 'discard', proceed })
    else proceed()
  }

  async function saveAndProceed(proceed: () => void) {
    if (await save()) proceed()
  }

  function show(next: OpenedFile | undefined) {
    openId.current = next?.id
    setIsBefore(false)
    setFile(next)
    clear()
  }

  /** Runs one of the system dialogs, and reports anything unexpected. */
  async function runDialog(open: () => Promise<Failure | undefined>) {
    setQuestion(undefined)
    setIsOpening(true)
    try {
      setFailure(await open())
    } catch {
      setFailure({ title: "Can't open the file", message: 'Something went wrong. Try again.' })
    } finally {
      setIsOpening(false)
    }
  }

  const openFile = () =>
    runDialog(async () => {
      const result = await window.api.openFile()
      if (result.status === 'cancelled') return undefined
      if (result.status === 'error')
        return cannotOpen(result.fileName, ERROR_MESSAGES[result.error])
      requests.current++
      show(result.file)
      library.open(undefined)
      setBatch(undefined)
      setView('photo')
      return undefined
    })

  const openFolder = () =>
    runDialog(async () => {
      const result = await window.api.openFolder()
      if (result.status === 'cancelled') return undefined
      if (result.status === 'error') {
        return cannotOpen(result.folderName, FOLDER_ERRORS[result.error])
      }
      requests.current++
      show(undefined)
      library.open({ name: result.folderName, photos: result.photos })
      setBatch(undefined)
      setView('grid')
      return undefined
    })

  /** Shows a photo of the folder. Its old values are already lost or saved here. */
  async function loadPhoto(id: string) {
    const request = ++requests.current
    const fileName = library.folder?.photos.find((photo) => photo.id === id)?.fileName ?? ''
    const result = await window.api.openPhoto(id).catch(() => undefined)
    if (request !== requests.current) return
    if (result?.status === 'opened') {
      show(result.file)
      setFailure(undefined)
    } else {
      show(undefined)
      const error = result?.status === 'error' ? result.error : 'unreadable'
      setFailure(cannotOpen(fileName, ERROR_MESSAGES[error]))
    }
  }

  /** Changes the selection. In the photo view, the active photo is also the one that is open. */
  function changeSelection(next: Selection, also?: () => void) {
    const proceed = () => {
      setQuestion(undefined)
      library.select(next)
      also?.()
      if (next.active !== undefined) void loadPhoto(next.active)
      else show(undefined)
    }
    if (view === 'photo' && next.active !== library.selection.active) leaveFile(proceed)
    else {
      library.select(next)
      also?.()
    }
  }

  function openActive() {
    const { active } = library.selection
    if (active === undefined) return
    if (file?.id === active) return setView('photo')
    leaveFile(() => {
      setQuestion(undefined)
      setView('photo')
      void loadPhoto(active)
    })
  }

  /** Changes which photos are shown, which can close the active one. */
  function changeView(change: ViewChange) {
    changeSelection(library.selectionAfter(change), () => library.apply(change))
  }

  /** The selected photos, or the open one. */
  const exportTargets: ExportTarget[] = library.folder
    ? library.shown.filter(({ id }) => library.selection.selected.has(id))
    : file?.photo
      ? [file]
      : []

  function startExport() {
    // The location has to be chosen every time, so that it is never included by habit.
    setExportOptions((options) => ({ ...options, includeLocation: false }))
    setExporting(exportTargets.map(({ id, fileName }) => ({ id, fileName })))
  }

  async function saveWatermark() {
    try {
      await storeWatermark()
    } catch {
      setFailure({
        title: "Can't save the watermark",
        message: 'It is used until you close the app.'
      })
    }
  }

  function startBatch(kind: BatchKind) {
    const targets = exportTargets.map(({ id, fileName }) => ({ id, fileName }))
    const { active } = library.selection
    const sourceId = targets.some(({ id }) => id === active) ? active : targets[0]?.id
    const start = () => setBatching({ kind, targets, sourceId })
    // Unsaved changes of the source are copied too. Those of another photo would be in the way.
    const id = file?.id
    if (!hasChanges || id === undefined || id === sourceId) return start()
    if (!targets.some((target) => target.id === id)) return start()
    leaveFile(() => {
      setQuestion(undefined)
      void loadPhoto(id).then(start)
    })
  }

  function finishBatch(kind: BatchKind, result?: BatchResult) {
    setBatching(undefined)
    if (!result) return
    setBatch({ kind, ...result })
    // The file of the open photo can have other settings now.
    if (file && result.applied.some(({ id }) => id === file.id)) void loadPhoto(file.id)
  }

  async function undoLastBatch() {
    if (!batch) return
    setUndoCount(0)
    try {
      const unsavedId = hasChanges ? file?.id : undefined
      const result = await undoBatch(batch.applied, unsavedId, setUndoCount)
      setBatch({ kind: 'undo', ...result })
      const isRead = file && batch.applied.some(({ id }) => id === file.id)
      if (isRead && file.id !== unsavedId) await loadPhoto(file.id)
    } finally {
      setUndoCount(undefined)
    }
  }

  function hideSelected() {
    changeView({ hidden: new Set([...library.hidden, ...library.selection.selected]) })
  }

  async function rate(change: RatingChange) {
    const ids = [...library.selection.selected]
    if (ids.length === 0) return
    const { folder } = library
    setRatingCount((count) => count + 1)
    try {
      const results = await window.api.ratePhotos(ids, change)
      // Another folder can be open by now.
      if (latest.current.folder === folder) latest.current.showRatings(results)
      setFailure(describeFailures(results))
    } catch {
      setFailure({ title: "Can't save the rating", message: 'Something went wrong. Try again.' })
    } finally {
      setRatingCount((count) => count - 1)
    }
  }

  /** The ratings are saved already. With a filter, photos can now appear or disappear. */
  function showRatings(results: readonly RatingResult[]) {
    const change = { summaries: library.withResults(results) }
    const selection = library.selectionAfter(change)
    library.apply(change)
    changeSelection(selection)
  }

  function rateWithKey(digit: number) {
    if (digit <= 5) return rate({ rating: digit })
    const name = library.labels[digit - 6]?.name
    if (name === undefined) return
    const isSet = [...library.selection.selected].every(
      (id) => library.summaries.get(id)?.label === name
    )
    return rate({ label: isSet ? null : name })
  }

  async function saveLabels(labels: Label[]) {
    const { labels: before, setLabels } = library
    setIsEditingLabels(false)
    // At once, because a key can add a label while the file is still being written.
    setLabels(labels)
    try {
      await window.api.setLabels(labels)
    } catch {
      setLabels(before)
      setFailure({ title: "Can't save the labels", message: 'Something went wrong. Try again.' })
    }
  }

  // Shortcuts and results can arrive after a change that this render does not know yet.
  const latest = useRef({ save, hideSelected, rateWithKey, showRatings, folder: library.folder })
  useEffect(() => {
    latest.current = { save, hideSelected, rateWithKey, showRatings, folder: library.folder }
  })

  const hasDialog =
    question !== undefined ||
    isEditingLabels ||
    exporting !== undefined ||
    batching !== undefined ||
    undoCount !== undefined

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || hasDialog) return
      const field = event.target instanceof HTMLInputElement ? event.target : undefined
      const isTyping = field !== undefined && 'draft' in field.dataset
      const key = event.key.toLowerCase()
      if (!(event.ctrlKey || event.metaKey)) {
        const isControl = event.target instanceof HTMLSelectElement || field?.type === 'text'
        if (!hasFolder || isControl || event.repeat || event.shiftKey) return
        // The position of the key, because some keyboard layouts type letters with it.
        const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1]
        if (key === 'h') latest.current.hideSelected()
        else if (digit !== undefined) void latest.current.rateWithKey(Number(digit))
        return
      }
      if (key === 's') {
        // Leaving a field applies what was typed there.
        if (isTyping) {
          field.blur()
          field.focus()
        }
        setTimeout(() => void latest.current.save())
      } else if (isTyping || isGrid) return
      else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
      else if (key === 'z') undo()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [hasDialog, hasFolder, isGrid, undo, redo])

  const photoList = (kind: 'grid' | 'strip') => (
    <PhotoList
      kind={kind}
      photos={library.shown}
      summaries={library.summaries}
      labels={library.labels}
      selection={library.selection}
      onSelect={(id, mode) => changeSelection(library.selected(id, mode))}
      onMove={(distance, extend) => changeSelection(library.moved(distance, extend))}
      onSelectAll={library.selectAll}
      onOpen={openActive}
    />
  )

  return (
    <main className="app">
      <header className="toolbar">
        <h1>My Camera Raw</h1>
        {info && <span className="version">v{info.version}</span>}
        {file && <span className="file-name">{file.fileName}</span>}
        {canEdit && (hasChanges || wasSaved) && (
          <span className={hasChanges ? 'edited' : 'saved'} role="status">
            {hasChanges ? 'Not saved' : 'Saved'}
          </span>
        )}
        <div className="toolbar-buttons">
          {library.folder && (
            <button type="button" onClick={() => (isGrid ? openActive() : setView('grid'))}>
              {isGrid ? 'Photo' : 'Grid'}
            </button>
          )}
          {canEdit && !isGrid && (
            <>
              <button type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
                Undo
              </button>
              <button type="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
                Redo
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={!hasChanges || isSaving}
                title="Save (Ctrl+S)"
              >
                Save
              </button>
            </>
          )}
          {(hasFolder || file?.photo) && (
            <button
              type="button"
              onClick={startExport}
              disabled={exportTargets.length === 0 || !isLoaded}
            >
              Export…
            </button>
          )}
          <button
            type="button"
            onClick={() => leaveFile(() => void openFile())}
            disabled={isOpening}
          >
            Open…
          </button>
          <button
            type="button"
            onClick={() => leaveFile(() => void openFolder())}
            disabled={isOpening}
          >
            Open folder…
          </button>
        </div>
      </header>
      {failure && (
        <div className="failure" role="alert">
          <strong>{failure.title}</strong>
          <span>{failure.message}</span>
        </div>
      )}
      {batch && (
        <BatchNotice
          report={batch}
          onUndo={() => void undoLastBatch()}
          onClose={() => setBatch(undefined)}
        />
      )}
      {batch && undoCount !== undefined && (
        <UndoDialog count={undoCount} total={batch.applied.length} />
      )}
      {question?.kind === 'discard' && (
        <ConfirmDialog
          title="Save your changes?"
          message={`${file?.fileName ?? 'This file'} has changes that are not saved.`}
          choices={[
            { label: 'Save', onChoose: () => void saveAndProceed(question.proceed) },
            { label: 'Discard changes', onChoose: question.proceed },
            { label: 'Keep editing', onChoose: () => setQuestion(undefined) }
          ]}
        />
      )}
      {question?.kind === 'outside' && (
        <ConfirmDialog
          title="Another program changed these settings"
          message="You can add your changes to the new version. Where both changed the same setting, your value is kept."
          choices={[
            { label: 'Add my changes', onChoose: () => void save(true) },
            { label: 'Cancel', onChoose: () => setQuestion(undefined) }
          ]}
        />
      )}
      {exporting && (
        <ExportDialog
          targets={exporting}
          open={file && { file, settings: current, decoded: decoded?.photo }}
          options={exportOptions}
          onOptions={setExportOptions}
          watermark={watermark}
          onWatermark={setWatermark}
          onStart={() => void saveWatermark()}
          onClose={() => {
            setExporting(undefined)
            void saveWatermark()
          }}
        />
      )}
      {batching && (
        <BatchDialog
          {...batching}
          open={file && { file, settings: current, hasChanges }}
          groups={copyGroups}
          onGroups={setCopyGroups}
          onClose={(result) => finishBatch(batching.kind, result)}
        />
      )}
      {isEditingLabels && (
        <LabelsDialog
          labels={library.labels}
          onSave={(labels) => void saveLabels(labels)}
          onCancel={() => setIsEditingLabels(false)}
        />
      )}
      {hasFolder && library.shown.length === 0 ? (
        <section className="empty">
          <p>No photo to show</p>
          <p>Change the filter, or show the hidden photos.</p>
        </section>
      ) : isGrid ? (
        photoList('grid')
      ) : file ? (
        <div className="workspace">
          {file.photo && (
            <PhotoView
              key={file.id}
              file={file}
              photo={file.photo}
              develop={develop}
              warnings={warnings}
              isBefore={isBefore}
              setIsBefore={setIsBefore}
              onDecoded={onDecoded}
            />
          )}
          <div className={file.photo ? 'sidebar' : 'only-settings'}>
            {file.kind === 'raw' && (
              <ScopePanel
                key={file.id}
                photo={decoded?.photo}
                develop={develop}
                warnings={warnings}
                onWarnings={setWarnings}
                rows={rows}
                actions={canEdit ? actions : undefined}
              />
            )}
            <div className="content">
              {file.photo && <InfoPanel fileName={file.fileName} photo={file.photo} />}
              <SettingsNotice file={file} />
              <div className="panels">
                {panels.map((panel) => (
                  <SettingsPanel
                    key={panel.title}
                    panel={panel}
                    actions={canEdit ? actions : undefined}
                    changed={changed}
                    edits={edits}
                    showIgnored={decoded !== undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <section className="empty">
          <img className="app-icon" src={appIcon} alt="" />
          <p>No file open</p>
          <p>
            Open a photo, a folder of photos, or an .xmp sidecar to see its Camera Raw settings.
          </p>
        </section>
      )}
      {hasFolder && (
        <LibraryBar
          library={library}
          isRating={ratingCount > 0}
          onChange={changeView}
          onHide={hideSelected}
          onRate={(change) => void rate(change)}
          onEditLabels={() => setIsEditingLabels(true)}
          onBatch={startBatch}
        />
      )}
      {hasFolder && !isGrid && photoList('strip')}
    </main>
  )
}

/** Explains why some photos were not rated. */
function describeFailures(results: readonly RatingResult[]): Failure | undefined {
  const count = (test: (error: RatingResult['error']) => boolean) =>
    results.filter(({ error }) => test(error)).length
  const jpegs = count((error) => error === 'jpeg')
  const others = count((error) => error !== undefined && error !== 'jpeg')
  if (jpegs + others === 0) return undefined
  const messages = [
    jpegs > 0 &&
      `JPEG photos keep their rating inside the photo, and this app never writes to photos (${jpegs}).`,
    others > 0 &&
      `The .xmp file is damaged, write-protected or used by another program (${others}).`
  ]
  return {
    title: `${jpegs + others} of ${results.length} photos could not be rated`,
    message: messages.filter(Boolean).join(' ')
  }
}

const cannotOpen = (name: string, message: string): Failure => ({
  title: `Can't open ${name}`,
  message
})

/** Adds settings that saving created, such as the process version, to the ones from the file. */
function addNew(before: SettingsState, after: SettingsState, edits: Edits): SettingsState {
  if (after.status !== 'found') return before
  const known = before.status === 'found' ? before.settings : NO_SETTINGS
  const names = new Set([...known.map(({ name }) => name), ...Object.keys(edits)])
  const added = after.settings.filter(({ name }) => !names.has(name))
  return { ...after, settings: [...known, ...added] }
}

/** Settings inside JPEG files cannot be saved, so they cannot be changed either. */
function isEditable(file: OpenedFile): boolean {
  return file.kind !== 'jpeg' && file.settings.status !== 'error'
}

function SettingsNotice({ file: { kind, settings } }: { file: OpenedFile }) {
  const notes: string[] = []
  if (settings.status === 'none') {
    notes.push(
      kind === 'jpeg'
        ? 'This photo has no Camera Raw settings.'
        : 'This photo has no Camera Raw settings yet. Change one to add it.'
    )
  }
  if (settings.status === 'error') {
    notes.push(`Can't read the settings in ${settings.fileName}. ${ERROR_MESSAGES[settings.error]}`)
  }
  if (kind === 'jpeg' && settings.status === 'found') {
    notes.push('The settings of JPEG photos can be viewed, but not changed.')
  }
  return notes.map((note) => (
    <p key={note} className="notice" role="status">
      {note}
    </p>
  ))
}
