import type { PhotoInfo } from './photo/info'
import type { Orientation } from './photo/orientation'
import type { PixelSize } from './photo/read'
import type { Setting } from './xmp/values'

/** API that the preload script exposes to the renderer as `window.api`. */
export interface Api {
  getAppInfo(): Promise<AppInfo>
  /** Asks the user for a photo or an XMP file and opens it. The page never sees its path. */
  openFile(): Promise<OpenResult>
  /** The JPEG to show for an open photo, by the ID from `openFile`. */
  getPreview(id: string): Promise<Uint8Array>
}

export interface AppInfo {
  name: string
  version: string
}

export type SettingsError = 'invalid-xml' | 'too-large' | 'unreadable'

export type OpenError = SettingsError | 'invalid-photo' | 'no-camera-raw-settings' | 'unsupported'

export type SettingsState =
  | { status: 'found'; fileName: string; settings: Setting[] }
  | { status: 'none' }
  | { status: 'error'; fileName: string; error: SettingsError }

export interface OpenedPhoto {
  orientation: Orientation
  /** Size of the preview, as stored. */
  size: PixelSize
  fileSize: number
  info: PhotoInfo
}

export interface OpenedFile {
  id: string
  fileName: string
  /** `xmp` is a sidecar that was opened by itself, without a photo. */
  kind: 'raw' | 'jpeg' | 'xmp'
  /** Missing if a sidecar was opened by itself. */
  photo?: OpenedPhoto
  settings: SettingsState
}

export type OpenResult =
  | { status: 'cancelled' }
  | { status: 'opened'; file: OpenedFile }
  | { status: 'error'; fileName: string; error: OpenError }

export const IPC = {
  getAppInfo: 'app:get-info',
  openFile: 'file:open',
  getPreview: 'photo:get-preview'
} as const
