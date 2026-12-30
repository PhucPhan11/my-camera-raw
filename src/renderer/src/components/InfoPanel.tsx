import type { OpenedPhoto } from '../../../shared/api'
import {
  formatAperture,
  formatExposureTime,
  formatFileSize,
  formatFocalLength
} from '../../../shared/photo/format'
import { swapsSides } from '../../../shared/photo/orientation'

/** Formats a value if the photo has it. */
function show<T>(value: T | undefined, format: (value: T) => string): string | undefined {
  return value === undefined ? undefined : format(value)
}

export function InfoPanel({ fileName, photo }: { fileName: string; photo: OpenedPhoto }) {
  const { info, orientation, fileSize } = photo
  const rows: [label: string, value: string | undefined][] = [
    ['File', fileName],
    ['File size', formatFileSize(fileSize)],
    [
      'Dimensions',
      show(info.size, ({ width, height }) =>
        swapsSides(orientation) ? `${height} × ${width}` : `${width} × ${height}`
      )
    ],
    ['Camera', info.camera],
    ['Lens', info.lens],
    ['Focal length', show(info.focalLength, formatFocalLength)],
    ['Aperture', show(info.aperture, formatAperture)],
    ['Shutter speed', show(info.exposureTime, formatExposureTime)],
    ['ISO', show(info.iso, String)],
    ['Captured', info.capturedAt],
    ['Caption', info.caption],
    ['Copyright', info.copyright]
  ]

  return (
    <details className="panel" open>
      <summary>
        <h2>Photo Info</h2>
      </summary>
      <div className="group">
        <dl>
          {rows.map(([label, value]) => (
            <div key={label} className="row" data-info={label}>
              <dt>{label}</dt>
              <dd>{value ?? <span className="not-set">Not available</span>}</dd>
            </div>
          ))}
        </dl>
        {info.hasLocation && (
          <p className="warning" role="note">
            This photo contains the place where it was taken (GPS). Anyone who gets the file can see
            it.
          </p>
        )}
      </div>
    </details>
  )
}
