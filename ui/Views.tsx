import { coverPosition } from '../core/art'
import React, { useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MapPin, Plus } from 'lucide-react'
import {
  addDays,
  computedTypes,
  linkedUrl,
  stringValue,
  today,
  type Field,
  type Page,
  type Summary,
  type Values,
  type View,
} from '../core/types'
import { groupEdit, highlight } from '../core/arrange'
import { calculator, groupRows, aggregate } from '../core/compute'
import { Btn, Empty, IconOf, PageLink, Pop, Row, Tag, colour, coverUrl, useApp, when } from './common'
import { rescheduled, calendarFinalDay, dateParts, moveDate, type CalEntry } from '../core/dates'
export interface ViewProps {
  db: Page | Summary
  rows: Summary[]
  view: View
  visible: Field[]
  get: ReturnType<typeof calculator>
  newRow: (props?: Values, title?: string, open?: boolean) => Promise<Page>
  editView: (v: Partial<View>) => void
}
import { Timeline } from './Timeline'
const calKey = ({ p, field, mark }: CalEntry) => JSON.stringify([p.id, field, mark?.block, mark?.ordinal])
const calOpen = ({ p, mark }: CalEntry) => (mark ? linkedUrl(p.id, undefined, mark.block) : p.id)
const calTitle = ({ p, field, mark, date, end }: CalEntry) =>
  field + ' · ' + (p.title || 'Untitled') + ' · ' + (mark?.label || date) + (end ? ' → ' + end : '')
function Agenda({ entries, month }: { entries: CalEntry[]; month: string }) {
  const { nav, byId } = useApp()
  const start = month.slice(0, 8) + '01'
  const visible = entries.filter(
    (i) =>
      i.date.slice(0, 7) <= month.slice(0, 7) &&
      calendarFinalDay(i.date, i.end, i.p.kind === 'event') >= start,
  )
  if (!visible.length)
    return (
      <Empty title="Nothing scheduled this month" icon={CalendarDays}>
        Choose another date or change your filters.
      </Empty>
    )
  return (
    <div className="calendar-agenda" aria-label="Monthly agenda">
      {visible.map((item, index) => {
        const { p, field, date, end, mark } = item
        const day = date.slice(0, 10)
        const last = calendarFinalDay(date, end, p.kind === 'event')
        const clock = date.includes('T') ? date.slice(11, 16) : 'All day'
        const until = last !== day ? ' → ' + when(last) : end?.includes('T') ? ' – ' + end.slice(11, 16) : ''
        const heading = !index || visible[index - 1].date.slice(0, 10) !== day
        const group = byId.get(p.parent || '')?.title
        return (
          <React.Fragment key={calKey(item)}>
            {heading && (
              <h4>
                {day < start ? 'Started ' : ' '}
                {when(day, {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                  ...(day.slice(0, 4) !== month.slice(0, 4) ? { year: 'numeric' } : {}),
                })}
              </h4>
            )}
            <button
              type="button"
              className="agenda-row"
              onClick={(e) => nav(calOpen(item), e.altKey && e.shiftKey ? 'window' : e.metaKey)}
              title={calTitle(item)}
            >
              <span className="agenda-time">
                {clock + until}
                {mark?.zone && <small>{mark.zone}</small>}
              </span>
              <IconOf p={p} />
              <span className="truncate">
                {p.title || 'Untitled'}
                {group && <small className="truncate">{group}</small>}
              </span>
              <span className={'tag truncate ' + colour(field)}>{field}</span>
            </button>
          </React.Fragment>
        )
      })}
    </div>
  )
}
export function CalendarView({
  events,
  add,
  initial,
  marks,
}: {
  marks?: { marked: boolean; include: (v: boolean) => void }
  events: CalEntry[]
  add?: (date: string) => void
  initial?: string
}) {
  const { nav, update, byId } = useApp()
  const drag = useRef<{ p: Summary; field: string; from: string; date: string } | null>(null)
  const [month, set] = useState(initial || today()),
    [mode, chooseMode] = useState<'Month' | 'Week' | 'Agenda'>('Month'),
    [query, filter] = useState(''),
    week = mode === 'Week',
    [hover, over] = useState('')
  const centre = new Date(month + 'T12:00:00'),
    first = week ? month : month.slice(0, 8) + '01'
  const start = addDays(first, -((new Date(first + 'T12:00:00').getDay() + 6) % 7))
  const shift = (n: number) =>
    set(week ? addDays(month, 7 * n) : today(new Date(centre.getFullYear(), centre.getMonth() + n, 1)))
  const grid = Array.from({ length: week ? 7 : 42 }, (_, i) => addDays(start, i))
  const all = new Map<string, CalEntry[]>()
  const needle = query.trim().toLocaleLowerCase('en-GB')
  const matching = needle
    ? events.filter((e) =>
        [calTitle(e), byId.get(e.p.parent || '')?.title, stringValue(e.p.props.Location)]
          .join(' ')
          .toLocaleLowerCase('en-GB')
          .includes(needle),
      )
    : events
  matching.forEach((item) => {
    const first = item.date.slice(0, 10),
      last = calendarFinalDay(item.date, item.end, item.p.kind === 'event')
    if (first > grid.at(-1)! || last < grid[0]) return
    for (const key of grid) {
      if (key < first || key > last) continue
      if (!all.has(key)) all.set(key, [])
      all.get(key)!.push(item)
    }
  })
  return (
    <div className="calendar">
      {marks && (
        <div className="cal-filters">
          <input
            type="search"
            aria-label="Filter calendar"
            placeholder="Filter by title, place or database"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
          <label>
            <input type="checkbox" checked={marks.marked} onChange={(e) => marks.include(e.target.checked)} />
            Include date mentions
          </label>
        </div>
      )}
      <div className="section-head cal-head">
        <h3>
          {week
            ? when(grid[0]) + ' – ' + when(grid[6], { day: 'numeric', month: 'short', year: 'numeric' })
            : when(month, { month: 'long', year: 'numeric' })}
        </h3>
        <span className="spacer" />
        <div className="cal-modes">
          {(['Month', 'Week', 'Agenda'] as const).map((m) => (
            <Btn key={m} aria-pressed={m === mode} onClick={() => chooseMode(m)}>
              {m}
            </Btn>
          ))}
        </div>
        <input
          aria-label="Jump to date"
          className="cal-jump"
          type="date"
          min="1000-01-01"
          max="9999-12-31"
          value={month}
          onChange={(e) => {
            if (e.target.value.length === 10 && e.target.validity.valid) set(e.target.value)
          }}
        />
        <Btn label="Previous" icon={ChevronLeft} onClick={() => shift(-1)} />
        <Btn onClick={() => set(today())}>Today</Btn>
        <Btn label="Next" icon={ChevronRight} onClick={() => shift(1)} />
      </div>
      {mode === 'Agenda' ? (
        <Agenda entries={matching} month={month} />
      ) : (
        <div className="calendar-grid">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
            <div key={d} className="weekday">
              {d}
            </div>
          ))}
          {grid.map((date) => {
            const day = all.get(date) || []
            return (
              <div
                key={date}
                className={
                  'day ' +
                  (week ? 'week ' : '') +
                  (date.slice(0, 7) !== month.slice(0, 7) ? 'off ' : '') +
                  (date === today() ? 'today ' : date === month ? 'selected-day ' : '') +
                  (hover === date ? 'drop' : '')
                }
                onDragOver={(e) => {
                  if (drag.current && e.dataTransfer.types.includes('application/folio-date')) {
                    e.preventDefault()
                    over(date)
                  }
                }}
                onDragLeave={() => over('')}
                onDrop={(e) => {
                  over('')
                  if (!drag.current) return
                  const { p, field, from, date: original } = drag.current
                  drag.current = null
                  if (from === date) return
                  e.preventDefault()
                  void update(p.id, { props: rescheduled(p, field, moveDate(from, date, original)) }, p.rev)
                }}
              >
                <div className="day-head">
                  <span>{Number(date.slice(8))}</span>
                  {add && <Btn icon={Plus} label={'Add on ' + date} size={13} onClick={() => add(date)} />}
                </div>
                {day.slice(0, week ? 40 : 3).map((item) => {
                  const { p, date: d, field, mark } = item
                  return (
                    <button
                      key={calKey(item)}
                      title={calTitle(item)}
                      draggable={!mark && !p.locked && !byId.get(p.parent ?? '')?.locked}
                      onDragStart={(e) => {
                        if (mark) {
                          e.preventDefault()
                          return
                        }
                        drag.current = { p, field, from: date, date: d }
                        e.dataTransfer.setData('application/folio-date', p.id)
                      }}
                      onDragEnd={() => {
                        drag.current = null
                        over('')
                      }}
                      className={
                        'cal-event truncate ' + colour(stringValue(p.props.Status) || p.parent || '')
                      }
                      onClick={(e) => nav(calOpen(item), e.altKey && e.shiftKey ? 'window' : e.metaKey)}
                    >
                      {mark ? '@ ' : ''}
                      {d.slice(0, 10) !== date ? '↳ ' : d.includes('T') ? d.slice(11, 16) + ' ' : ''}
                      {p.title || 'Untitled'}
                    </button>
                  )
                })}
                {day.length > (week ? 40 : 3) && (
                  <Pop
                    plain
                    align="left"
                    className="cal-more"
                    width={295}
                    trigger={'+' + (day.length - (week ? 40 : 3)) + ' more'}
                  >
                    {(close) => (
                      <>
                        {day.map((i) => (
                          <Row
                            key={calKey(i)}
                            onClick={() => {
                              close()
                              void nav(calOpen(i))
                            }}
                          >
                            {i.mark ? '@ ' + (i.mark.time || '') + ' ' : ''}
                            {i.p.title || 'Untitled'}
                          </Row>
                        ))}
                      </>
                    )}
                  </Pop>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
export function DateView({ db, rows, view, get, newRow }: ViewProps) {
  const field = view.date || db.db!.fields.find((f) => f.type === 'date')?.name
  if (!field)
    return (
      <Empty icon={CalendarDays} title="Add a date property">
        Use Properties to add a date, then choose it in view settings.
      </Empty>
    )
  const events = rows
    .map((p) => ({ p, field, ...dateParts(stringValue(get(p, field))) }))
    .filter((e) => e.date && !isNaN(Date.parse(e.date)))
  const undated = rows.filter((p) => !get(p, field))
  if (view.type === 'calendar')
    return (
      <>
        <CalendarView events={events} add={db.locked ? undefined : (date) => newRow({ [field]: date })} />
        {!!undated.length && (
          <details className="unscheduled">
            <summary>{undated.length} without a date</summary>
            {undated.map((p) => (
              <PageLink key={p.id} id={p.id} />
            ))}
          </details>
        )}
      </>
    )
  return (
    <>
      <Timeline {...{ events, db, get, view }} />
      <details className="unscheduled">
        <summary>{undated.length} unscheduled</summary>
        {undated.map((p) => (
          <PageLink key={p.id} id={p.id} />
        ))}
      </details>
    </>
  )
}
function Card({
  p,
  visible,
  get,
  open,
  tint = '',
  drag,
  gallery = false,
}: {
  p: Summary
  visible: Field[]
  get: ViewProps['get']
  open: (id: string, e: React.MouseEvent) => void
  gallery?: boolean
  tint?: string
  drag?: (active: boolean) => void
}) {
  const { byId } = useApp(),
    art = p.cover || p.image
  return (
    <button
      className={'db-card ' + (gallery ? 'gallery-card' : '') + tint}
      draggable={!!drag && !p.locked}
      onDragEnd={() => drag?.(false)}
      onDragStart={(e) => {
        drag?.(true)
        e.dataTransfer.setData('application/folio-row', p.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      onClick={(e) => open(p.id, e)}
    >
      {gallery &&
        (art ? (
          <div
            className="gallery-art"
            style={{
              backgroundImage: 'url("' + coverUrl(art) + '")',
              backgroundPosition: p.cover ? coverPosition(p.coverFocus) : 'center',
            }}
          />
        ) : (
          <div className="gallery-preview">{p.preview || <IconOf p={p} size={36} />}</div>
        ))}
      <div className="card-title">
        {p.icon && <IconOf p={p} size={17} />}
        {p.title || 'Untitled'}
      </div>
      <div className="card-props">
        {visible
          .filter((f) => get(p, f.name) != null && stringValue(get(p, f.name)) !== '')
          .slice(0, 5)
          .map((f) => {
            const v = get(p, f.name)
            if (f.type === 'select' || f.type === 'status')
              return (
                <Tag key={f.name} value={v} dot={f.type === 'status'} shade={f.colours?.[stringValue(v)]} />
              )
            if (f.type === 'multi_select' && Array.isArray(v))
              return v.map((o) => <Tag key={f.name + o} value={o} />)
            const display =
              f.type === 'relation' && Array.isArray(v)
                ? v.map((id) => byId.get(id)?.title).join(', ')
                : f.type === 'date'
                  ? when(stringValue(v))
                  : stringValue(v)
            return (
              <span key={f.name} className="card-data truncate" title={f.name + ' · ' + display}>
                {f.type === 'date' && <CalendarDays size={12} />}
                {display}
              </span>
            )
          })}
      </div>
    </button>
  )
}
export function CardView({ db, rows, view, get, visible, newRow }: ViewProps) {
  const { update, byId, peek, nav } = useApp(),
    [target, set] = useState<string | null>(null)
  const dragging = useRef<{ p: Summary; from: string } | null>(null)
  const show = (id: string, e: React.MouseEvent) =>
    e.altKey && e.shiftKey
      ? nav(id, 'window')
      : e.metaKey
        ? nav(id, true)
        : peek(
            id,
            rows.map((r) => r.id),
            e.altKey ? 'centre' : view.openIn,
          )
  if (view.type === 'gallery')
    return (
      <div className="gallery-grid">
        {rows.map((p) => (
          <Card key={p.id} {...{ p, visible, get }} open={show} gallery tint={highlight(view, p, get)} />
        ))}
        {!db.locked && (
          <button className="gallery-add" onClick={() => newRow()}>
            <Plus size={16} />
            New page
          </button>
        )}
      </div>
    )
  const field = db.db!.fields.find((f) => f.name === view.group)
  const grouped = groupRows(rows, field, get, view)
  const writable = field && !db.locked && !computedTypes.includes(field.type)
  const changes = (key: string) => groupEdit(field, key)
  return (
    <div className="board horizontal">
      {grouped.map(([key, items]) => (
        <div
          key={key}
          className={'column ' + (target === key ? 'drag-target' : '')}
          onDragOver={(e) => {
            if (dragging.current && writable && e.dataTransfer.types.includes('application/folio-row')) {
              e.preventDefault()
              set(key)
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) set(null)
          }}
          onDrop={(e) => {
            e.preventDefault()
            set(null)
            const moved = dragging.current
            dragging.current = null
            if (moved && writable && moved.from !== key && moved.p.parent === db.id)
              void update(moved.p.id, { props: groupEdit(field, key, moved.from, moved.p) }, moved.p.rev)
          }}
        >
          <div className="column-title">
            <Tag
              value={byId.get(key)?.title || key || 'No ' + (field?.name || 'group')}
              dot
              shade={field?.colours?.[key]}
            />
            <small>{items.length}</small>
            <span className="spacer" />
            {!db.locked && (
              <Btn label={'New in ' + key} icon={Plus} size={15} onClick={() => newRow(changes(key))} />
            )}
          </div>
          {items.map((p) => (
            <Card
              key={p.id}
              p={p}
              get={get}
              open={show}
              tint={highlight(view, p, get)}
              drag={
                writable
                  ? (active) => {
                      dragging.current = active ? { p, from: key } : null
                      if (!active) set(null)
                    }
                  : undefined
              }
              visible={visible.filter((f) => f.name !== field?.name)}
            />
          ))}
          {!db.locked && (
            <Btn className="board-add" icon={Plus} onClick={() => newRow(changes(key))}>
              New page
            </Btn>
          )}
        </div>
      ))}
    </div>
  )
}
export function ChartView({ db, rows, view, get, visible, newRow }: ViewProps) {
  const group = db.db!.fields.find((f) => f.name === view.group)
  const groups = groupRows(rows, group, get, view)
  const values = groups.map(([name, list]) => ({
    label: name || 'Empty',
    value: view.metric
      ? Number(
          aggregate(
            list.map((p) => get(p, view.metric!)),
            'sum',
          ),
        )
      : list.length,
  }))
  const total = values.reduce((s, v) => s + v.value, 0),
    max = Math.max(...values.map((v) => Math.abs(v.value)), 1)
  const palette = ['#5390ca', '#59a58a', '#db9460', '#9982c5', '#d07784', '#62adb0', '#cba44e']
  let offset = 0
  const stops = values
    .map(({ value }, i) => {
      const old = offset
      offset += (100 * value) / (total || 1)
      return palette[i % palette.length] + ' ' + old + '% ' + offset + '%'
    })
    .join(', ')
  const chart = (
    <div className="chart-view">
      <h3>
        {view.metric || 'Pages'} by {group?.name || 'group'}
      </h3>
      {view.chart === 'ring' && (
        <div className="ring" style={{ background: 'conic-gradient(' + stops + ')' }}>
          <span>{total.toLocaleString('en-GB')}</span>
        </div>
      )}
      {view.chart === 'line' && (
        <svg viewBox="0 0 600 160" className="line-chart">
          <polyline
            fill="none"
            stroke="#4d91c8"
            strokeWidth="3"
            points={values
              .map(({ value }, i) =>
                [10 + (i * 580) / (values.length - 1 || 1), 150 - (value / max) * 140].join(','),
              )
              .join(' ')}
          />
        </svg>
      )}
      {values.map(({ label, value }, i) => (
        <div key={label} className="bar">
          <span className="truncate" title={label}>
            {label}
          </span>
          <div>
            <b
              style={{
                width: (view.chart === 'ring' ? 3 : (100 * Math.abs(value)) / max) + '%',
                background: palette[i % palette.length],
              }}
            />
          </div>
          <strong>{value.toLocaleString('en-GB')}</strong>
        </div>
      ))}
    </div>
  )
  if (view.type === 'chart') return chart
  return (
    <div className="db-dashboard">
      <div className="db-metric">
        <span>Total pages</span>
        <b>{rows.length}</b>
      </div>
      <div className="db-metric">
        <span>{group?.name || 'Groups'}</span>
        <b>{groups.filter(([, items]) => items.length).length}</b>
      </div>
      <div className="db-metric">
        <span>{view.metric || 'Edited today'}</span>
        <b>{view.metric ? total : rows.filter((p) => p.updated.slice(0, 10) === today()).length}</b>
      </div>
      {chart}
      <div className="chart-view">
        <h3>Latest updates</h3>
        {[...rows]
          .sort((a, b) => b.updated.localeCompare(a.updated))
          .slice(0, 10)
          .map((p) => (
            <PageLink id={p.id} key={p.id} hint={<small>{when(p.updated)}</small>} />
          ))}
      </div>
    </div>
  )
}
export function MapView({ rows, db, get }: ViewProps) {
  const { nav } = useApp(),
    fields = db.db!.fields
  const field = (pattern: RegExp) => fields.find((f) => pattern.test(f.name))?.name || ''
  const lat = field(/^(lat|latitude)$/i),
    lng = field(/^(lng|lon|longitude)$/i)
  const coords = rows
    .map((p) => ({ p, a: get(p, lat), b: get(p, lng) }))
    .filter((r) => lat && lng && r.a != null && r.b != null && Math.abs(+r.a) <= 90 && Math.abs(+r.b) <= 180)
  return (
    <div>
      <div className="world-map">
        {coords.map(({ p, a, b }) => (
          <button
            key={p.id}
            title={p.title}
            style={{ left: ((Number(b) + 180) / 360) * 100 + '%', top: ((90 - Number(a)) / 180) * 100 + '%' }}
            onClick={() => nav(p.id)}
          >
            <MapPin size={19} />
          </button>
        ))}
      </div>
      {!coords.length ? (
        <p className="muted">
          Add number properties named Latitude and Longitude to plot pages on this offline map.
        </p>
      ) : (
        coords.map(({ p, a, b }) => (
          <PageLink
            key={p.id}
            id={p.id}
            hint={
              <small>
                {a}, {b}
              </small>
            }
          />
        ))
      )}
    </div>
  )
}
