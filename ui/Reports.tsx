import { useState, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  GripVertical,
  Maximize2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react'
import { type Page, type Summary, type Field, linkedUrl, stringValue, titleCase, uid } from '../core/types'
import {
  type Plot,
  type Widget,
  measures,
  chartTypes,
  periods,
  widgetTypes,
  initialWidgets,
  series,
  widgetRows,
} from '../core/reports'
import { Btn, Modal, FieldLabel, IconOf, run, useApp } from './common'
import { FilterBuilder } from './Filters'
import { type ViewProps, CardView, MapView, DateView } from './Views'
import './reports.css'
export function PlotSettings({
  value: v,
  fields,
  update,
  compact = false,
}: {
  value: Plot
  fields: Field[]
  update: (next: Partial<Plot>) => void
  compact?: boolean
}) {
  const group = fields.find((f) => f.name === v.group)
  const numeric = fields.find((f) => f.name === v.metric)
  const pick = (
    label: string,
    key: keyof Plot,
    options: readonly string[],
    empty?: string,
    initial?: string,
    names = false,
  ) => (
    <FieldLabel label={label}>
      <select
        aria-label={label}
        value={String(v[key] || initial || '')}
        onChange={(e) =>
          update({
            [key]: e.target.value,
            ...(key === 'metric'
              ? {
                  measure:
                    fields.find((f) => f.name === e.target.value)?.type === 'checkbox'
                      ? 'percent_checked'
                      : ['number', 'rollup', 'formula'].includes(
                            fields.find((f) => f.name === e.target.value)?.type || '',
                          )
                        ? 'sum'
                        : 'filled',
                }
              : {}),
          })
        }
      >
        {empty && <option value="">{empty}</option>}
        {options.map((s) => (
          <option value={s} key={s}>
            {names ? s : titleCase(s)}
          </option>
        ))}
      </select>
    </FieldLabel>
  )
  return (
    <div className="plot-settings">
      {!compact && pick('Chart style', 'chart', chartTypes, undefined, 'bars')}
      {pick(
        'Measure',
        'metric',
        fields.filter((f) => f.type !== 'button').map((f) => f.name),
        'Count pages',
        '',
        true,
      )}
      {numeric &&
        pick(
          'Calculation',
          'measure',
          measures.filter(
            (m) =>
              ['filled', 'unique'].includes(m) ||
              (['checked', 'percent_checked'].includes(m)
                ? numeric.type === 'checkbox'
                : ['number', 'formula', 'rollup'].includes(numeric.type)),
          ),
          undefined,
          'sum',
        )}
      {!compact && v.chart !== 'number' && (
        <>
          {group &&
            ['date', 'created_time', 'last_edited_time'].includes(group.type) &&
            pick('Date interval', 'period', periods, undefined, 'day')}
          {v.chart !== 'ring' &&
            pick(
              'Split by',
              'splitBy',
              fields
                .filter(
                  (f) =>
                    f.name !== v.group && ['checkbox', 'status', 'select', 'text', 'person'].includes(f.type),
                )
                .map((f) => f.name),
              'One series',
              '',
              true,
            )}
          {v.splitBy && v.chart !== 'line' && v.chart !== 'ring' && (
            <label>
              <input
                type="checkbox"
                checked={!!v.stacked}
                onChange={(e) => update({ stacked: e.target.checked })}
              />{' '}
              Stack columns
            </label>
          )}
          {pick('Sort values', 'rank', ['default', 'largest', 'smallest'], undefined, 'default')}
          <label className="field-check">
            <input
              type="checkbox"
              checked={!!v.cumulative}
              onChange={(e) => update({ cumulative: e.target.checked })}
            />
            Running total
          </label>
        </>
      )}
    </div>
  )
}
const palette = ['#327f74', '#568fc3', '#db9460', '#9982c5', '#cd6876', '#65abad', '#be9f5c']
type Data = ReturnType<typeof series>['data']
function Graph({
  data,
  style,
  select,
  total,
  format,
}: {
  data: Data
  style: Plot['chart']
  select: (n: number) => void
  total: number | null
  format: (v: number | null) => string
}) {
  const high = data.reduce((m, d) => Math.max(m, d.value || 0), 0),
    low = data.reduce((m, d) => Math.min(m, d.value || 0), 0)
  const span = high - low || 1
  const y = (n: number) => 18 + ((high - n) / span) * 174
  const step = 548 / (data.length || 1),
    x = (i: number) => 30 + step * (i + 0.5)
  const sum = data.reduce((s, v) => s + Math.max(0, v.value || 0), 0)
  let offset = 0
  const ring = style === 'ring' && low >= 0 && sum > 0
  if (style === 'number')
    return (
      <button className="plot-number" onClick={() => select(-1)}>
        {format(total)}
      </button>
    )
  return (
    <>
      {style === 'ring' && !ring && <small>Rings need positive values. Showing signed bars.</small>}
      {ring ? (
        <svg className="report-donut" viewBox="0 0 220 220">
          {data.map((item, i) => {
            const part = (100 * (item.value || 0)) / sum,
              start = offset
            offset += part
            return (
              <circle
                key={i}
                cx="110"
                cy="110"
                r="84"
                pathLength="100"
                transform="rotate(-90 110 110)"
                fill="none"
                stroke={palette[i % palette.length]}
                strokeWidth="36"
                strokeDasharray={part + ' ' + (100 - part)}
                strokeDashoffset={-start}
                onClick={() => select(i)}
              >
                <title>{item.label + ' · ' + format(item.value)}</title>
              </circle>
            )
          })}
          <text
            x="110"
            y="116"
            textAnchor="middle"
            fill="currentColor"
            fontSize={format(total).length > 9 ? 12 : 21}
            fontWeight="600"
          >
            {format(total)}
          </text>
        </svg>
      ) : (
        (style === 'columns' || style === 'line') && (
          <svg className="report-graphic" viewBox="0 0 610 223">
            {[0, 0.25, 0.5, 0.75, 1].map((part) => (
              <line
                key={part}
                x1="24"
                x2="586"
                y1={18 + 174 * part}
                y2={18 + 174 * part}
                stroke="currentColor"
                opacity=".09"
              />
            ))}
            <line x1="24" x2="586" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".35" />
            {style === 'line' && (
              <polyline
                stroke="#428f85"
                strokeWidth="2.5"
                fill="none"
                points={data.map((d, i) => x(i) + ',' + y(d.value || 0)).join(' ')}
              />
            )}
            {data.map((d, i) => (
              <g key={i} onClick={() => select(i)}>
                <title>{d.label + ' · ' + format(d.value)}</title>
                {style === 'line' ? (
                  <circle cx={x(i)} cy={y(d.value || 0)} r="5" fill="#348475" stroke="white" />
                ) : (
                  <rect
                    x={x(i) - step * 0.35}
                    y={y(Math.max(d.value || 0, 0))}
                    width={step * 0.7}
                    height={Math.max(1, Math.abs(y(d.value || 0) - y(0)))}
                    fill={palette[i % palette.length]}
                    rx="2"
                  />
                )}
                {i % Math.ceil(data.length / 7) === 0 && (
                  <text textAnchor="middle" fontSize="12" x={x(i)} y="213" fill="currentColor">
                    {d.label.slice(0, 10)}
                  </text>
                )}
              </g>
            ))}
          </svg>
        )
      )}
      <div className="plot-series">
        {data.map((d, i) => (
          <button
            key={i}
            title={d.label + ' · ' + d.rows.length + ' records'}
            className="plot-row"
            onClick={() => select(i)}
          >
            <i style={{ background: palette[i % palette.length] }} />
            <span className="truncate">{d.label}</span>
            <span className="plot-track">
              <b
                style={{
                  left: (100 * (Math.min(d.value || 0, 0) - low)) / span + '%',
                  width: (100 * Math.abs(d.value || 0)) / span + '%',
                  background: palette[i % palette.length],
                }}
              />
            </span>
            <strong>{format(d.value)}</strong>
          </button>
        ))}
      </div>
    </>
  )
}
function Results({
  db,
  rows,
  get,
  visible,
  table = false,
  beforePeek,
}: {
  beforePeek?: () => void
  db: Summary | Page
  rows: Summary[]
  get: ViewProps['get']
  visible: Field[]
  table?: boolean
}) {
  const { peek, byId } = useApp()
  const [max, more] = useState(40)
  const fields = visible.filter((f) => f.type !== 'button').slice(0, table ? 10 : 1)
  const display = (r: Summary, f: Field) => {
    const v = get(r, f.name)
    return f.type === 'relation' && Array.isArray(v)
      ? v.map((id) => byId.get(id)?.title || 'Unavailable').join(', ')
      : f.type === 'checkbox'
        ? v
          ? '✓'
          : '—'
        : stringValue(v)
  }
  return (
    <div className="report-table">
      {!rows.length ? (
        <p className="muted">No matching records</p>
      ) : (
        <table>
          {table && (
            <thead>
              <tr>
                <th>{db.db!.title}</th>
                {fields.map((f) => (
                  <th key={f.name}>{f.name}</th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {rows.slice(0, max).map((r) => (
              <tr
                key={r.id}
                onClick={() => {
                  beforePeek?.()
                  void peek(
                    r.id,
                    rows.map((r) => r.id),
                    'side',
                  )
                }}
              >
                <td>
                  <button>
                    <IconOf p={r} />
                    <span className="truncate">{r.title || 'Untitled'}</span>
                  </button>
                </td>
                {fields.map((f) => (
                  <td key={f.name} title={display(r, f)}>
                    {display(r, f)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > max && <Btn onClick={() => more(max + 60)}>Show more</Btn>}
    </div>
  )
}
function Chart({ db, view, rows, get, visible }: ViewProps) {
  const { pages, toast } = useApp()
  const [selection, select] = useState<number | null>(null)
  const [q, find] = useState('')
  const [limit, more] = useState(60)
  const [part, pickPart] = useState<{ i: number; key: string }>()
  const { data, total, exceedsLimit, parts, categories } = series(db, rows, view, get, pages)
  const point = part ? parts[part.i]?.find((c) => c.key === part.key) : undefined
  const picked =
    point && part
      ? { ...point, label: data[part.i].label + ' · ' + point.label }
      : selection === null
        ? null
        : selection < 0
          ? { label: 'All records', rows }
          : data[selection]
  const format = (v: number | null) =>
    v === null
      ? '—'
      : v.toLocaleString('en-GB', { maximumFractionDigits: 3 }) +
        (view.metric && view.measure === 'percent_checked' ? '%' : '')
  const title =
    (view.metric ? titleCase(view.measure || 'sum') + ' · ' + view.metric : 'Pages') +
    (view.group && view.chart !== 'number' ? ' by ' + view.group : '')
  const frame = useRef<HTMLDivElement>(null)
  const exportChart = async () => {
    try {
      const canvas = document.createElement('canvas')
      const lines = view.chart === 'number' ? [] : data
      const svg = frame.current?.querySelector('svg.report-graphic,svg.report-donut')
      const pic = svg ? 300 : 0
      if (svg && lines.length > limit) throw Error('Show all groups before exporting the graph.')
      if (lines.length > 240) throw Error('Narrow this view to 240 groups or fewer for a chart image.')
      canvas.width = 1680
      canvas.height = 2 * (128 + pic + lines.length * 30)
      const c = canvas.getContext('2d')!
      c.scale(2, 2)
      c.fillStyle = '#fff'
      c.fillRect(0, 0, 840, canvas.height / 2)
      c.fillStyle = '#173932'
      c.font = '600 23px -apple-system,sans-serif'
      c.fillText(title, 32, 46, 770)
      c.font = '16px -apple-system,sans-serif'
      c.fillText(format(total) + ' · ' + rows.length + ' records', 32, 79)
      if (svg) {
        const img = new Image()
        img.src =
          'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg))
        await img.decode()
        const size = view.chart === 'ring' ? 270 : 720
        c.drawImage(img, (840 - size) / 2, 96, size, 270)
      }
      const min = lines.reduce((v, d) => Math.min(v, d.value || 0), 0),
        max = lines.reduce((v, d) => Math.max(v, d.value || 0), 0)
      const px = 340 / (max - min || 1)
      lines.forEach((d, i) => {
        const y = pic + 112 + 30 * i
        c.fillStyle = '#1e2f30'
        c.textAlign = 'left'
        c.fillText(d.label, 32, y, 260)
        c.textAlign = 'right'
        c.fillText(format(d.value), 806, y, 123)
        c.fillStyle = palette[i % palette.length]
        c.fillRect(310 + (Math.min(0, d.value || 0) - min) * px, y - 13, Math.abs(d.value || 0) * px, 14)
      })
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done))
      if (!blob) throw Error('Could not save the chart.')
      if (await run('chartImage', { name: view.name, bytes: new Uint8Array(await blob.arrayBuffer()) }))
        toast('Chart saved')
    } catch (e) {
      toast((e as Error).message)
    }
  }
  if (exceedsLimit) return <p>Narrow this running total using a date interval or filter.</p>
  return (
    <div className="chart-view report-chart" ref={frame}>
      <div className="row-actions">
        <strong className="truncate">{title}</strong>
        <span className="spacer" />
        <Btn icon={Download} label="Export chart as PNG" onClick={exportChart} />
      </div>
      {data.length > limit && view.chart !== 'number' && (
        <small>
          Showing the first {limit} of {data.length} groups. The total includes all records.
        </small>
      )}
      {categories.length > 0 && categories.length <= 12 && (
        <Comparison
          data={data.slice(0, limit)}
          parts={parts}
          keys={categories}
          plot={view}
          choose={(i, key) => pickPart({ i, key })}
          format={format}
        />
      )}
      {categories.length > 12 && (
        <small>More than 12 series. Showing overall values only. Filter the view for a breakdown.</small>
      )}
      <Graph
        data={data.slice(0, limit)}
        style={categories.length && categories.length <= 12 ? 'bars' : view.chart || 'bars'}
        format={format}
        total={total}
        select={select}
      />
      {view.chart !== 'number' && data.length > limit && (
        <Btn onClick={() => more(limit + 120)}>Show more groups · {data.length - limit}</Btn>
      )}
      <button className="report-all" onClick={() => select(-1)}>
        View all {rows.length} records · {format(total)}
      </button>
      {picked && (
        <Modal
          title={picked.label + ' · ' + picked.rows.length + ' records'}
          width={820}
          close={() => {
            select(null)
            pickPart(undefined)
            find('')
          }}
        >
          <input
            className="report-search"
            placeholder="Find a record"
            value={q}
            onChange={(e) => find(e.target.value)}
          />
          <Results
            beforePeek={() => select(null)}
            db={db}
            rows={picked.rows.filter((r) => r.title.toLowerCase().includes(q.toLowerCase()))}
            get={get}
            visible={visible}
            table
          />
        </Modal>
      )}
    </div>
  )
}

function WidgetEditor({
  initial,
  host,
  save,
  close,
}: {
  initial: Widget
  host: ViewProps['db']
  save: (w: Widget) => void
  close: () => void
}) {
  const { pages } = useApp()
  const [w, set] = useState(initial)
  const patch = (data: Partial<Widget>) => set({ ...w, ...data })
  const source = w.source ? pages.find((p) => p.id === w.source) : host
  const fields = source?.db?.fields || []
  const views =
    source?.db?.views.filter((v) => v.type !== 'dashboard' && v.type !== 'combined' && v.type !== 'form') ||
    []
  return (
    <Modal
      title="Edit widget"
      width={570}
      close={close}
      footer={
        <>
          <Btn onClick={close}>Cancel</Btn>
          <Btn className="primary" disabled={!source?.db || !w.title.trim()} onClick={() => save(w)}>
            Keep widget
          </Btn>
        </>
      }
    >
      <FieldLabel label="Widget title">
        <input autoFocus value={w.title} onChange={(e) => patch({ title: e.target.value })} />
      </FieldLabel>
      <div className="plot-settings">
        <FieldLabel label="Database">
          <select
            aria-label="Database"
            value={w.source || ''}
            onChange={(e) =>
              patch({
                source: e.target.value || undefined,
                view: undefined,
                filters: [],
                metric: undefined,
                splitBy: undefined,
                measure: undefined,
                group: undefined,
              })
            }
          >
            <option value="">This database</option>
            {pages
              .filter((p) => p.db && p.id !== host.id && !p.trashed)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || 'Untitled'}
                </option>
              ))}
          </select>
        </FieldLabel>
        <FieldLabel label="Source view">
          <select
            aria-label="Source view"
            value={w.view || ''}
            onChange={(e) => {
              const v = views.find((v) => v.id === e.target.value)
              patch({
                view: v?.id,
                group: v?.group,
                metric: v?.metric,
                measure: v?.measure,
                chart: v?.chart,
                period: v?.period,
              })
            }}
          >
            <option value="">All records</option>
            {views.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </FieldLabel>
        <FieldLabel label="Display">
          <select
            aria-label="Display"
            value={w.kind}
            onChange={(e) =>
              patch({
                kind: e.target.value as Widget['kind'],
                chart: w.chart === 'number' ? 'bars' : w.chart,
              })
            }
          >
            {widgetTypes.map((t) => (
              <option key={t} value={t}>
                {titleCase(t)}
              </option>
            ))}
          </select>
        </FieldLabel>
        {['chart', 'board'].includes(w.kind) && (
          <FieldLabel label="Group by">
            <select value={w.group || ''} onChange={(e) => patch({ group: e.target.value })}>
              <option value="">All records</option>
              {fields.map((f) => (
                <option key={f.name}>{f.name}</option>
              ))}
            </select>
          </FieldLabel>
        )}
        <FieldLabel label="Width">
          <select
            value={w.width || 2}
            onChange={(e) => patch({ width: Number(e.target.value) as Widget['width'] })}
          >
            {['Quarter', 'Half', 'Three quarters', 'Full'].map((s, i) => (
              <option key={s} value={i + 1}>
                {s}
              </option>
            ))}
          </select>
        </FieldLabel>
        <FieldLabel label="Height">
          <select
            value={w.height || 1}
            onChange={(e) => patch({ height: Number(e.target.value) as Widget['height'] })}
          >
            {['Small', 'Medium', 'Large'].map((s, i) => (
              <option key={s} value={i + 1}>
                {s}
              </option>
            ))}
          </select>
        </FieldLabel>
      </div>
      {['number', 'chart'].includes(w.kind) && (
        <PlotSettings value={w} fields={fields} update={patch} compact={w.kind === 'number'} />
      )}
      <strong>Widget filters</strong>
      <FilterBuilder
        title={source?.db?.title || 'Name'}
        fields={fields}
        group={{ filters: w.filters || [], match: w.match || 'and' }}
        change={patch}
      />
    </Modal>
  )
}
function WidgetBody({ props, w, q }: { props: ViewProps; w: Widget; q: string }) {
  const { pages, nav } = useApp()
  const result = widgetRows(props.db, props.view, w, pages, props.get, q)
  if (!result.rows) return <p className="muted">{result.error} · Edit this widget to reconnect it.</p>
  const { source, rows, saved, common } = result
  const fields = source.db!.fields
  const type = w.kind === 'number' ? 'chart' : w.kind
  const child: ViewProps = {
    ...props,
    rows,
    db: { ...source, locked: true },
    view: {
      ...saved,
      ...w,
      name: w.title,
      type,
      chart: w.kind === 'number' ? 'number' : w.chart,
      date: saved?.date || fields.find((f) => f.type === 'date')?.name,
    },
    visible: saved?.visible ? saved.visible.flatMap((name) => fields.filter((f) => f.name === name)) : fields,
    editView: () => {},
  }
  return (
    <>
      <div className="widget-meta">
        <button onClick={() => nav(linkedUrl(source.id, saved?.id))} title="Open source" className="truncate">
          {source.title || 'Untitled'}
          {saved ? ' · ' + saved.name : ''} <ArrowUpRight size={12} />
        </button>
        <span className="spacer" />
        <span>
          {rows.length} rows{props.view.filters?.length ? ' · ' + common + ' global filters' : ''}
        </span>
      </div>
      <div className="widget-content">
        {type === 'chart' ? (
          <Chart {...child} />
        ) : type === 'gallery' || type === 'board' ? (
          <CardView {...child} />
        ) : type === 'timeline' || type === 'calendar' ? (
          <DateView {...child} />
        ) : type === 'map' ? (
          <MapView {...child} />
        ) : (
          <Results {...child} table={type === 'table'} />
        )}
      </div>
    </>
  )
}
export function ReportView({ search, ...props }: ViewProps & { search: string }) {
  const { db, view } = props
  const { update, toast } = useApp()
  const [draft, set] = useState<Widget[] | null>(null)
  const [editor, edit] = useState<Widget | null>(null)
  const [expanded, expand] = useState<string>()
  const rev = useRef(db.rev)
  const moving = useRef(-1)
  const [busy, wait] = useState(false)
  if (view.type === 'chart') return <Chart {...props} />
  const cards = draft ?? view.widgets ?? initialWidgets(view)
  const move = (i: number, to: number) => {
    if (i < 0 || to < 0 || to >= cards.length || i >= cards.length) return
    const next = cards.slice()
    next.splice(to, 0, ...next.splice(i, 1))
    set(next)
  }
  const save = async () => {
    if (!draft || busy) return
    wait(true)
    try {
      if (db.rev !== rev.current)
        throw Error('The database changed. Cancel and reopen the dashboard before editing.')
      await update(
        db.id,
        {
          db: {
            ...db.db!,
            views: db.db!.views.map((v) => (v.id === view.id ? { ...v, widgets: draft } : v)),
          },
        },
        rev.current,
      )
      set(null)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="reports">
      <div className="row-actions report-tools">
        <small className="muted">{cards.length} widgets · Use Filter and sort for shared properties</small>
        <span className="spacer" />
        {!db.locked &&
          (draft ? (
            <>
              <Btn
                icon={Plus}
                disabled={cards.length >= 48}
                onClick={() =>
                  edit({ id: uid(), title: 'New widget', kind: 'chart', group: view.group, width: 2 })
                }
              >
                Add widget
              </Btn>
              <Btn disabled={busy} onClick={() => set(null)}>
                Cancel
              </Btn>
              <Btn disabled={busy} icon={Check} className="primary" onClick={save}>
                Save dashboard
              </Btn>
            </>
          ) : (
            <Btn
              icon={Pencil}
              onClick={() => {
                rev.current = db.rev
                set(cards)
              }}
            >
              Edit dashboard
            </Btn>
          ))}
      </div>
      <div className="db-dashboard report-grid">
        {cards.map((w, i) => {
          const large = expanded === w.id
          return (
            <section
              className={'report-widget' + (large ? ' expanded' : '')}
              style={{
                gridColumn: 'span ' + (large ? 4 : w.width || 2),
                height: large ? 600 : (w.height || 1) * 165 + 126,
              }}
              key={w.id}
              onDragOver={(e) => {
                if (draft && moving.current >= 0) e.preventDefault()
              }}
              onDrop={(e) => {
                if (draft && moving.current >= 0) {
                  e.preventDefault()
                  move(moving.current, i)
                  moving.current = -1
                }
              }}
            >
              <header>
                {draft && (
                  <button
                    draggable
                    onDragStart={(e) => {
                      moving.current = i
                      e.dataTransfer.setData('text/folio-widget', w.id)
                    }}
                    onDragEnd={() => (moving.current = -1)}
                  >
                    <GripVertical size={15} />
                  </button>
                )}
                <strong className="truncate" title={w.title}>
                  {w.title}
                </strong>
                <span className="spacer" />
                {draft ? (
                  <>
                    <Btn
                      icon={ArrowUp}
                      disabled={!i}
                      label="Move widget earlier"
                      onClick={() => move(i, i - 1)}
                    />
                    <Btn
                      icon={ArrowDown}
                      disabled={i === cards.length - 1}
                      label="Move widget later"
                      onClick={() => move(i, i + 1)}
                    />
                    <Btn icon={Pencil} label="Edit widget" onClick={() => edit(w)} />
                    <Btn
                      icon={Copy}
                      disabled={cards.length >= 48}
                      label="Duplicate widget"
                      onClick={() => set([...cards, { ...w, id: uid(), title: w.title + ' copy' }])}
                    />
                    <Btn
                      icon={Trash2}
                      label="Remove widget"
                      onClick={() => set(cards.filter((c) => c.id !== w.id))}
                    />
                  </>
                ) : (
                  <Btn
                    icon={large ? X : Maximize2}
                    label={large ? 'Collapse widget' : 'Expand widget'}
                    onClick={() => expand(large ? undefined : w.id)}
                  />
                )}
              </header>
              <WidgetBody props={props} w={w} q={search} />
            </section>
          )
        })}
      </div>
      {editor && (
        <WidgetEditor
          host={db}
          initial={editor}
          close={() => edit(null)}
          save={(w) => {
            set(cards.some((c) => c.id === w.id) ? cards.map((c) => (c.id === w.id ? w : c)) : [...cards, w])
            edit(null)
          }}
        />
      )}
    </div>
  )
}
function Comparison({
  data,
  parts,
  keys,
  plot,
  choose,
  format,
}: {
  data: Data
  parts: ReturnType<typeof series>['parts']
  keys: string[]
  plot: Plot
  choose: (i: number, key: string) => void
  format: (value: number | null) => string
}) {
  const line = plot.chart === 'line',
    stacked = !line && plot.stacked
  const colour = (i: number) => [...palette, '#be6188', '#6873c2', '#9d714e', '#5d954f', '#457a93'][i]
  let min = 0,
    max = 0
  const step = 605 / Math.max(1, data.length),
    w = (step * 0.76) / (stacked ? 1 : keys.length)
  const cells = data.map((d, i) => {
    let up = 0,
      down = 0
    return keys.map((k, j) => {
      const point = parts[i].find((p) => p.key === k)
      if (!point || point.value === null) return
      const amount = point.value,
        base = stacked ? (amount >= 0 ? up : down) : 0,
        end = base + amount
      if (amount < 0) down = end
      else up = end
      min = Math.min(min, end)
      max = Math.max(max, end)
      const x = 66 + (i + 0.5) * step + (line || stacked ? 0 : (j - (keys.length - 1) / 2) * w)
      return { x, base, end, amount, k, j, i, label: d.label + ' · ' + point.label + ' · ' + format(amount) }
    })
  })
  const y = (n: number) => 182 - ((n - min) * 160) / (max - min || 1)
  return (
    <div className="comparison">
      <svg
        className="report-graphic"
        viewBox="0 0 690 285"
        role="group"
        aria-label={'Breakdown by ' + plot.splitBy}
      >
        {[...new Set([max, 0, min])].map((n) => (
          <g key={n}>
            <line x1="66" x2="671" y1={y(n)} y2={y(n)} stroke="#819598" strokeOpacity=".45" />
            <text x="60" y={y(n) + 4} textAnchor="end" fill="#809496" fontSize="11">
              {format(n)}
            </text>
          </g>
        ))}
        {line &&
          keys.map((k, j) => (
            <path
              key={k}
              stroke={colour(j)}
              strokeWidth="2.4"
              fill="none"
              d={cells
                .map((r, i) => (r[j] ? (cells[i - 1]?.[j] ? 'L' : 'M') + r[j]!.x + ' ' + y(r[j]!.end) : ''))
                .join(' ')}
            />
          ))}
        {cells.flat().map(
          (p) =>
            p && (
              <g
                key={p.i + '-' + p.j}
                fill={colour(p.j)}
                role="button"
                tabIndex={0}
                aria-label={p.label}
                style={{ cursor: 'pointer' }}
                onClick={() => choose(p.i, p.k)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') choose(p.i, p.k)
                }}
              >
                <title>{p.label}</title>
                {line ? (
                  <circle cx={p.x} cy={y(p.end)} r="4.6" />
                ) : (
                  <rect
                    x={p.x - w * 0.46}
                    width={w * 0.92}
                    y={Math.min(y(p.base), y(p.end))}
                    height={Math.max(1, Math.abs(y(p.end) - y(p.base)))}
                    rx="1"
                  />
                )}
              </g>
            ),
        )}
        {data.map(
          (d, i) =>
            i % Math.ceil(data.length / 7) === 0 && (
              <text
                key={i}
                x={66 + (i + 0.5) * step}
                y="203"
                fontSize="11"
                textAnchor="middle"
                fill="#819598"
              >
                {d.label.slice(0, 11)}
              </text>
            ),
        )}
        {keys.map((k, j) => (
          <g
            key={k}
            transform={'translate(' + (48 + 163 * (j % 4)) + ' ' + (225 + 19 * Math.floor(j / 4)) + ')'}
          >
            <circle r="5" fill={colour(j)} />
            <text x="11" y="4" fontSize="12" fill="#819598">
              {(k || 'Empty').slice(0, 20)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  )
}
