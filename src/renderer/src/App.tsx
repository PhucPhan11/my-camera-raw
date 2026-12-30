import { useEffect, useMemo, useRef, useState } from 'react'
import type { AppInfo, OpenedFile, OpenError, SaveError, SettingsState } from '../../shared/api'
import type { Edits } from '../../shared/edit/edits'
import { buildPanels } from '../../shared/xmp/panels'
import type { Setting } from '../../shared/xmp/values'
import { ConfirmDialog } from './components/ConfirmDialog'
import { InfoPanel } from './components/InfoPanel'
import { PhotoView } from './components/PhotoView'
import { SettingsPanel } from './components/SettingsPanel'
import { useEdits } from './useEdits'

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

type Failure = { title: string; message: string }

export function App() {
  const [info, setInfo] = useState<AppInfo>()
  const [file, setFile] = useState<OpenedFile>()
  const [failure, setFailure] = useState<Failure>()
  const [isOpening, setIsOpening] = useState(false)

  const [isSaving, setIsSaving] = useState(false)
  /** `discard`: opening another file would lose changes. `outside`: another program saved. */
  const [question, setQuestion] = useState<'discard' | 'outside'>()

  const settings = file?.settings.status === 'found' ? file.settings.settings : NO_SETTINGS
  const canEdit = file !== undefined && isEditable(file)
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
  } = useEdits(settings)
  const panels = useMemo(
    () => (canEdit || settings.length > 0 ? buildPanels(current, canEdit) : []),
    [canEdit, settings, current]
  )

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

  // The shortcut can run after a change that this render does not know yet.
  const latestSave = useRef(save)
  useEffect(() => {
    latestSave.current = save
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || question) return
      const field = event.target instanceof HTMLInputElement ? event.target : undefined
      const isTyping = field !== undefined && 'draft' in field.dataset
      const key = event.key.toLowerCase()
      if (key === 's') {
        // Leaving a field applies what was typed there.
        if (isTyping) {
          field.blur()
          field.focus()
        }
        setTimeout(() => void latestSave.current())
      } else if (isTyping) return
      else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
      else if (key === 'z') undo()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [question, undo, redo])

  /** Returns whether everything is saved now. */
  async function save(mergeOutsideChanges = false): Promise<boolean> {
    if (!file || !hasChanges || isSaving) return !hasChanges
    const saving = changed
    setIsSaving(true)
    try {
      const result = await window.api.saveSettings(file.id, unsaved(), mergeOutsideChanges)
      if (result.status === 'changed-outside') {
        setQuestion('outside')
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

  async function saveAndOpen() {
    if (await save()) await openFile()
  }

  async function openFile() {
    setQuestion(undefined)
    setIsOpening(true)
    try {
      const result = await window.api.openFile()
      if (result.status === 'cancelled') return
      if (result.status === 'opened') {
        setFile(result.file)
        clear()
        setFailure(undefined)
      } else {
        setFailure({
          title: `Can't open ${result.fileName}`,
          message: ERROR_MESSAGES[result.error]
        })
      }
    } catch {
      setFailure({ title: "Can't open the file", message: 'Something went wrong. Try again.' })
    } finally {
      setIsOpening(false)
    }
  }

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
          {canEdit && (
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
          <button
            type="button"
            onClick={() => (hasChanges ? setQuestion('discard') : void openFile())}
            disabled={isOpening}
          >
            Open…
          </button>
        </div>
      </header>
      {failure && (
        <div className="failure" role="alert">
          <strong>{failure.title}</strong>
          <span>{failure.message}</span>
        </div>
      )}
      {question === 'discard' && (
        <ConfirmDialog
          title="Save your changes?"
          message={`${file?.fileName ?? 'This file'} has changes that are not saved.`}
          choices={[
            { label: 'Save', onChoose: () => void saveAndOpen() },
            { label: 'Discard changes', onChoose: () => void openFile() },
            { label: 'Keep editing', onChoose: () => setQuestion(undefined) }
          ]}
        />
      )}
      {question === 'outside' && (
        <ConfirmDialog
          title="Another program changed these settings"
          message="You can add your changes to the new version. Where both changed the same setting, your value is kept."
          choices={[
            { label: 'Add my changes', onChoose: () => void save(true) },
            { label: 'Cancel', onChoose: () => setQuestion(undefined) }
          ]}
        />
      )}
      {file ? (
        <div className="workspace">
          {file.photo && <PhotoView key={file.id} file={file} photo={file.photo} />}
          <div className={file.photo ? 'content sidebar' : 'content'}>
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
                />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <section className="empty">
          <p>No file open</p>
          <p>Open an ARW or JPEG photo, or an .xmp sidecar, to see its Camera Raw settings.</p>
        </section>
      )}
    </main>
  )
}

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
