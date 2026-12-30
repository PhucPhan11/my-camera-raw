import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type Api } from '../shared/api'

const api: Api = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openFile: () => ipcRenderer.invoke(IPC.openFile),
  getPreview: (id) => ipcRenderer.invoke(IPC.getPreview, id)
}

contextBridge.exposeInMainWorld('api', api)
