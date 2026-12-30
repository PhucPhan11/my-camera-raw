import type { PhotoInfo } from './photo/info'
import type { Label } from './library/labels'
import type { RatingChange } from './library/rating'
import type { Orientation } from './photo/orientation'
import type { PixelSize } from './photo/read'
import type { Crop } from './photo/sensor'
import type { Logo, LogoProblem } from './export/logo'
import type { ExportOptions } from './export/options'
import type { Watermark } from './export/watermark'
import type { SettingChanges } from './edit/validate'
import type { Setting } from './xmp/values'

/** API that the preload script exposes to the renderer as `window.api`. */
export interface Api {
  getAppInfo(): Promise<AppInfo>
  /** Asks the user for a photo or an XMP file and opens it. The page never sees its path. */
  openFile(): Promise<OpenResult>
  /** Asks the user for a folder and lists its photos. The page never sees its path. */
  openFolder(): Promise<OpenFolderResult>
  /** Opens a photo of the open folder, by its ID. */
  openPhoto(id: string): Promise<OpenResult>
  /** What is needed to sort and filter photos of the open folder. Ask for a few at a time. */
  getSummaries(ids: readonly string[]): Promise<PhotoSummary[]>
  /** Saves a rating or a label for photos of the open folder. Every photo has its own result. */
  ratePhotos(ids: readonly string[], change: RatingChange): Promise<RatingResult[]>
  /** The color labels to choose from. They are a setting of this app. */
  getLabels(): Promise<Label[]>
  setLabels(labels: readonly Label[]): Promise<void>
  /** A JPEG to make a thumbnail from. It can be much larger than a thumbnail. */
  getThumbnail(id: string): Promise<{ jpeg: Uint8Array; orientation: Orientation }>
  /** The JPEG to show for an open photo, by the ID from `openFile`. */
  getPreview(id: string): Promise<Uint8Array>
  /** An open RAW photo, to be decoded. Rejects if a part of the sensor data is missing. */
  getRaw(id: string): Promise<RawFile>
  /** The watermark for exports. It is a setting of this app. */
  getWatermark(): Promise<Watermark>
  setWatermark(watermark: Watermark): Promise<void>
  /** The logos to choose from: those that come with the app, then those that the user added. */
  getLogos(): Promise<Logo[]>
  /** The picture file of a logo. */
  getLogo(id: string): Promise<Uint8Array>
  /** Asks the user for a picture and copies it, so that it does not matter if it is moved. */
  addLogo(): Promise<AddLogoResult>
  /** Moves the copy of a logo to the recycle bin, and returns the other logos. */
  removeLogo(id: string): Promise<Logo[]>
  /** Asks for a folder to export to. The page only gets an ID for it. */
  chooseExportFolder(): Promise<ExportFolderResult>
  /** The name that an exported photo gets if there is no such file yet. */
  getExportName(photoId: string, options: ExportOptions, place: ExportPlace): Promise<string>
  /**
   * Writes an exported picture to the chosen folder. The main process adds the metadata, and
   * makes the file name.
   */
  exportPhoto(
    folderId: string,
    photoId: string,
    picture: ExportedPicture,
    options: ExportOptions,
    place: ExportPlace
  ): Promise<ExportResult>
  /**
   * Saves settings in the open file, or in the sidecar of the open photo. If another program
   * changed the file, nothing is saved unless `mergeOutsideChanges` is set.
   */
  saveSettings(
    id: string,
    changes: SettingChanges,
    mergeOutsideChanges: boolean
  ): Promise<SaveResult>
}

export interface RawFile {
  bytes: Uint8Array
  /** Missing if the file does not say which part of the sensor data to show. */
  crop?: Crop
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

/** A photo in the open folder. Its other data is read later. */
export interface ListedPhoto {
  id: string
  fileName: string
}

export interface PhotoSummary {
  id: string
  /** Stars from 0 to 5, or -1 for a rejected photo. Missing if the photo is not rated. */
  rating?: number
  /** The name of the color label. */
  label?: string
  /** Local time where the photo was taken: `2026-12-27 14:23:17`. */
  capturedAt?: string
}

export interface RatingResult {
  /** The photo as it is now. */
  summary: PhotoSummary
  /** `jpeg`: ratings of JPEG photos are inside the photo, which the app never writes to. */
  error?: SaveError | 'changed-outside' | 'jpeg'
}

export type OpenFolderResult =
  | { status: 'cancelled' }
  | { status: 'opened'; folderName: string; photos: ListedPhoto[] }
  | { status: 'error'; folderName: string; error: 'no-photos' | 'unreadable' }

export type AddLogoResult =
  | { status: 'cancelled' }
  /** `id` is an older logo if it is the same picture. */
  | { status: 'added'; id: string; logos: Logo[] }
  | { status: 'failed'; error: LogoProblem | 'unreadable' | 'unwritable' }

export type ExportFolderResult =
  { status: 'cancelled' } | { status: 'chosen'; id: string; folderName: string }

/** Which of the exported photos this is. Photos that are left out do not count. */
export interface ExportPlace {
  /** From 0. */
  index: number
  count: number
}

export interface ExportedPicture {
  /** A JPEG, or for TIFF the pixels: red, green and blue with 16 bits each, little-endian. */
  bytes: Uint8Array
  width: number
  height: number
}

export type ExportResult =
  | { status: 'saved'; fileName: string }
  /** There is a file with this name, and the user chose to keep it. */
  | { status: 'skipped' }
  | { status: 'failed'; error: 'unreadable' | 'unwritable' | 'disk-full' }

export type SaveError =
  /** The file was moved or deleted since it was opened. */
  | 'missing'
  | 'unreadable'
  /** Saving could damage something else in the file, so it was not done. */
  | 'unsafe'
  | 'unwritable'

export type SaveResult =
  | {
      status: 'saved'
      /** The settings that the file has now. */
      settings: SettingsState
    }
  | { status: 'changed-outside' }
  | { status: 'failed'; error: SaveError }

export const IPC = {
  getAppInfo: 'app:get-info',
  openFile: 'file:open',
  openFolder: 'folder:open',
  openPhoto: 'photo:open',
  getSummaries: 'photo:get-summaries',
  getThumbnail: 'photo:get-thumbnail',
  ratePhotos: 'photo:rate',
  getLabels: 'labels:get',
  setLabels: 'labels:set',
  getPreview: 'photo:get-preview',
  getRaw: 'photo:get-raw',
  getWatermark: 'watermark:get',
  setWatermark: 'watermark:set',
  getLogos: 'logo:list',
  getLogo: 'logo:get',
  addLogo: 'logo:add',
  removeLogo: 'logo:remove',
  chooseExportFolder: 'export:choose-folder',
  getExportName: 'export:get-name',
  exportPhoto: 'export:photo',
  saveSettings: 'file:save-settings'
} as const
