import { useState, useRef } from 'react'
import { ChevronLeft, ChevronRight, PanelLeft } from 'lucide-react'
import { addDays, stringValue, today, type Summary, type Values } from '../core/types'
import { changeSpan } from '../core/dates'
import { Btn, colour, useApp, when } from './common'
import type { ViewProps } from './Views'

type Span = { date: string; end: string }
type Entry = Span & { p: Summary; field: string }
type Props = Pick<ViewProps, 'view' | 'db' | 'get'> & { events: Entry[] }
type Side = 'start' | 'end' | 'both'
type Scale = 'week' | 'month' | 'quarter' | 'year'
function offset(date: string, first: string) {
  return Math.round((Date.parse(date.slice(0, 10)) - Date.parse(first)) / 864e5)
}
function daysInView(date: string, scale: Scale) {
  const d = new Date(date + 'T12:00')
  const y = d.getFullYear(),
    m = d.getMonth()
  if (scale === 'week') {
    const first = addDays(date, -((d.getDay() + 6) % 7))
    return {
      first,
      period: 7,
      step: (n: number) => addDays(first, n * 7),
      title:
        when(first) + ' – ' + when(addDays(first, 6), { year: 'numeric', month: 'short', day: 'numeric' }),
      width: 98,
    }
  }
  const span = scale === 'month' ? 1 : scale === 'quarter' ? 3 : 12
  const start = Math.floor(m / span) * span
  const first = today(new Date(y, start, 1))
  const step = (n: number) => today(new Date(y, start + n * span, 1))
  const title =
    scale === 'month'
      ? when(first, { month: 'long', year: 'numeric' })
      : scale === 'quarter'
        ? 'Q' + (start / 3 + 1) + ' · ' + y
        : String(y)
  return { first, period: offset(step(1), first), step, title, width: span === 1 ? 26 : span === 3 ? 12 : 5 }
}
export function Timeline({ events, db, view, get }: Props) {
  const [scale, rescale] = useState<Scale>('month')
  const [date, jump] = useState(today())
  const [names, show] = useState(true)
  const { first, period, step, title, width } = daysInView(date, scale)
  const days = Array.from({ length: period }, (_, i) => addDays(first, i))
  const current = offset(today(), first)
  return (
    <div className="timeline">
      <div className="section-head">
        <Btn icon={PanelLeft} label={names ? 'Hide titles' : 'Show titles'} onClick={() => show(!names)} />
        <h3>{title}</h3>
        <span className="spacer" />
        <select aria-label="Time scale" value={scale} onChange={(e) => rescale(e.target.value as Scale)}>
          <option value="week">Week</option>
          <option value="month">Month</option>
          <option value="quarter">Quarter</option>
          <option value="year">Year</option>
        </select>
        <Btn label={'Previous ' + scale} icon={ChevronLeft} onClick={() => jump(step(-1))} />
        <Btn onClick={() => jump(today())}>Today</Btn>
        <Btn label={'Next ' + scale} icon={ChevronRight} onClick={() => jump(step(1))} />
      </div>
      <div className="horizontal">
        <div
          className={'time-wrap ' + (names ? '' : 'hide-names')}
          style={
            {
              '--days': period,
              '--day-width': width + 'px',
              '--today': current >= 0 && current < period ? current : -1,
            } as React.CSSProperties
          }
        >
          <div className="time-row">
            <strong>{db.db!.title}</strong>
            <div className="time-days">
              {days.map((day, i) => {
                let size = 1,
                  text = String(+day.slice(8))
                if (scale === 'week') text = when(day, { weekday: 'short', day: 'numeric' })
                if (scale === 'quarter') {
                  if (i % 7 !== 0) return null
                  size = Math.min(7, period - i)
                  text = size >= 5 ? when(day) : ''
                }
                if (scale === 'year') {
                  if (!day.endsWith('-01')) return null
                  size = new Date(+day.slice(0, 4), +day.slice(5, 7), 0).getDate()
                  text = when(day, { month: 'long' })
                }
                return (
                  <span
                    key={day}
                    style={{ gridColumn: i + 1 + ' / span ' + size }}
                    className={current >= i && current < i + size ? 'accent' : ''}
                  >
                    {text}
                  </span>
                )
              })}
            </div>
          </div>
          {events.map((ev) => {
            const key = view.end && view.end !== ev.field && !ev.end ? view.end : ''
            const second = key ? stringValue(get(ev.p, key)) : ''
            const useEnd =
              !!key &&
              !second.includes('/') &&
              (!second || (second >= ev.date && second.includes('T') === ev.date.includes('T')))
            return (
              <Track
                key={ev.p.id}
                {...ev}
                end={useEnd ? second : ev.end}
                second={useEnd ? key : ''}
                locked={ev.p.locked || db.locked}
                {...{ first, period, jump }}
              />
            )
          })}
          {!events.length && <div className="muted">No scheduled pages</div>}
        </div>
      </div>
    </div>
  )
}
function Track({
  p,
  date,
  end,
  field,
  second,
  first,
  period,
  locked,
  jump,
}: Entry & { second: string; first: string; period: number; locked?: boolean; jump: (s: string) => void }) {
  const { nav, update, toast } = useApp()
  const [preview, set] = useState<Span | null>(null)
  const moving = useRef<{ x: number; side: Side; pixels: number; days: number } | null>(null)
  const save = async (next: Span) => {
    if (locked || (next.date === date && next.end === end)) return
    const props: Values = { [field]: second || !next.end ? next.date : next.date + '/' + next.end }
    if (second && next.end) props[second] = next.end
    const saved = await update(p.id, { props }, p.rev)
    if (saved)
      toast(
        'Rescheduled ' + (p.title || 'page'),
        () =>
          void update(
            p.id,
            { props: Object.fromEntries(Object.keys(props).map((k) => [k, p.props[k] ?? null])) },
            saved.rev,
          ),
      )
  }
  const span = preview || { date, end }
  const start = offset(span.date, first)
  const finish = Math.max(start, offset(span.end || span.date, first))
  const title = span.date + (span.end ? ' → ' + span.end : '')
  const side = finish < 0 ? 'left' : start >= period ? 'right' : ''
  const resizing = (e: React.PointerEvent<HTMLButtonElement>) => {
    const action = moving.current
    if (!action) return
    const days = Math.round((e.clientX - action.x) / action.pixels)
    if (days === action.days) return
    action.days = days
    set(days ? changeSpan(date, end, action.side, days) : null)
  }
  return (
    <div className="time-row">
      <button className="left truncate" onClick={() => nav(p.id)}>
        {p.title || 'Untitled'}
      </button>
      <div className="time-days">
        {side && !moving.current ? (
          <button className={'time-jump ' + side} title={'Jump to ' + title} onClick={() => jump(date)}>
            {side === 'left' ? '← ' : ''}
            {when(date, { day: 'numeric', month: 'short', year: 'numeric' })}
            {side === 'right' ? ' →' : ''}
          </button>
        ) : (
          <button
            className={
              'time-bar ' +
              colour(stringValue(p.props.Status) || 'In progress') +
              (preview ? ' resizing' : '')
            }
            aria-label={p.title + ' · ' + title}
            title={
              title +
              (locked
                ? ''
                : ' · Drag to move, or drag an edge to resize. Arrow keys move by a day. Shift changes the finish, Option changes the start.')
            }
            style={{
              gridColumn:
                Math.min(period, Math.max(0, start) + 1) +
                ' / ' +
                (Math.max(1, Math.min(period, finish + 1)) + 1),
            }}
            onPointerDown={(e) => {
              if (locked || e.button !== 0) return
              const edge = (e.target as HTMLElement).dataset.side as Side
              moving.current = {
                side: edge || 'both',
                x: e.clientX,
                days: 0,
                pixels: e.currentTarget.parentElement!.getBoundingClientRect().width / period,
              }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={resizing}
            onPointerCancel={() => {
              moving.current = null
              set(null)
            }}
            onPointerUp={(e) => {
              const action = moving.current
              moving.current = null
              set(null)
              if (e.button !== 0) return
              if (action?.days) void save(changeSpan(date, end, action.side, action.days))
              else void nav(p.id)
            }}
            onClick={(e) => {
              if (e.detail === 0) void nav(p.id)
            }}
            onKeyDown={(e) => {
              if (locked || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return
              e.preventDefault()
              e.stopPropagation()
              void save(
                changeSpan(
                  date,
                  end,
                  e.shiftKey ? 'end' : e.altKey ? 'start' : 'both',
                  e.key === 'ArrowRight' ? 1 : -1,
                ),
              )
            }}
          >
            {!locked && start >= 0 && <i data-side="start" title="Resize start" />}
            <span className="truncate">{p.title || 'Untitled'}</span>
            {!locked && finish < period && <i data-side="end" title="Resize end" />}
            {preview && <b>{title}</b>}
          </button>
        )}
      </div>
    </div>
  )
}
