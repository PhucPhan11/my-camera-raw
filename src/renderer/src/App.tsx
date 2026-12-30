import { useEffect, useMemo, useState } from 'react'
import type { AppInfo, OpenedFile, OpenError } from '../../shared/api'
import { buildPanels } from '../../shared/xmp/panels'
import type { Setting } from '../../shared/xmp/values'
import { DiscardDialog } from './components/DiscardDialog'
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

const NO_SETTINGS: Setting[] = []

type Failure = { title: string; message: string }

export function App() {
  const [info, setInfo] = useState<AppInfo>()
  const [file, setFile] = useState<OpenedFile>()
  const [failure, setFailure] = useState<Failure>()
  const [isOpening, setIsOpening] = useState(false)

  const [isAsking, setIsAsking] = useState(false)

  const settings = file?.settings.status === 'found' ? file.settings.settings : NO_SETTINGS
  const canEdit = file !== undefined && isEditable(file)
  const { actions, current, changed, edits, hasChanges, canUndo, canRedo, undo, redo, clear } =
    useEdits(settings)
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

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isTyping = event.target instanceof HTMLElement && 'draft' in event.target.dataset
      if (!(event.ctrlKey || event.metaKey) || event.altKey || isTyping || isAsking) return
      const key = event.key.toLowerCase()
      if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
      else if (key === 'z') undo()
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isAsking, undo, redo])

  async function openFile() {
    setIsAsking(false)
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
        {hasChanges && <span className="edited">Not saved</span>}
        <div className="toolbar-buttons">
          {canEdit && (
            <>
              <button type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
                Undo
              </button>
              <button type="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
                Redo
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => (hasChanges ? setIsAsking(true) : void openFile())}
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
      {isAsking && (
        <DiscardDialog onDiscard={() => void openFile()} onCancel={() => setIsAsking(false)} />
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
