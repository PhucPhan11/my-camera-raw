import type { XmpError } from './xmp/parse'
import type { Setting } from './xmp/values'

/** API that the preload script exposes to the renderer as `window.api`. */
export interface Api {
  getAppInfo(): Promise<AppInfo>
  /** Asks the user for an XMP file and reads it. The page cannot choose the path itself. */
  openXmp(): Promise<OpenXmpResult>
}

export interface AppInfo {
  name: string
  version: string
}

export type OpenXmpError = XmpError | 'too-large' | 'unreadable'

export type OpenXmpResult =
  | { status: 'cancelled' }
  | { status: 'opened'; fileName: string; settings: Setting[] }
  | { status: 'error'; fileName: string; error: OpenXmpError }

export const IPC = {
  getAppInfo: 'app:get-info',
  openXmp: 'xmp:open'
} as const
