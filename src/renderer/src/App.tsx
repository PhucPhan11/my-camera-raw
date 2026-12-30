import { useEffect, useState } from 'react'
import type { AppInfo } from '../../shared/api'

export function App() {
  const [info, setInfo] = useState<AppInfo>()

  useEffect(() => {
    void window.api.getAppInfo().then(setInfo)
  }, [])

  return (
    <main className="app">
      <header className="toolbar">
        <h1>My Camera Raw</h1>
        {info && <span className="version">v{info.version}</span>}
      </header>
      <section className="empty">
        <p>No file open</p>
      </section>
    </main>
  )
}
