import {
  addDays,
  computedTypes,
  fieldTypes,
  filterWithoutValue,
  highlightColours,
  operators,
  stringValue as str,
  today,
  viewTypes,
  type Database,
  type Field,
  type Filter,
  type FilterGroup,
  type FilterNode,
  type Page,
  type Summary,
  type Value,
  type Values,
  type View,
} from './types'

import { formula, type Fragment } from './formula'
export { formula } from './formula'
import { completeLayout } from './layout'
import { validateMeetings } from './meetings'
import { checkedRange } from './dates'
type Item = Page | Summary
import { checkOptions } from './autofill'
import { validPlot, widgetTypes } from './reports'
import { verifyForm } from './forms'
export function validateDatabase(db: Database) {
  if (!db?.title?.trim() || !Array.isArray(db.fields) || !db.views?.length)
    throw Error('Every database needs a title property and a view')
  for (const r of db.rules || []) if (r.where) checkFilters(r.where.filters)
  const names = new Set([db.title.toLowerCase()])
  for (const f of db.fields) {
    if (
      !f.name?.trim() ||
      !fieldTypes.includes(f.type) ||
      ['__proto__', 'constructor', 'prototype'].includes(f.name)
    )
      throw Error('Invalid property')
    if (f.autofill) checkOptions(f, f.autofill)
    if (names.has(f.name.toLowerCase())) throw Error('Duplicate property ' + f.name)
    names.add(f.name.toLowerCase())
  }
  if (
    new Set(db.views.map((v) => v.id)).size !== db.views.length ||
    db.views.some((v) => !v.id || !v.name || !viewTypes.includes(v.type))
  )
    throw Error('Invalid views')
  if (db.layout) completeLayout(db)
  validateMeetings(db)
  for (const view of db.views) {
    if (
      view.sources &&
      (view.sources.length > 32 || new Set(view.sources.map((s) => s.database)).size !== view.sources.length)
    )
      throw Error('Choose up to 32 distinct additional databases.')
    validPlot(view)
    if (view.widgets) {
      if (view.widgets.length > 48 || new Set(view.widgets.map((w) => w.id)).size !== view.widgets.length)
        throw Error('Use distinct widgets, up to 48.')
      for (const w of view.widgets) {
        if (
          !w.id ||
          typeof w.title !== 'string' ||
          !widgetTypes.includes(w.kind) ||
          ![1, 2, 3, 4].includes(w.width ?? 2) ||
          ![1, 2, 3].includes(w.height ?? 1)
        )
          throw Error('Invalid dashboard widget')
        validPlot(w)
        checkFilters(w.filters || [])
      }
    }
    verifyForm(db, view)
    checkFilters(view.filters ?? [])
    for (const h of view.highlights ?? []) {
      if (!highlightColours.includes(h.colour) || !['and', 'or'].includes(h.match))
        throw Error('Choose a colour and a match mode')
      checkFilters(h.filters)
    }
  }
  return db
}
export function checkFilters(nodes: FilterNode[], depth = 1) {
  if (!Array.isArray(nodes) || depth > 3) throw Error('Filter groups can be nested up to three levels')
  for (const node of nodes) {
    if ('filters' in node) {
      if (!['and', 'or'].includes(node.match) || !node.filters?.length)
        throw Error('Each filter group needs a condition and a match mode')
      checkFilters(node.filters, depth + 1)
    } else if (!node.field || !operators.includes(node.op)) throw Error('Invalid filter condition')
  }
}
export function filterRules(nodes: FilterNode[]): Filter[] {
  return nodes.flatMap((n) => ('filters' in n ? filterRules(n.filters) : [n]))
}
export function filterCaption(node: FilterNode): string {
  if ('filters' in node)
    return '(' + node.filters.map(filterCaption).join(' ' + node.match.toUpperCase() + ' ') + ')'
  return [node.field, node.op, filterWithoutValue(node.op) ? '' : str(node.value)].filter(Boolean).join(' ')
}
export function rowDefaults(db: Database, view: Partial<View>): Values {
  function required(nodes: FilterNode[], match: FilterGroup['match'] = 'and'): Filter[] {
    if (match === 'or' && nodes.length > 1) return []
    return nodes.flatMap((n) => ('filters' in n ? required(n.filters, n.match) : [n]))
  }
  const values: Values = {}
  for (const rule of required(view.filters ?? [], view.match)) {
    const field = db.fields.find((f) => f.name === rule.field)
    if (!field || computedTypes.includes(field.type)) continue
    if (rule.op === 'is') values[rule.field] = rule.value ?? null
    if (
      rule.op === 'contains' &&
      ['multi_select', 'relation'].includes(field.type) &&
      typeof rule.value === 'string'
    ) {
      const prev = values[rule.field]
      values[rule.field] = [...new Set([...(Array.isArray(prev) ? prev : []), rule.value])]
    }
    if (field.type === 'date' && ['today', 'yesterday', 'tomorrow'].includes(rule.op))
      values[rule.field] = addDays(today(), rule.op === 'today' ? 0 : rule.op === 'tomorrow' ? 1 : -1)
  }
  return values
}
export function typed(values: Values, db: Database, partial = false): Values {
  const result: Values = {}
  for (const [name, v] of Object.entries(values)) {
    const field = db.fields.find((f) => f.name === name)
    if (!field) throw Error('Missing property ' + name)
    if (computedTypes.includes(field.type)) throw Error(name + ' is a computed property')
    if (v == null || v === '') {
      result[name] = null
      continue
    }
    switch (field.type) {
      case 'number':
        if (!Number.isFinite(Number(v))) throw Error(name + ' must be a number')
        result[name] = Number(v)
        break
      case 'checkbox':
        result[name] = typeof v === 'boolean' ? v : /^(yes|1|true|checked)$/i.test(str(v))
        break
      case 'date':
        try {
          result[name] = checkedRange(str(v))
        } catch (error) {
          throw Error(name + ' needs an ISO date or range. ' + (error as Error).message)
        }
        break
      case 'multi_select':
      case 'relation':
      case 'files':
        result[name] = [
          ...new Set(
            Array.isArray(v)
              ? v
              : str(v)
                  .split(',')
                  .map((s) => s.trim())
                  .filter(Boolean),
          ),
        ]
        break
      default:
        result[name] = str(v)
    }
  }
  if (!partial)
    for (const f of db.fields)
      if (!(f.name in result)) {
        if (f.type === 'status' && f.options?.length) result[f.name] = f.options[0]
        if (f.type === 'checkbox') result[f.name] = false
      }
  return result
}
function empty(a: Value | undefined) {
  return a == null || a === '' || (Array.isArray(a) && a.length === 0)
}
function compare(a: Value, b: Value) {
  if (typeof a === 'number' || typeof b === 'number') return Number(a) - Number(b)
  return str(a).localeCompare(str(b), 'en-GB', { numeric: true, sensitivity: 'base' })
}
export function matches(v: Value, filter: Filter, day = today()) {
  const a = str(v).toLowerCase(),
    b = str(filter.value).toLowerCase()
  const dateLike = /^\d{4}-\d\d-\d\d(?:t|\/|$)/.test(a)
  const lastDay = dateLike ? a.split('/').at(-1)!.slice(0, 10) : ''
  const cmp =
    dateLike && /^\d{4}-\d\d-\d\d$/.test(b) ? compare(a.slice(0, 10), b) : compare(v, filter.value ?? '')
  const contains = Array.isArray(v) ? v.some((x) => x.toLowerCase() === b) : a.includes(b)
  switch (filter.op) {
    case 'is':
      return cmp === 0
    case 'is not':
      return cmp !== 0
    case 'one of':
    case 'none of': {
      const options = Array.isArray(filter.value) ? filter.value : b.split(',').map((x) => x.trim())
      const found = options.some((o) =>
        Array.isArray(v) ? v.some((item) => item.toLowerCase() === o.toLowerCase()) : o.toLowerCase() === a,
      )
      return filter.op === 'one of' ? found : !found
    }
    case 'contains':
      return contains
    case 'excludes':
      return !contains
    case 'starts with':
      return a.startsWith(b)
    case 'ends with':
      return a.endsWith(b)
    case 'before':
    case 'less than':
      return !empty(v) && cmp < 0
    case 'after':
    case 'greater than':
      return !empty(v) && cmp > 0
    case 'at least':
      return !empty(v) && cmp >= 0
    case 'at most':
      return !empty(v) && cmp <= 0
    case 'empty':
      return empty(v)
    case 'not empty':
      return !empty(v)
    case 'today':
      return a.slice(0, 10) === day
    case 'yesterday':
    case 'tomorrow':
      return a.slice(0, 10) === addDays(day, filter.op === 'yesterday' ? -1 : 1)
    case 'this month':
      return dateLike && a.slice(0, 7) === day.slice(0, 7)
    case 'last 7 days':
    case 'next 7 days':
    case 'last 30 days':
    case 'next 30 days': {
      const distance = filter.op.includes('30') ? 30 : 7
      const value = a.slice(0, 10)
      return (
        dateLike &&
        (filter.op.startsWith('last')
          ? value >= addDays(day, -distance) && value < day
          : value > day && value <= addDays(day, distance))
      )
    }
    case 'overdue':
      return dateLike && lastDay < day
    case 'last week':
    case 'next week':
    case 'this week': {
      const start = addDays(
        day,
        -((new Date(day + 'T12:00:00').getDay() + 6) % 7) +
          (filter.op === 'last week' ? -7 : filter.op === 'next week' ? 7 : 0),
      )
      return dateLike && a >= start && a < addDays(start, 7)
    }
    default:
      return false
  }
}
export function aggregate(values: Value[], fn = 'count'): Value {
  const nonempty = values.filter((v) => !empty(v)),
    nums = nonempty.map(Number).filter(Number.isFinite)
  switch (fn) {
    case 'median': {
      nums.sort((a, b) => a - b)
      const mid = Math.floor(nums.length / 2)
      return nums.length ? (nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2) : null
    }
    case 'date_span': {
      const dates = nonempty.map((v) => Date.parse(str(v).slice(0, 10))).filter(Number.isFinite)
      return dates.length ? (Math.max(...dates) - Math.min(...dates)) / 86400000 : null
    }
    case 'range':
      return nums.length ? Math.max(...nums) - Math.min(...nums) : null
    case 'show_unique':
      return [...new Set(nonempty.flat().map(str))].join(', ')
    case 'unchecked':
      return values.filter((v) => v === false).length
    case 'empty':
      return values.length - nonempty.length
    case 'percent_empty':
    case 'percent_filled':
    case 'percent_unchecked': {
      const n =
        fn === 'percent_empty'
          ? values.length - nonempty.length
          : fn === 'percent_filled'
            ? nonempty.length
            : values.filter((v) => v === false).length
      return values.length ? Number(((100 * n) / values.length).toFixed(2)) : null
    }
    case 'percent_checked':
      return values.length
        ? Number(((100 * values.filter((v) => v === true).length) / values.length).toFixed(2))
        : null
    case 'show':
      return nonempty.map(str).join(', ')
    case 'sum':
      return nums.reduce((s, n) => s + n, 0)
    case 'average':
      return nums.length ? Number((nums.reduce((s, n) => s + n, 0) / nums.length).toFixed(2)) : null
    case 'min':
      return nonempty.sort(compare)[0] ?? null
    case 'max':
      return nonempty.sort(compare).at(-1) ?? null
    case 'checked':
      return values.filter((v) => v === true).length
    case 'unique':
      return new Set(nonempty.map(str)).size
    case 'filled':
      return nonempty.length
    default:
      return values.length
  }
}
export function calculator(pages: Item[]) {
  const index = new Map(pages.map((p) => [p.id, p]))
  const cache = new Map<string, Value>()
  const decorations = new Map<string, Fragment[]>()
  function calculate(p: Item, source: string, depth = 0, rich?: Fragment[]) {
    const read = (row: Item, field: string) => {
      const owner = index.get(row.parent ?? '')?.db
      if (owner && field !== owner.title && field !== '$title' && !owner.fields.some((f) => f.name === field))
        throw Error('Unknown property “' + field + '”')
      const v = value(row, field, depth + 1)
      if (v === '#Cycle') throw Error('Circular reference')
      if (typeof v === 'string' && v.startsWith('#Error · ')) throw Error('Check property “' + field + '”')
      return v
    }
    return formula(source, (n) => read(p, n), {
      rich,
      row: p.id,
      related: (id, name) => {
        const row = index.get(id)
        return row && !row.trashed ? read(row, name) : null
      },
    })
  }
  function value(p: Item, name: string, depth = 0): Value {
    if (depth > 15) return '#Cycle'
    const db = index.get(p.parent ?? '')?.db
    if (name === db?.title || name === '$title') return p.title
    const field = db?.fields.find((f) => f.name === name)
    if (!field || !computedTypes.includes(field.type)) return p.props[name] ?? null
    const key = p.id + ':' + name
    if (cache.has(key)) return cache.get(key)!
    cache.set(key, '#Cycle')
    let v: Value = null
    switch (field.type) {
      case 'created_time':
        v = p.created
        break
      case 'last_edited_time':
        v = p.updated
        break
      case 'created_by':
        v = p.createdBy
        break
      case 'last_edited_by':
        v = p.updatedBy
        break
      case 'id':
        v = p.id.slice(0, 8)
        break
      case 'formula':
        try {
          const rich: Fragment[] = []
          v = calculate(p, field.formula || '', depth, rich)
          if (rich.some((r) => r.href || r.marks.length)) decorations.set(key, rich)
        } catch (err) {
          v = '#Error · ' + String((err as Error).message).slice(0, 180)
        }
        break
      case 'rollup': {
        const ids = p.props[field.source || '']
        const targets = (Array.isArray(ids) ? ids : [])
          .map((id) => index.get(id))
          .filter((r): r is Item => !!r && !r.trashed)
        v = aggregate(
          targets.map((r) => value(r, field.target || '$title', depth + 1)),
          field.aggregation,
        )
        break
      }
    }
    cache.set(key, v)
    return v
  }
  return Object.assign(value, {
    calculate,
    rich: (p: Item, name: string) => decorations.get(p.id + ':' + name),
    field: (p: Item, name: string) => index.get(p.parent ?? '')?.db?.fields.find((f) => f.name === name),
  })
}
export function queryRows<T extends Item>(
  rows: T[],
  view: Partial<View>,
  value: ReturnType<typeof calculator>,
  search = '',
): T[] {
  const filters = view.filters ?? [],
    q = search.trim().toLowerCase()
  const custom = new Map(view.rowOrder?.map((key, i) => [key, i]))
  const day = today()
  const result = rows.filter((row) => {
    if (row.trashed) return false
    if (q && ![row.title, ...Object.values(row.props)].some((v) => str(v).toLowerCase().includes(q)))
      return false
    const test = (f: FilterNode): boolean =>
      'filters' in f
        ? f.match === 'or'
          ? f.filters.some(test)
          : f.filters.every(test)
        : matches(value(row, f.field), f, day)
    return !filters.length || (view.match === 'or' ? filters.some(test) : filters.every(test))
  })
  return result.sort((a, b) => {
    for (const s of view.sorts || []) {
      const x = value(a, s.field),
        y = value(b, s.field)
      if (empty(x) !== empty(y)) return empty(x) ? 1 : -1
      const f = value.field(a, s.field)
      const opts = f?.type === 'select' || f?.type === 'status' ? f.options : undefined
      const xi = opts?.indexOf(str(x)) ?? -1,
        yi = opts?.indexOf(str(y)) ?? -1
      const n = xi >= 0 && yi >= 0 ? xi - yi : compare(x, y)
      if (n) return s.desc ? -n : n
    }
    if (custom.size) {
      const diff = (custom.get(a.id) ?? custom.size) - (custom.get(b.id) ?? custom.size)
      if (diff) return diff
    }
    return a.order - b.order
  })
}
/** A saved view action may only use records visible in at least one non-hidden group. */
export function savedRows<T extends Item>(rows: T[], view: View, get: ReturnType<typeof calculator>) {
  const visible = queryRows(rows, view, get)
  const hidden = view.hiddenGroups
  if (!view.group || !hidden?.length || !['table', 'board', 'list', 'chart'].includes(view.type))
    return visible
  return visible.filter((row) => {
    const group = get(row, view.group!)
    return (Array.isArray(group) && group.length ? group : [str(group)]).some((k) => !hidden.includes(k))
  })
}
export function groupRows<T extends Item>(
  rows: T[],
  field: Field | undefined,
  value: ReturnType<typeof calculator>,
  view: Partial<View> = {},
) {
  const groups = new Map<string, T[]>((field?.options || []).map((o) => [o, []]))
  for (const row of rows) {
    const v = field ? value(row, field.name) : 'All'
    for (const key of Array.isArray(v) && v.length ? v : [str(v)]) {
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(row)
    }
  }
  if (!groups.size) groups.set('', [])
  const order = view.groupOrder || []
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : order.length)
  return [...groups.entries()]
    .filter(
      ([key, items]) =>
        !field || ((!view.hideEmpty || items.length > 0) && !view.hiddenGroups?.includes(key)),
    )
    .sort(([a], [b]) =>
      view.groupSort === 'ascending'
        ? compare(a, b)
        : view.groupSort === 'descending'
          ? -compare(a, b)
          : rank(a) - rank(b),
    )
}
