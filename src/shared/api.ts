/** API that the preload script exposes to the renderer as `window.api`. */
export interface Api {
  getAppInfo(): Promise<AppInfo>
}

export interface AppInfo {
  name: string
  version: string
}

export const IPC = {
  getAppInfo: 'app:get-info'
} as const
