import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type Api } from '../shared/api'

const api: Api = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openFile: () => ipcRenderer.invoke(IPC.openFile),
  getPreview: (id) => ipcRenderer.invoke(IPC.getPreview, id),
  saveSettings: (id, changes, mergeOutsideChanges) =>
    ipcRenderer.invoke(IPC.saveSettings, id, changes, mergeOutsideChanges)
}

contextBridge.exposeInMainWorld('api', api)
