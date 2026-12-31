import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type Api } from '../shared/api'

const api: Api = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openFile: () => ipcRenderer.invoke(IPC.openFile),
  openFolder: () => ipcRenderer.invoke(IPC.openFolder),
  openPhoto: (id) => ipcRenderer.invoke(IPC.openPhoto, id),
  getSummaries: (ids) => ipcRenderer.invoke(IPC.getSummaries, ids),
  ratePhotos: (ids, change) => ipcRenderer.invoke(IPC.ratePhotos, ids, change),
  getLabels: () => ipcRenderer.invoke(IPC.getLabels),
  setLabels: (labels) => ipcRenderer.invoke(IPC.setLabels, labels),
  getThumbnail: (id) => ipcRenderer.invoke(IPC.getThumbnail, id),
  getPreview: (id) => ipcRenderer.invoke(IPC.getPreview, id),
  getRaw: (id) => ipcRenderer.invoke(IPC.getRaw, id),
  getWatermark: () => ipcRenderer.invoke(IPC.getWatermark),
  setWatermark: (watermark) => ipcRenderer.invoke(IPC.setWatermark, watermark),
  getLogos: () => ipcRenderer.invoke(IPC.getLogos),
  getLogo: (id) => ipcRenderer.invoke(IPC.getLogo, id),
  addLogo: () => ipcRenderer.invoke(IPC.addLogo),
  removeLogo: (id) => ipcRenderer.invoke(IPC.removeLogo, id),
  chooseExportFolder: () => ipcRenderer.invoke(IPC.chooseExportFolder),
  getExportName: (photoId, options, place) =>
    ipcRenderer.invoke(IPC.getExportName, photoId, options, place),
  exportPhoto: (folderId, photoId, picture, options, place) =>
    ipcRenderer.invoke(IPC.exportPhoto, folderId, photoId, picture, options, place),
  saveSettings: (id, changes, mergeOutsideChanges) =>
    ipcRenderer.invoke(IPC.saveSettings, id, changes, mergeOutsideChanges)
}

contextBridge.exposeInMainWorld('api', api)
