import { join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
  type IpcMainInvokeEvent,
  type OpenDialogOptions
} from 'electron'
import iconIco from '../../resources/icon.ico?asset'
import iconPng from '../../resources/icon.png?asset'
import {
  IPC,
  type AddLogoResult,
  type AppInfo,
  type ExportFolderResult,
  type ExportResult,
  type OpenFolderResult,
  type OpenResult,
  type SaveResult
} from '../shared/api'
import { isSettingChanges } from '../shared/edit/validate'
import { LOGO_EXTENSIONS } from '../shared/export/logo'
import { isLabelList } from '../shared/library/labels'
import { isRatingChange } from '../shared/library/rating'
import { settingChanges } from '../shared/xmp/write'
import { checkOptions, checkPicture, checkPlace, ExportFolder, exportName } from './export'
import { readLabels, writeLabels } from './labels'
import { Logos } from './logos'
import logoHt from './logos/Logo HT.png?asset'
import { PHOTO_EXTENSIONS, Photos } from './photos'
import { readWatermark, writeWatermark } from './watermark'

const photos = new Photos()

// Drawing the page with the graphics card took 1.4 GB of its memory after scrolling through 500
// thumbnails, instead of 0.2 GB. See docs/decisions/folders.md before changing this.
app.commandLine.appendSwitch('disable-gpu-rasterization')

// Windows groups windows and shortcuts by this ID. `scripts/shortcut.mjs` uses the same one.
app.setAppUserModelId('PhucPhan11.MyCameraRaw')

const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL']

/**
 * The app never needs the network. The page cannot use it because of its Content Security Policy,
 * but that does not cover the worker that decodes photos, and photos are untrusted.
 */
function blockNetwork(): void {
  const urls = ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*']
  session.defaultSession.webRequest.onBeforeRequest({ urls }, (_details, respond) =>
    respond({ cancel: true })
  )
}

function createWindow(): void {
  const window = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    icon: process.platform === 'win32' ? iconIco : iconPng,
    backgroundColor: '#1e1e1e',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false
    }
  })

  // The page has changes that are not saved. Preventing this event closes the window anyway.
  window.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      message: 'Discard your changes?',
      detail: 'This file has changes that are not saved.',
      buttons: ['Discard changes', 'Keep editing'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    })
    if (choice === 0) event.preventDefault()
  })

  window.once('ready-to-show', () => window.show())

  if (devServerUrl) {
    void window.loadURL(devServerUrl)
  } else {
    void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }
}

// The app only ever shows its own page: block navigation and new windows.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
})

ipcMain.handle(IPC.getAppInfo, (): AppInfo => ({
  name: 'My Camera Raw',
  version: app.getVersion()
}))

ipcMain.handle(IPC.openFile, async (event): Promise<OpenResult> => {
  const options: OpenDialogOptions = {
    title: 'Open a photo or XMP file',
    properties: ['openFile'],
    filters: [
      { name: 'Photos and XMP sidecars', extensions: [...PHOTO_EXTENSIONS, 'xmp'] },
      { name: 'Photos', extensions: PHOTO_EXTENSIONS },
      { name: 'XMP sidecars', extensions: ['xmp'] }
    ]
  }
  const path = await choosePath(event, options)
  return path === undefined ? { status: 'cancelled' } : photos.open(path)
})

ipcMain.handle(IPC.openFolder, async (event): Promise<OpenFolderResult> => {
  const path = await choosePath(event, { title: 'Open a folder', properties: ['openDirectory'] })
  return path === undefined ? { status: 'cancelled' } : photos.openFolder(path)
})

/** Shows a system dialog. Paths stay in this process. */
async function choosePath(
  event: IpcMainInvokeEvent,
  options: OpenDialogOptions
): Promise<string | undefined> {
  const window = BrowserWindow.fromWebContents(event.sender)
  const { canceled, filePaths } = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options)
  return canceled ? undefined : filePaths[0]
}

ipcMain.handle(IPC.openPhoto, (_event, id: string) => photos.openById(id))

ipcMain.handle(IPC.getSummaries, (_event, ids: unknown) => photos.summaries(toIds(ids)))

ipcMain.handle(IPC.ratePhotos, (_event, ids: unknown, change: unknown) => {
  if (!isRatingChange(change)) throw new Error('Not a rating')
  return photos.rate(toIds(ids), change)
})

const labelsPath = () => join(app.getPath('userData'), 'labels.json')

ipcMain.handle(IPC.getLabels, () => readLabels(labelsPath()))

ipcMain.handle(IPC.setLabels, (_event, labels: unknown) => {
  if (!isLabelList(labels)) throw new Error('Not a list of labels')
  return writeLabels(labelsPath(), labels)
})

function toIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) throw new Error('Not a list of IDs')
  return ids as string[]
}

ipcMain.handle(IPC.getThumbnail, (_event, id: string) => photos.thumbnail(id))

ipcMain.handle(IPC.getPreview, (_event, id: string) => photos.preview(id))

ipcMain.handle(IPC.getRaw, (_event, id: string) => photos.raw(id))

const watermarkPath = () => join(app.getPath('userData'), 'watermark.json')

ipcMain.handle(IPC.getWatermark, () => readWatermark(watermarkPath()))

ipcMain.handle(IPC.setWatermark, (_event, watermark: unknown) =>
  writeWatermark(watermarkPath(), watermark)
)

const logos = () =>
  new Logos(join(app.getPath('userData'), 'logos'), [{ name: 'Logo HT', path: logoHt }], (path) =>
    shell.trashItem(path)
  )

ipcMain.handle(IPC.getLogos, () => logos().list())

ipcMain.handle(IPC.getLogo, (_event, id: string) => logos().read(id))

ipcMain.handle(IPC.addLogo, async (event): Promise<AddLogoResult> => {
  const path = await choosePath(event, {
    title: 'Choose a logo',
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: LOGO_EXTENSIONS }]
  })
  return path === undefined ? { status: 'cancelled' } : logos().add(path)
})

ipcMain.handle(IPC.removeLogo, async (_event, id: string) => {
  await logos().remove(id)
  return logos().list()
})

/** Only the folder that was chosen last can be written to. */
let exportFolder: ExportFolder | undefined

ipcMain.handle(IPC.chooseExportFolder, async (event): Promise<ExportFolderResult> => {
  const path = await choosePath(event, {
    title: 'Export to a folder',
    buttonLabel: 'Export here',
    properties: ['openDirectory', 'createDirectory']
  })
  if (path === undefined) return { status: 'cancelled' }
  exportFolder = new ExportFolder(path)
  return { status: 'chosen', id: exportFolder.id, folderName: exportFolder.name }
})

ipcMain.handle(
  IPC.getExportName,
  async (_event, photoId: string, options: unknown, place: unknown): Promise<string> =>
    exportName(await photos.exportSource(photoId), checkOptions(options), checkPlace(place))
)

ipcMain.handle(
  IPC.exportPhoto,
  async (
    _event,
    folderId: string,
    photoId: string,
    picture: unknown,
    options: unknown,
    place: unknown
  ): Promise<ExportResult> => {
    if (!exportFolder || exportFolder.id !== folderId) throw new Error('No folder to export to')
    const folder = exportFolder
    const checked = checkOptions(options)
    return folder.save(
      await photos.exportSource(photoId),
      checkPicture(picture, checked),
      checked,
      checkPlace(place),
      (path) => photos.isOpen(path)
    )
  }
)

ipcMain.handle(
  IPC.saveSettings,
  (_event, id: string, changes: unknown, mergeOutsideChanges: unknown): Promise<SaveResult> => {
    if (!isSettingChanges(changes)) throw new Error('These settings cannot be changed')
    return photos.save(id, settingChanges(changes), mergeOutsideChanges === true)
  }
)

void app.whenReady().then(() => {
  if (!devServerUrl) blockNetwork()
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
