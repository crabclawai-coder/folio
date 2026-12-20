import {
  type View,
  type Page,
  type Field,
  type FilterNode,
  type Summary,
  stringValue,
  addDays,
} from './types'
import { aggregate, calculator, groupRows, queryRows, savedRows, filterRules } from './compute'
export const chartTypes = ['bars', 'columns', 'line', 'ring', 'number'] as const
export const measures = [
  'sum',
  'average',
  'min',
  'max',
  'median',
  'filled',
  'unique',
  'checked',
  'percent_checked',
] as const
export const periods = ['day', 'week', 'month', 'quarter', 'year'] as const
export const widgetTypes = [
  'chart',
  'number',
  'list',
  'table',
  'board',
  'gallery',
  'calendar',
  'timeline',
  'map',
] as const
export interface Plot {
  splitBy?: string
  stacked?: boolean
  chart?: (typeof chartTypes)[number]
  measure?: (typeof measures)[number]
  metric?: string
  group?: string
  period?: (typeof periods)[number]
  rank?: 'largest' | 'smallest' | 'default'
  cumulative?: boolean
}
export interface Widget extends Plot {
  id: string
  kind: (typeof widgetTypes)[number]
  source?: string
  view?: string
  title: string
  width?: 1 | 2 | 3 | 4
  height?: 1 | 2 | 3
  filters?: FilterNode[]
  match?: 'and' | 'or'
}
type Source = Page | Summary
export function reportFields(source: Source) {
  return [{ name: source.db!.title, type: 'text' } as Field, ...source.db!.fields]
}
export function validPlot(plot: Plot) {
  if (
    (plot.chart && !chartTypes.includes(plot.chart)) ||
    (plot.measure && !measures.includes(plot.measure)) ||
    (plot.period && !periods.includes(plot.period))
  )
    throw Error('Unknown chart or calculation.')
}
export function periodLabel(s: string, period: Plot['period']) {
  if (!/^\d{4}-\d\d-\d\d/.test(s)) return s
  const date = s.slice(0, 10)
  if (period === 'year') return date.slice(0, 4)
  if (period === 'month') return date.slice(0, 7)
  if (period === 'quarter') return date.slice(0, 4) + ' Q' + Math.ceil(+date.slice(5, 7) / 3)
  if (period === 'week') return addDays(date, -((new Date(date + 'T12:00').getDay() + 6) % 7))
  return date
}
export function metricValue(rows: Summary[], plot: Plot, get: ReturnType<typeof calculator>) {
  if (!plot.metric) return rows.length
  const vals = rows.map((p) => get(p, plot.metric!))
  const value = aggregate(vals, plot.measure || 'sum')
  return value === null || !Number.isFinite(+value) ? null : +value
}
export function series(
  source: Source,
  rows: Summary[],
  plot: Plot & Partial<View>,
  get: ReturnType<typeof calculator>,
  pages: Summary[],
) {
  const field = reportFields(source).find((f) => f.name === plot.group)
  const dates = field && ['date', 'created_time', 'last_edited_time'].includes(field.type)
  const grouped = new Map<string, Summary[]>()
  for (const [key, items] of groupRows(rows, field, get, plot)) {
    const tag = dates ? periodLabel(key, plot.period) : key
    const list = grouped.get(tag) || []
    for (const item of items) list.push(item)
    grouped.set(tag, list)
  }
  const exceedsLimit = plot.cumulative && grouped.size * rows.length > 3000000
  const names = field?.type === 'relation' ? new Map(pages.map((p) => [p.id, p.title])) : null
  const data = [...grouped].map(([key, items]) => ({
    key,
    label: names?.get(key) || key || 'Empty',
    rows: items,
    value: metricValue(items, plot, get),
  }))
  if (plot.rank === 'largest' || plot.rank === 'smallest')
    data.sort((a, b) => ((a.value ?? 0) - (b.value ?? 0)) * (plot.rank === 'largest' ? -1 : 1))
  else if (dates && !plot.groupOrder?.length)
    data.sort((a, b) =>
      a.key && b.key
        ? a.key.localeCompare(b.key) * (plot.groupSort === 'descending' ? -1 : 1)
        : +!a.key - +!b.key,
    )
  if (plot.cumulative && !exceedsLimit) {
    const all = new Map<string, Summary>()
    for (const point of data) {
      for (const p of point.rows) all.set(p.id, p)
      point.rows = [...all.values()]
      point.value = metricValue(point.rows, plot, get)
    }
  }
  const split =
    plot.splitBy && !['number', 'ring'].includes(plot.chart || '')
      ? reportFields(source).find((f) => f.name === plot.splitBy)
      : undefined
  const categories = new Set<string>()
  const parts = split
    ? data.map((point) => {
        const groups = new Map<string, Summary[]>()
        for (const r of point.rows) {
          const key = stringValue(get(r, split.name))
          const a = groups.get(key) || []
          a.push(r)
          groups.set(key, a)
          categories.add(key)
        }
        return [...groups].map(([key, items]) => ({
          key,
          label: key || 'Empty',
          value: metricValue(items, plot, get),
          rows: items,
        }))
      })
    : []
  return { data, total: metricValue(rows, plot, get), exceedsLimit, parts, categories: [...categories] }
}
export function initialWidgets(view: View): Widget[] {
  return [
    { id: 'count', kind: 'number', title: 'Total pages', width: 1 },
    {
      id: 'visual',
      kind: 'chart',
      title: view.group || 'Breakdown',
      group: view.group,
      metric: view.metric,
      splitBy: view.splitBy,
      stacked: view.stacked,
      measure: view.measure,
      period: view.period,
      rank: view.rank,
      cumulative: view.cumulative,
      chart: view.chart,
      width: 3,
    },
    { id: 'rows', kind: 'table', title: 'Records', width: 4 },
  ]
}
export function widgetRows(
  host: Source,
  dashboard: View,
  w: Widget,
  pages: Summary[],
  get: ReturnType<typeof calculator>,
  search = '',
) {
  const source = w.source && w.source !== host.id ? pages.find((p) => p.id === w.source && !p.trashed) : host
  if (!source?.db) return { error: 'Source unavailable' } as const
  const saved = w.view ? source.db.views.find((v) => v.id === w.view) : undefined
  if (w.view && !saved) return { error: 'Source view unavailable' } as const
  const fields = reportFields(source)
  const valid = (key: string) => !!fields.find((f) => f.name === key)
  if (
    (w.metric && !valid(w.metric)) ||
    (w.group && !valid(w.group)) ||
    filterRules(w.filters || []).some((f) => !valid(f.field))
  )
    return { error: 'Property unavailable' } as const
  let rows = pages.filter((p) => p.parent === source.id && p.kind === 'row' && !p.template && !p.trashed)
  if (saved) rows = savedRows(rows, saved, get)
  const common = (dashboard.filters || []).filter((node) =>
    filterRules([node]).every((f) =>
      fields.find(
        (s) => s.name === f.field && s.type === reportFields(host).find((x) => x.name === f.field)?.type,
      ),
    ),
  )
  if (common.length || search)
    rows = queryRows(
      rows,
      { filters: common, match: dashboard.match, rowOrder: rows.map((x) => x.id) },
      get,
      search,
    )
  if (w.filters?.length)
    rows = queryRows(rows, { filters: w.filters, match: w.match, rowOrder: rows.map((x) => x.id) }, get)
  return { source, rows, saved, common: common.length } as const
}
export function report(
  db: Source,
  view: View,
  pages: Summary[],
  search = '',
  widget?: string,
  bucket?: string,
  splitKey?: string,
) {
  const get = calculator(pages)
  const cards: Widget[] =
    view.type === 'dashboard'
      ? (view.widgets ?? initialWidgets(view))
      : [{ ...view, title: view.name, kind: 'chart', view: view.id, filters: undefined }]
  if (widget && !cards.some((w) => w.id === widget)) throw Error('Unknown widget.')
  return cards
    .filter((w) => !widget || widget === w.id)
    .map((w) => {
      const result = widgetRows(
        db,
        view.type === 'dashboard' ? view : { ...view, filters: [] },
        w,
        pages,
        get,
        search,
      )
      if (!result.rows) return { id: w.id, error: result.error }
      const { rows, source } = result
      const plot = w.kind === 'chart' ? series(source, rows, w, get, pages) : null
      if (plot?.exceedsLimit) throw Error('Narrow the view for running totals.')
      const point = plot?.data.findIndex((x) => x.key === bucket) ?? -1
      const chosen =
        splitKey !== undefined
          ? plot?.parts[point]?.find((x) => x.key === splitKey)?.rows
          : bucket === undefined
            ? rows
            : plot?.data[point]?.rows
      if (!chosen) throw Error('Choose a chart widget and one of its group keys.')
      return {
        id: w.id,
        title: w.title,
        source: source.id,
        kind: w.kind,
        count: rows.length,
        measure: w.metric ? w.measure || 'sum' : 'pages',
        value: metricValue(rows, w, get),
        groups: plot?.data.map(({ key, label, value, rows }, i) => ({
          key,
          label,
          value,
          count: rows.length,
          series: plot.parts[i]?.map((v) => ({
            key: v.key,
            label: v.label,
            value: v.value,
            count: v.rows.length,
          })),
        })),
        matching: chosen.length,
        rows: chosen.slice(0, 100).map((r) => ({
          id: r.id,
          title: r.title,
          rev: r.rev,
          value: w.metric ? stringValue(get(r, w.metric)) : undefined,
        })),
      }
    })
}
