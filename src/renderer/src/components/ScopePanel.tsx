import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { Develop } from '../../../shared/color/develop'
import {
  CHANNELS,
  clippedChannels,
  countColors,
  countPlaces,
  histogramPath,
  histogramTop,
  paintPlaces,
  regionAt,
  regionStart,
  scopePlace,
  type Channel,
  type Region
} from '../../../shared/color/scope'
import { formatNumber } from '../../../shared/edit/numbers'
import type { PanelRow } from '../../../shared/xmp/panels'
import type { Warnings } from '../render/renderer'
import type { DecodedPhoto } from '../render/useRendering'
import type { EditActions } from '../useEdits'

/** Often enough to follow a drag, without slowing it down. */
const MEASURE_EVERY_MS = 60

type Chart = 'histogram' | 'vectorscope'

interface Props {
  /** Missing until the photo is decoded. */
  photo?: DecodedPhoto
  develop?: Develop
  warnings: Warnings
  onWarnings: (warnings: Warnings) => void
  /** The settings that can be dragged, by name. */
  rows: ReadonlyMap<string, PanelRow>
  /** Missing if the settings cannot be changed. */
  actions?: EditActions
}

/** Charts of the colors in the edited photo. */
export function ScopePanel({ photo, develop, ...props }: Props) {
  const [chart, setChart] = useState<Chart>('histogram')
  const [isRedRight, setIsRedRight] = useState(false)
  const [hint, setHint] = useState<string>()
  const pixels = usePixels(photo, develop)

  return (
    <section className="scope" aria-label="Color charts">
      <div className="scope-tools">
        {(['histogram', 'vectorscope'] as const).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={chart === name}
            onClick={() => setChart(name)}
          >
            {name === 'histogram' ? 'Histogram' : 'Vectorscope'}
          </button>
        ))}
        {chart === 'histogram' ? (
          <span className="scope-hint">{hint}</span>
        ) : (
          <label>
            <input
              type="checkbox"
              checked={isRedRight}
              onChange={(event) => setIsRedRight(event.target.checked)}
            />
            Red at 3 o&apos;clock
          </label>
        )}
      </div>
      {chart === 'histogram' ? (
        <HistogramChart {...props} pixels={pixels} onHint={setHint} />
      ) : (
        <Vectorscope pixels={pixels} isRedRight={isRedRight} />
      )}
    </section>
  )
}

/** The colors of the edited photo, soon after each change. */
function usePixels(photo?: DecodedPhoto, develop?: Develop): Uint8Array | undefined {
  const [pixels, setPixels] = useState<Uint8Array>()
  const last = useRef(0)

  useEffect(() => {
    if (!photo || !develop) return
    const wait = Math.max(0, last.current + MEASURE_EVERY_MS - performance.now())
    const timer = setTimeout(() => {
      last.current = performance.now()
      setPixels(photo.measure(develop))
    }, wait)
    return () => clearTimeout(timer)
  }, [photo, develop])

  return photo && pixels
}

function HistogramChart({
  pixels,
  warnings,
  onWarnings,
  rows,
  actions,
  onHint
}: Omit<Props, 'photo' | 'develop'> & {
  pixels?: Uint8Array
  onHint: (hint: string | undefined) => void
}) {
  const histogram = pixels && countColors(pixels)
  const top = histogram ? histogramTop(histogram) : 1
  const [region, setRegion] = useState<Region>()
  /** The exact value, because the setting itself is rounded. */
  const drag = useRef<{ region: Region; x: number; value: number }>(undefined)

  const valueOf = ({ name }: Region): number => {
    const value = rows.get(name)?.setting?.value
    return value?.kind === 'number' ? value.number : 0
  }
  const show = (next: Region | undefined, text?: string) => {
    setRegion(next)
    onHint(next && `${next.label} ${text ?? rows.get(next.name)?.setting?.raw ?? 0}`)
  }
  const regionOf = (event: PointerEvent<HTMLDivElement>): Region => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    return regionAt((event.clientX - left) / width)
  }

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const region = regionOf(event)
    drag.current = { region, x: event.clientX, value: valueOf(region) }
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return show(regionOf(event))
    const { region, x, value } = drag.current
    const range = rows.get(region.name)?.range
    if (!actions || !range || event.clientX === x) return
    // The whole width is about the whole range. With Shift, it is a tenth of it.
    const { width } = event.currentTarget.getBoundingClientRect()
    const rate = ((range.max - range.min) / width) * (event.shiftKey ? 0.1 : 1)
    const next = Math.min(range.max, Math.max(range.min, value + (event.clientX - x) * rate))
    drag.current = { region, x: event.clientX, value: next }
    const text = formatNumber(next, range)
    actions.set(region.name, text)
    show(region, text)
  }
  const endDrag = () => {
    drag.current = undefined
  }

  return (
    <div className="scope-chart">
      <svg viewBox="0 0 255 100" preserveAspectRatio="none" role="img" aria-label="Histogram">
        {region && <RegionShape region={region} />}
        {histogram &&
          CHANNELS.map((channel) => (
            <path
              key={channel}
              className={`histogram-${channel}`}
              d={histogramPath(histogram[channel], top)}
            />
          ))}
      </svg>
      {actions && histogram && (
        <div
          className="scope-drag"
          title="Drag to change the marked setting. Hold Shift for small steps, double-click to reset."
          onPointerDown={startDrag}
          onPointerMove={move}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => drag.current || show(undefined)}
          onDoubleClick={() => region && actions.reset(region.name)}
        />
      )}
      {(['dark', 'bright'] as const).map((end) => (
        <ClippingButton
          key={end}
          end={end}
          channels={histogram ? clippedChannels(histogram, end) : []}
          isOn={warnings[end]}
          onToggle={() => onWarnings({ ...warnings, [end]: !warnings[end] })}
        />
      ))}
    </div>
  )
}

function RegionShape({ region }: { region: Region }) {
  const from = regionStart(region)
  return (
    <rect className="scope-region" x={from * 255} width={(region.to - from) * 255} height="100" />
  )
}

/** A triangle in a corner of the histogram. It lights up in the colors that are clipped. */
function ClippingButton({
  end,
  channels,
  isOn,
  onToggle
}: {
  end: keyof Warnings
  channels: Channel[]
  isOn: boolean
  onToggle: () => void
}) {
  const color = CHANNELS.map((channel) => (channels.includes(channel) ? 255 : 70)).join(' ')
  const name = end === 'dark' ? 'shadows' : 'highlights'
  const state = channels.length > 0 ? `clipped in ${channels.join(', ')}` : 'not clipped'
  return (
    <button
      type="button"
      className={`clipping clipping-${end}`}
      aria-label={`Mark clipped ${name}`}
      aria-pressed={isOn}
      title={`${end === 'dark' ? 'Shadows' : 'Highlights'}: ${state}. Click to mark these places in the photo.`}
      onClick={onToggle}
    >
      <svg viewBox="0 0 10 10" aria-hidden="true">
        <path d="M5 2L9 8H1Z" fill={channels.length > 0 ? `rgb(${color})` : '#555'} />
      </svg>
    </button>
  )
}

const SCOPE_PIXELS = 256

/** The colors that a vectorscope usually marks, at 75% of their strength. */
const MARKS = [
  { label: 'R', color: [191, 0, 0] },
  { label: 'Y', color: [191, 191, 0] },
  { label: 'G', color: [0, 191, 0] },
  { label: 'C', color: [0, 191, 191] },
  { label: 'B', color: [0, 0, 191] },
  { label: 'M', color: [191, 0, 191] }
] as const

function Vectorscope({ pixels, isRedRight }: { pixels?: Uint8Array; isRedRight: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || !pixels) return
    const counts = countPlaces(pixels, SCOPE_PIXELS, isRedRight)
    const image = paintPlaces(counts, SCOPE_PIXELS, isRedRight)
    context.putImageData(new ImageData(image, SCOPE_PIXELS), 0, 0)
  }, [pixels, isRedRight])

  return (
    <div className="scope-chart">
      <div className="vectorscope" role="img" aria-label="Vectorscope">
        <svg viewBox="-1.05 -1.05 2.1 2.1">
          <circle className="scope-line" r="1" />
          <circle className="scope-line" r="0.5" />
          <path className="scope-line" d="M-1 0H1M0 -1V1" />
          {MARKS.map(({ label, color }) => {
            const [x, y] = scopePlace(color, isRedRight)
            return (
              <text key={label} className="scope-mark" x={x} y={-y}>
                {label}
              </text>
            )
          })}
        </svg>
        <canvas ref={canvas} width={SCOPE_PIXELS} height={SCOPE_PIXELS} />
      </div>
    </div>
  )
}
