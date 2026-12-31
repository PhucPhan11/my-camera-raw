// Puts a shortcut to the built app on the Windows desktop. Run with `npm run shortcut`.
// It runs in Electron, which can write shortcuts and knows where the desktop is.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { app, shell } from 'electron'

/** The same as in `src/main/index.ts`, so that Windows connects the shortcut with the window. */
const APP_ID = 'PhucPhan11.MyCameraRaw'

function createShortcut() {
  if (process.platform !== 'win32') throw new Error('Shortcuts can only be made on Windows.')
  const root = resolve(import.meta.dirname, '..')
  if (!existsSync(join(root, 'out/main/index.js'))) {
    throw new Error('The app is not built yet. Run "npm run build" first.')
  }

  const path = join(app.getPath('desktop'), 'My Camera Raw.lnk')
  const args = `"${root}"`
  if (existsSync(path) && shell.readShortcutLink(path).args !== args) {
    throw new Error('The desktop has another shortcut named "My Camera Raw". Rename it first.')
  }
  const isWritten = shell.writeShortcutLink(path, 'create', {
    target: process.execPath,
    args,
    cwd: root,
    description: 'Edit photos',
    icon: join(root, 'resources', 'icon.ico'),
    iconIndex: 0,
    appUserModelId: APP_ID
  })
  if (!isWritten) throw new Error('Windows could not write the shortcut.')
  console.log('"My Camera Raw" is on your desktop. It starts the last build of this folder.')
}

// Not awaited here, because Electron only gets ready after this file has run.
app
  .whenReady()
  .then(createShortcut)
  .then(
    () => app.exit(0),
    (error) => {
      console.error(error.message)
      app.exit(1)
    }
  )
