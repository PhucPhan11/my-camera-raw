import type { Panel } from '../../../shared/xmp/panels'
import { SettingRow } from './SettingRow'

export function SettingsPanel({ panel }: { panel: Panel }) {
  return (
    <details className="panel" open>
      <summary>
        <h2>{panel.title}</h2>
      </summary>
      {panel.groups.map((group, index) => (
        <section key={group.title ?? index} className="group">
          {group.title && <h3>{group.title}</h3>}
          <dl>
            {group.rows.map((row) => (
              <SettingRow key={row.name} row={row} />
            ))}
          </dl>
        </section>
      ))}
    </details>
  )
}
