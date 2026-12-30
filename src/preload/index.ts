import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type Api } from '../shared/api'

const api: Api = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openXmp: () => ipcRenderer.invoke(IPC.openXmp)
}

contextBridge.exposeInMainWorld('api', api)
