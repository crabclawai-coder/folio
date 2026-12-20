import {
  computedTypes,
  stringValue,
  type View,
  type Summary,
  type Values,
  type Field,
  type FilterGroup,
} from './types'
import { calculator, matches } from './compute'

/** Move a contiguous set in an individual view without dropping any filtered-out positions or archived rows. */
export function arrangeRows(
  view: View,
  rows: Summary[],
  moving: string[],
  anchor: string,
  place: 'before' | 'after',
) {
  if (view.sorts?.length) throw Error('Clear sorting before manually ordering rows.')
  if (view.hierarchy === 'nested') throw Error('Use a flat view to order individual rows.')
  const chosen = new Set(moving)
  const active = new Set(rows.filter((r) => !r.trashed && !r.template).map((r) => r.id))
  if (
    chosen.has(anchor) ||
    !active.has(anchor) ||
    chosen.size !== moving.length ||
    !moving.length ||
    moving.some((id) => !active.has(id))
  )
    throw Error('Choose distinct rows from the same database.')
  const all = Array.from(new Set([...(view.rowOrder ?? []), ...active])).filter((id) => !chosen.has(id))
  all.splice(all.indexOf(anchor) + (place === 'after' ? 1 : 0), 0, ...moving)
  return all
}
export function groupEdit(field: Field | undefined, to: string, from?: string, source?: Summary): Values {
  if (!field || computedTypes.includes(field.type)) return {}
  if (['multi_select', 'relation', 'files'].includes(field.type)) {
    const current = source?.props[field.name]
    const options = (Array.isArray(current) ? current : []).filter((key) => key !== from)
    return { [field.name]: to ? [...new Set([...options, to])] : [] }
  }
  return { [field.name]: field.type === 'checkbox' ? to === 'true' : to || null }
}
export function selectionText(
  rows: Summary[],
  fields: Field[],
  get: ReturnType<typeof calculator>,
  index: Map<string, Summary>,
  column: string,
) {
  const cell = (s: string) => {
    const escaped = /^\s*[=+@-]/.test(s) && !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(s) ? "'" + s : s
    return /[\n\r\t"]/.test(escaped) ? '"' + escaped.replaceAll('"', '""') + '"' : escaped
  }
  return [
    [column, ...fields.map((f) => f.name)],
    ...rows.map((r) => [
      r.title,
      ...fields.map((f) => {
        const v = get(r, f.name)
        return f.type === 'relation' && Array.isArray(v)
          ? v.map((id) => index.get(id)?.title || id).join(', ')
          : stringValue(v)
      }),
    ]),
  ]
    .map((row) => row.map(cell).join('\t'))
    .join('\n')
}
export function highlight(view: View, p: Summary, get: ReturnType<typeof calculator>) {
  const test = (group: FilterGroup): boolean => {
    const results = group.filters.map((filter) =>
      'filters' in filter ? test(filter) : matches(get(p, filter.field), filter),
    )
    return !!results.length && (group.match === 'or' ? results.some(Boolean) : results.every(Boolean))
  }
  const rule = view.highlights?.find(test)
  return rule ? ' highlighted ' + rule.colour : ''
}
