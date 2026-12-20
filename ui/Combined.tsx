import { useState } from 'react'
import type { View, Page, Summary } from '../core/types'
import { combine } from '../core/combined'
import { Btn, Input, useApp, IconOf } from './common'
import { Property } from './Properties'
import type { ViewProps } from './Views'
import { Plus, X } from 'lucide-react'
import { rowInput } from './RowTemplates'

export function SourceChoices({
  host,
  view,
  update,
}: {
  host: Page | Summary
  view: View
  update: (part: Partial<View>) => void
}) {
  const { pages, byId } = useApp()
  const links = view.sources || []
  return (
    <div className="plan-panel">
      <strong>Combined sources</strong>
      <p>
        This database supplies the columns. A cell is editable when its source has the same property name and
        type. Changes go to the original record.
      </p>
      {links.map((l) => {
        const p = byId.get(l.database)
        return (
          <div key={l.database} className="rule">
            <span className="truncate">{p?.title || 'Missing database'}</span>
            <select
              aria-label={'Source view for ' + p?.title}
              value={l.view || ''}
              onChange={(e) =>
                update({
                  sources: links.map((s) => (s === l ? { ...s, view: e.target.value || undefined } : s)),
                })
              }
            >
              <option value="">All rows</option>
              {p?.db?.views
                .filter((v) => !['dashboard', 'combined', 'form'].includes(v.type))
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
            </select>
            <Btn
              icon={X}
              label={'Remove source ' + p?.title}
              onClick={() => update({ sources: links.filter((s) => s !== l) })}
            />
          </div>
        )
      })}
      <select
        aria-label="Add source database"
        disabled={links.length >= 32}
        value=""
        onChange={(e) => {
          if (e.target.value) update({ sources: [...links, { database: e.target.value }] })
        }}
      >
        <option value="">Add database…</option>
        {pages
          .filter((p) => p.db && !p.trashed && p.id !== host.id && !links.some((l) => l.database === p.id))
          .map((p) => (
            <option key={p.id} value={p.id}>
              {p.title || 'Untitled'}
            </option>
          ))}
      </select>
    </div>
  )
}
export function Combined({ db, view, get, search, editView }: ViewProps & { search: string }) {
  const { pages, peek, update, nav, create } = useApp()
  const { rows, columns, sources, matches, unavailable } = combine(db, view, pages, get, search)
  const [limit, more] = useState(80)
  const sort = (field: string) => {
    const active = view.sorts?.[0]
    editView({
      sorts: active?.field === field && active.desc ? [] : [{ field, desc: active?.field === field }],
    })
  }
  const heading = (name: string) => (
    <button disabled={db.locked} onClick={() => sort(name)}>
      {name}
      {view.sorts?.[0]?.field === name ? (view.sorts[0].desc ? ' ↓' : ' ↑') : ''}
    </button>
  )
  return (
    <section className="combined">
      <div className="plan-tools">
        <b>{rows.length} records</b>
        <span className="muted">{sources.size} databases · Edits change the source row</span>
        {[...sources.values()].map((s) => (
          <Btn
            className="border"
            icon={Plus}
            key={s.id}
            disabled={db.locked || s.locked}
            onClick={() => {
              const saved = s.db!.views.find(
                (v) => v.id === view.sources?.find((l) => l.database === s.id)?.view,
              )
              return create(rowInput(s, pages, s.id === db.id ? view : saved || s.db!.views[0], {}, ''))
            }}
          >
            {s.title}
          </Btn>
        ))}
      </div>
      {unavailable.length > 0 && (
        <p className="danger">Reconnect in view settings · {unavailable.join(', ')}</p>
      )}
      <div className="horizontal">
        <table>
          <thead>
            <tr>
              <th>Source</th>
              <th>{heading(db.db!.title)}</th>
              {columns.map((f) => (
                <th key={f.name}>{heading(f.name)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((row) => {
              const base = sources.get(row.parent!)!
              const locked = db.locked || row.locked || base.locked
              return (
                <tr key={row.id}>
                  <td>
                    <button className="truncate" onClick={() => nav(base.id)}>
                      {base.title}
                    </button>
                  </td>
                  <td>
                    <div className="cell-inner">
                      <button
                        title={'Open ' + row.title}
                        onClick={() =>
                          peek(
                            row.id,
                            rows.map((r) => r.id),
                            'side',
                          )
                        }
                      >
                        <IconOf p={row} />
                      </button>
                      <Input
                        label={'Combined title ' + row.title}
                        disabled={locked}
                        value={row.title}
                        onCommit={(title) => update(row.id, { title }, row.rev)}
                      />
                    </div>
                  </td>
                  {columns.map((f) => {
                    const field = matches(row, f)
                    return (
                      <td key={f.name}>
                        {field ? (
                          <div className="cell-inner">
                            <Property
                              f={field}
                              p={row}
                              locked={locked}
                              v={get(row, field.name)}
                              rich={get.rich(row, field.name)}
                              change={(value) => update(row.id, { props: { [field.name]: value } }, row.rev)}
                              button={(props) => update(row.id, { props }, row.rev)}
                            />
                          </div>
                        ) : (
                          <span className="muted" title="Unavailable in this source view">
                            —
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && <Btn onClick={() => more(limit + 80)}>Show more records</Btn>}
    </section>
  )
}
