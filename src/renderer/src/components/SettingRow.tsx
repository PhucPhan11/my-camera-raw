import { isIgnored, type PanelRow } from '../../../shared/xmp/panels'
import type { EditActions } from '../useEdits'
import { CurveEditor } from './CurveEditor'
import { CurveGraph } from './CurveGraph'
import { NumberField, Slider } from './NumberControl'
import { StructureView } from './StructureView'
import { ValueBar } from './ValueBar'

export interface RowProps {
  row: PanelRow
  /** Missing if the settings cannot be changed. */
  actions?: EditActions
  isChanged: boolean
  canReset: boolean
  /** Whether to mark settings that do not change the picture. */
  showIgnored: boolean
}

export function SettingRow({ row, isChanged, canReset, showIgnored, ...props }: RowProps) {
  const { label, name, range, setting } = row
  const actions = row.readOnly ? undefined : props.actions
  const isCurve = /^ToneCurvePV2012/.test(name)
  const curve = setting?.value.kind === 'curve' ? setting.value.points : undefined

  return (
    <div
      className={isChanged ? 'row changed' : 'row'}
      data-setting={name}
      data-set={setting ? '' : undefined}
    >
      <dt title={name} onDoubleClick={() => canReset && actions?.reset(name)}>
        {label}
        {showIgnored && isIgnored(name) && (
          <span className="ignored" title="Does not change the picture in this app yet">
            <span aria-hidden="true">○</span>
            <span className="visually-hidden"> (no preview)</span>
          </span>
        )}
        {isChanged && <span className="visually-hidden"> (changed)</span>}
      </dt>
      <dd className={actions && (range || row.names || isCurve) ? 'control' : undefined}>
        {canReset && actions && (
          <button
            type="button"
            className="reset"
            aria-label={`Reset ${label}`}
            title="Reset"
            onClick={() => actions.reset(name)}
          >
            ↺
          </button>
        )}
        <Value row={row} actions={actions} />
      </dd>
      {range && actions && <Slider row={row} range={range} actions={actions} />}
      {range && !actions && setting?.value.kind === 'number' && (
        <ValueBar value={setting.value.number} range={range} />
      )}
      {isCurve && actions && (!setting || curve) ? (
        <CurveEditor label={label} points={curve} onChange={(items) => actions.set(name, items)} />
      ) : (
        curve && <CurveGraph points={curve} />
      )}
      {setting?.value.kind === 'structure' && (
        <StructureView label={label} structures={setting.value.entries} xml={setting.raw} />
      )}
    </div>
  )
}

function Value({ row, actions }: Pick<RowProps, 'row' | 'actions'>) {
  const { label, name, names, range, setting } = row
  if (actions && range) return <NumberField row={row} range={range} actions={actions} />
  if (actions && names) {
    const isKnown = setting && Object.hasOwn(names, setting.raw)
    return (
      <select
        aria-label={label}
        value={setting?.raw ?? ''}
        onChange={(event) => actions.set(name, event.target.value)}
      >
        {!setting && <option value="">Not set</option>}
        {setting && !isKnown && <option value={setting.raw}>{setting.raw}</option>}
        {Object.entries(names).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    )
  }
  if (!setting) return <span className="not-set">Not set</span>
  if (setting.value.kind === 'structure') return null
  const text = names && Object.hasOwn(names, setting.raw) ? names[setting.raw] : setting.raw
  return <span className="value">{text || 'Empty'}</span>
}
