import { calculator, queryRows, savedRows } from './compute'
import type { View, Page, Summary, Field } from './types'
type Source = Page | Summary
export function combine(
  host: Source,
  view: Partial<View>,
  pages: Summary[],
  get: ReturnType<typeof calculator>,
  search = '',
) {
  if (!host.db) throw Error('Select a database.')
  const sources = new Map<string, Source>()
  const unavailable: string[] = []
  const rows: Summary[] = []
  const fields = new Map<string, Field[]>()
  for (const link of [{ database: host.id, view: undefined }, ...(view.sources || [])]) {
    const p = link.database === host.id ? host : pages.find((s) => s.id === link.database && !s.trashed)
    if (sources.has(link.database)) continue
    const saved = p?.db?.views.find((v) => v.id === link.view)
    if (!p?.db || (link.view && (!saved || ['combined', 'dashboard', 'form'].includes(saved.type)))) {
      unavailable.push(p?.title || 'Missing database')
      continue
    }
    sources.set(p.id, p)
    const members = pages.filter((r) => r.kind === 'row' && r.parent === p.id && !r.trashed && !r.template)
    fields.set(
      p.id,
      p.db.fields.filter((f) => !saved?.visible || saved.visible.includes(f.name)),
    )
    for (const item of saved ? savedRows(members, saved, get) : members) rows.push(item)
  }
  const columns = host.db.fields.filter((f) => !view.visible || view.visible.includes(f.name))
  const matches = (row: Summary, f: Field) =>
    fields.get(row.parent!)?.find((c) => f.name === c.name && c.type === f.type)
  const value = Object.assign(
    (r: Source, name: string) => {
      if (name === host.db!.title) return r.title
      const f = host.db!.fields.find((f) => f.name === name)
      return f && matches(r as Summary, f) ? get(r, name) : null
    },
    {
      field: (_r: Source, name: string) => host.db!.fields.find((f) => f.name === name),
      calculate: get.calculate,
      rich: get.rich,
    },
  )
  const filtered = queryRows(rows, view, value)
  const q = search.trim().toLowerCase()
  return {
    rows: q
      ? filtered.filter((r) =>
          [r.title, sources.get(r.parent!)?.title, ...columns.map((f) => value(r, f.name))].some((v) =>
            String(v ?? '')
              .toLowerCase()
              .includes(q),
          ),
        )
      : filtered,
    columns,
    sources,
    unavailable,
    matches,
    value,
  }
}
