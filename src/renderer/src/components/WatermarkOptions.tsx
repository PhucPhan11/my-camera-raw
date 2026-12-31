import { useId, type CSSProperties, type ReactNode } from 'react'
import {
  ANCHORS,
  LOGO_SIZE,
  MARGIN,
  MAX_TEXT_LENGTH,
  OPACITY,
  TEXT_SIZE,
  type MarkOptions,
  type Watermark
} from '../../../shared/export/watermark'
import type { useLogos } from '../useWatermark'

/** Chooses what is drawn on exported pictures: a logo, a text, or both. */
export function WatermarkOptions({
  watermark: { logo, text },
  onWatermark,
  logos
}: {
  watermark: Watermark
  onWatermark: (watermark: Watermark) => void
  logos: ReturnType<typeof useLogos>
}) {
  const changeLogo = (part: Partial<Watermark['logo']>) =>
    onWatermark({ logo: { ...logo, ...part }, text })
  const changeText = (part: Partial<Watermark['text']>) =>
    onWatermark({ logo, text: { ...text, ...part } })
  const chosen = logos.logos.find(({ id }) => id === logo.id)

  return (
    <>
      <Mark name="Logo" options={logo} sizes={LOGO_SIZE} step={1} onChange={changeLogo}>
        <select
          aria-label="Logo picture"
          value={chosen?.id ?? ''}
          onChange={(event) => logos.choose(event.target.value)}
        >
          {!chosen && (
            <option value="" disabled>
              No logo chosen
            </option>
          )}
          {logos.logos.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void logos.add()}>
          Choose logo…
        </button>
        {chosen && !chosen.isBuiltIn && (
          <button
            type="button"
            title="Moves the copy in this app to the recycle bin"
            onClick={() => void logos.remove(chosen.id)}
          >
            Remove
          </button>
        )}
      </Mark>
      {logo.isOn && logos.error && <p role="alert">{logos.error}</p>}
      <Mark name="Text" options={text} sizes={TEXT_SIZE} step={0.1} onChange={changeText}>
        <input
          type="text"
          aria-label="Text of the watermark"
          placeholder="© Your name"
          maxLength={MAX_TEXT_LENGTH}
          value={text.value}
          // Pasted text can contain tabs, which cannot be drawn.
          onChange={(event) => changeText({ value: event.target.value.replace(/\p{Cc}/gu, ' ') })}
        />
        <input
          type="color"
          aria-label="Color of the text"
          value={text.color}
          onChange={(event) => changeText({ color: event.target.value })}
        />
      </Mark>
    </>
  )
}

function Mark({
  name,
  options,
  sizes,
  step,
  onChange,
  children
}: {
  name: 'Logo' | 'Text'
  options: MarkOptions
  sizes: typeof LOGO_SIZE
  step: number
  onChange: (part: Partial<MarkOptions>) => void
  /** What to draw. */
  children: ReactNode
}) {
  const slider = (key: 'size' | 'opacity' | 'margin', range: typeof LOGO_SIZE, step: number) => {
    const at = (options[key] - range.min) / (range.max - range.min)
    return (
      <div className="mark-slider">
        <span>{{ size: 'Size', opacity: 'Opacity', margin: 'Margin' }[key]}</span>
        <input
          type="range"
          className="slider"
          aria-label={`${name} ${key}`}
          aria-valuetext={`${options[key]}%`}
          {...range}
          step={step}
          value={options[key]}
          style={{ '--from': 0, '--to': at } as CSSProperties}
          onChange={(event) => onChange({ [key]: event.target.valueAsNumber })}
        />
        <span className="mark-value">{options[key]}%</span>
      </div>
    )
  }

  return (
    <div className="mark" role="group" aria-label={name}>
      <label className="mark-switch">
        <input
          type="checkbox"
          checked={options.isOn}
          onChange={(event) => onChange({ isOn: event.target.checked })}
        />
        {name}
      </label>
      {options.isOn && (
        <>
          <div className="mark-source">{children}</div>
          <div className="mark-look">
            <div className="mark-sliders">
              {slider('size', sizes, step)}
              {slider('opacity', OPACITY, 1)}
              {slider('margin', MARGIN, 1)}
            </div>
            <AnchorPicker
              label={`${name} position`}
              value={options.anchor}
              onChange={(anchor) => onChange({ anchor })}
            />
          </div>
        </>
      )}
    </div>
  )
}

/** Nine places in the picture. The arrow keys move between them. */
function AnchorPicker({
  label,
  value,
  onChange
}: {
  label: string
  value: MarkOptions['anchor']
  onChange: (anchor: MarkOptions['anchor']) => void
}) {
  const name = useId()
  return (
    <div className="anchors" role="radiogroup" aria-label={label}>
      {ANCHORS.map((anchor) => (
        <input
          key={anchor}
          type="radio"
          name={name}
          aria-label={anchor.replace('-', ' ')}
          title={anchor.replace('-', ' ')}
          checked={anchor === value}
          onChange={() => onChange(anchor)}
        />
      ))}
    </div>
  )
}
