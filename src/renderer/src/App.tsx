import { useEffect, useMemo, useState } from 'react'
import type { AppInfo, OpenXmpError, OpenXmpResult } from '../../shared/api'
import { buildPanels } from '../../shared/xmp/panels'
import { SettingsPanel } from './components/SettingsPanel'

const ERROR_MESSAGES: Record<OpenXmpError, string> = {
  'invalid-xml': 'It is not valid XML. The file may be damaged or incomplete.',
  'no-camera-raw-settings': 'It has no Camera Raw settings.',
  'too-large': 'It is larger than 50 MB.',
  unreadable: 'It could not be read. Check that it still exists and that you have access to it.'
}

type OpenedFile = Extract<OpenXmpResult, { status: 'opened' }>
type Failure = { title: string; message: string }

export function App() {
  const [info, setInfo] = useState<AppInfo>()
  const [file, setFile] = useState<OpenedFile>()
  const [failure, setFailure] = useState<Failure>()
  const [isOpening, setIsOpening] = useState(false)
  const panels = useMemo(() => file && buildPanels(file.settings), [file])

  useEffect(() => {
    void window.api.getAppInfo().then(setInfo)
  }, [])

  async function openFile() {
    setIsOpening(true)
    try {
      const result = await window.api.openXmp()
      if (result.status === 'cancelled') return
      if (result.status === 'opened') {
        setFile(result)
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
          Open XMP…
        </button>
      </header>
      {failure && (
        <div className="failure" role="alert">
          <strong>{failure.title}</strong>
          <span>{failure.message}</span>
        </div>
      )}
      {panels ? (
        <div className="content">
          <div className="panels">
            {panels.map((panel) => (
              <SettingsPanel key={panel.title} panel={panel} />
            ))}
          </div>
        </div>
      ) : (
        <section className="empty">
          <p>No file open</p>
          <p>Open an .xmp sidecar to see its Camera Raw settings.</p>
        </section>
      )}
    </main>
  )
}
