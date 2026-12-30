import { useEffect, useMemo, useState } from 'react'
import type { AppInfo, OpenedFile, OpenError, SettingsState } from '../../shared/api'
import { buildPanels } from '../../shared/xmp/panels'
import { InfoPanel } from './components/InfoPanel'
import { PhotoView } from './components/PhotoView'
import { SettingsPanel } from './components/SettingsPanel'

const ERROR_MESSAGES: Record<OpenError, string> = {
  'invalid-xml': 'It is not valid XML. The file may be damaged or incomplete.',
  'no-camera-raw-settings': 'It has no Camera Raw settings.',
  'too-large': 'It is larger than 50 MB.',
  unreadable: 'It could not be read. Check that it still exists and that you have access to it.',
  'invalid-photo': 'It has no preview that can be shown. The file may be damaged or incomplete.',
  unsupported: 'Only ARW, JPEG and XMP files can be opened.'
}

type Failure = { title: string; message: string }

export function App() {
  const [info, setInfo] = useState<AppInfo>()
  const [file, setFile] = useState<OpenedFile>()
  const [failure, setFailure] = useState<Failure>()
  const [isOpening, setIsOpening] = useState(false)

  useEffect(() => {
    void window.api.getAppInfo().then(setInfo)
  }, [])

  async function openFile() {
    setIsOpening(true)
    try {
      const result = await window.api.openFile()
      if (result.status === 'cancelled') return
      if (result.status === 'opened') {
        setFile(result.file)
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
        <button type="button" onClick={() => void openFile()} disabled={isOpening}>
          Open…
        </button>
      </header>
      {failure && (
        <div className="failure" role="alert">
          <strong>{failure.title}</strong>
          <span>{failure.message}</span>
        </div>
      )}
      {file ? (
        <div className="workspace">
          {file.photo && <PhotoView key={file.id} file={file} photo={file.photo} />}
          <div className={file.photo ? 'content sidebar' : 'content'}>
            {file.photo && <InfoPanel fileName={file.fileName} photo={file.photo} />}
            <SettingsNotice state={file.settings} />
            <Panels state={file.settings} />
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

function SettingsNotice({ state }: { state: SettingsState }) {
  if (state.status === 'found') return null
  return (
    <p className="notice" role="status">
      {state.status === 'none'
        ? 'This photo has no Camera Raw settings yet.'
        : `Can't read the settings in ${state.fileName}. ${ERROR_MESSAGES[state.error]}`}
    </p>
  )
}

function Panels({ state }: { state: SettingsState }) {
  const panels = useMemo(
    () => (state.status === 'found' ? buildPanels(state.settings) : []),
    [state]
  )
  return (
    <div className="panels">
      {panels.map((panel) => (
        <SettingsPanel key={panel.title} panel={panel} />
      ))}
    </div>
  )
}
