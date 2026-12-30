import { useMemo } from 'react'
import { describeStructures, type Entry } from '../../../shared/xmp/describe'
import type { Structure } from '../../../shared/xmp/values'

/** Shows nested data such as masks as readable entries, with the XML below. */
export function StructureView({
  label,
  structures,
  xml
}: {
  label: string
  structures: readonly Structure[]
  xml: string
}) {
  const entries = useMemo(
    () => describeStructures(structures, label.replace(/s$/, '')),
    [structures, label]
  )
  return (
    <div className="structure">
      <Entries entries={entries} />
      <details className="raw">
        <summary>Show XML</summary>
        <pre>{xml}</pre>
      </details>
    </div>
  )
}

function Entries({ entries }: { entries: readonly Entry[] }) {
  return (
    <ul className="entries">
      {entries.map((entry, index) => (
        <li key={index}>
          <div className="entry-title">
            <span>{entry.title}</span>
            <span>
              {[
                entry.type,
                entry.isOn === undefined ? undefined : entry.isOn ? 'On' : 'Off',
                entry.amount && `Amount ${entry.amount}`
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          {entry.details.length > 0 && (
            <dl>
              {entry.details.map(({ label, value }, detail) => (
                <div key={detail} className="entry-detail">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {entry.groups.map((group, groupIndex) => (
            <div key={groupIndex}>
              <h4>{group.label}</h4>
              <Entries entries={group.entries} />
            </div>
          ))}
        </li>
      ))}
    </ul>
  )
}
