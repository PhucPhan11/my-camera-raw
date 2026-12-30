import type { PanelRow } from '../../../shared/xmp/panels'
import { CurveGraph } from './CurveGraph'
import { StructureView } from './StructureView'
import { ValueBar } from './ValueBar'

export function SettingRow({ row }: { row: PanelRow }) {
  const { label, name, names, range, setting } = row

  return (
    <div className="row" data-setting={name}>
      <dt title={name}>{label}</dt>
      <dd>
        {!setting ? (
          <span className="not-set">Not set</span>
        ) : setting.value.kind === 'structure' ? null : (
          <span className="value">{names?.[setting.raw] ?? (setting.raw || 'Empty')}</span>
        )}
      </dd>
      {setting?.value.kind === 'structure' && (
        <StructureView label={label} structures={setting.value.entries} xml={setting.raw} />
      )}
      {setting?.value.kind === 'number' && range && (
        <ValueBar value={setting.value.number} range={range} />
      )}
      {setting?.value.kind === 'curve' && <CurveGraph points={setting.value.points} />}
    </div>
  )
}
