import { useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { dateParts, checkedRange, shiftDate } from '../core/dates'
import { today, addDays } from '../core/types'
import { Btn, Pop, when } from './common'
type Params = {
  name: string
  value: string
  locked: boolean
  change: (v: string | null) => void
  single?: boolean
}
function label(value: string) {
  const { date, end } = dateParts(value)
  const render = (s: string) =>
    when(s, {
      ...(s.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}),
      day: 'numeric',
      month: 'short',
    })
  const clock = (s: string) => (s.includes('T') ? ' ' + s.slice(11, 16) : '')
  return (
    render(date) +
    clock(date) +
    (end
      ? ' → ' +
        (end.slice(0, 10) === date.slice(0, 10) && clock(end) ? clock(end).trim() : render(end) + clock(end))
      : '')
  )
}
export function DateField(props: Params) {
  const { value, name, locked } = props
  return (
    <Pop
      width={304}
      align="left"
      trigger={
        value ? <span className="truncate">{label(value)}</span> : <span className="placeholder">Empty</span>
      }
      plain
      disabled={locked}
      className="date-label"
      label={name + (value ? ' · ' + label(value) : '')}
    >
      {(close) => <Picker {...props} close={close} />}
    </Pop>
  )
}
function Picker({ value, change, close, single }: Params & { close: () => void }) {
  const { date, end } = dateParts(value)
  const [first, start] = useState(date?.slice(0, 10) || today())
  const [last, finish] = useState(end?.slice(0, 10) || '')
  const [from, setFrom] = useState(date.slice(11, 16) || '09:00')
  const [to, setTo] = useState(end.slice(11, 16) || (from < '17:00' ? '17:00' : from))
  const [timed, time] = useState(date.includes('T'))
  const [target, focus] = useState<'start' | 'end'>('start')
  const [month, view] = useState(first.slice(0, 8) + '01')
  const centre = new Date(month + 'T12:00:00')
  const shift = (by: number) => view(today(new Date(centre.getFullYear(), centre.getMonth() + by, 1)))
  const lead = addDays(month, -((centre.getDay() + 6) % 7))
  const choose = (day: string, side = target, move = true) => {
    if (side === 'end' && day < first) {
      start(day)
      finish(first)
    } else if (side === 'end') finish(day)
    else {
      start(day)
      if (last) {
        if (day > last) finish(day)
        focus('end')
      }
    }
    if (move && day) view(day.slice(0, 8) + '01')
  }
  let error = '',
    output = ''
  try {
    output = checkedRange(
      first + (timed ? 'T' + from : '') + (last ? '/' + last + (timed ? 'T' + to : '') : ''),
    )
  } catch (err) {
    error = (err as Error).message
  }
  const save = () => {
    if (!error) {
      change(output)
      close()
    }
  }
  return (
    <div
      className="date-menu"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          save()
        }
      }}
    >
      <div className="date-entry">
        <label>
          Start
          <input
            type="date"
            aria-label="Start date"
            value={first}
            onFocus={() => focus('start')}
            onChange={(e) => {
              start(e.target.value)
              if (e.target.value) view(e.target.value.slice(0, 8) + '01')
            }}
          />
        </label>
        {timed && (
          <label>
            Time
            <input
              type="time"
              aria-label="Start time"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
        )}
      </div>
      {!!last && (
        <div className="date-entry">
          <label>
            End
            <input
              aria-label="End date"
              type="date"
              value={last}
              onFocus={() => focus('end')}
              onChange={(e) => {
                finish(e.target.value)
                if (e.target.value) view(e.target.value.slice(0, 8) + '01')
              }}
            />
          </label>
          {timed && (
            <label>
              Time
              <input type="time" aria-label="End time" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          )}
        </div>
      )}
      <div className="row-actions">
        <Btn icon={ChevronLeft} label="Earlier month" onClick={() => shift(-1)} />
        <strong className="grow">{when(month, { month: 'long', year: 'numeric' })}</strong>
        <Btn icon={ChevronRight} label="Later month" onClick={() => shift(1)} />
      </div>
      <div className="date-grid">
        {'MTWTFSS'.split('').map((d, i) => (
          <span key={i}>{d}</span>
        ))}
        {Array.from({ length: 42 }, (_, i) => {
          const day = addDays(lead, i)
          return (
            <button
              key={day}
              type="button"
              aria-label={'Choose ' + day}
              aria-pressed={day === first || day === last}
              className={[
                day.slice(0, 7) !== month.slice(0, 7) ? 'off' : '',
                day === today() ? 'today' : '',
                day > first && day < last ? 'inside' : '',
              ].join(' ')}
              onClick={() => choose(day)}
            >
              {+day.slice(8)}
            </button>
          )
        })}
      </div>
      <div className="row-actions">
        <Btn icon={CalendarDays} onClick={() => choose(today())}>
          Today
        </Btn>
        <Btn onClick={() => choose(shiftDate(today(), 1))}>Tomorrow</Btn>
      </div>
      {!single && (
        <label className="date-check">
          <input
            type="checkbox"
            checked={!!last}
            onChange={(e) => {
              finish(e.target.checked ? first || today() : '')
              focus(e.target.checked ? 'end' : 'start')
            }}
          />
          End date
        </label>
      )}
      <label className="date-check">
        <input type="checkbox" checked={timed} onChange={(e) => time(e.target.checked)} />
        Include time
      </label>
      {error && (
        <div role="alert" className="danger">
          {error}
        </div>
      )}
      <div className="row-actions">
        <Btn
          className="subtle"
          onClick={() => {
            change(null)
            close()
          }}
        >
          Clear
        </Btn>
        <div className="spacer" />
        <Btn onClick={close}>Cancel</Btn>
        <Btn className="primary" onClick={save} disabled={!!error}>
          Apply
        </Btn>
      </div>
    </div>
  )
}
