import type { Edits } from '../../../shared/edit/edits'
import type { Panel } from '../../../shared/xmp/panels'
import type { EditActions } from '../useEdits'
import { SettingRow } from './SettingRow'

export function SettingsPanel({
  panel,
  actions,
  changed,
  edits,
  showIgnored
}: {
  panel: Panel
  /** Missing if the settings cannot be changed. */
  actions?: EditActions
  /** Everything that differs from the file. */
  changed: Edits
  /** The part of `changed` that can be reset. */
  edits: Edits
  /** Whether to mark settings that do not change the picture. */
  showIgnored: boolean
}) {
  return (
    <details className="panel" open>
      <summary>
        <h2>{panel.title}</h2>
      </summary>
      {panel.groups.map((group, index) => (
        <section key={group.title ?? index} className="group" aria-label={group.title}>
          {group.title && <h3>{group.title}</h3>}
          {group.note && <p className="group-note">{group.note}</p>}
          <dl>
            {group.rows.map((row) => (
              <SettingRow
                key={row.name}
                row={row}
                actions={actions}
                isChanged={Object.hasOwn(changed, row.name)}
                canReset={Object.hasOwn(edits, row.name)}
                showIgnored={showIgnored}
              />
            ))}
          </dl>
        </section>
      ))}
    </details>
  )
}
