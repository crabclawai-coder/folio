import { addDays, stringValue, today, type Summary, type Values } from './types'
export type Repeat = 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly'
const pad = (n: number) => String(n).padStart(2, '0')
export function localStamp(d: Date) {
  return today(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds())
}
export function checkedDate(input: string) {
  const parts = input.match(
    /^(\d{4}-\d\d-\d\d)(?:T([0-2]\d):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/,
  )
  if (
    !parts ||
    Number(parts[2]) > 23 ||
    !Number.isFinite(Date.parse(input)) ||
    new Date(parts[1] + 'T12:00Z').toISOString().slice(0, 10) !== parts[1]
  )
    throw Error('Use a valid ISO date or date and time.')
  return parts[5] ? localStamp(new Date(input)) : input
}
export function dateParts(input: string) {
  const [date, end = ''] = input.split('/')
  return { date, end }
}
export function checkedRange(input: string) {
  if (input.split('/').length > 2 || input.endsWith('/'))
    throw Error('Choose a start date and an optional end date.')
  const { date, end } = dateParts(input)
  const start = checkedDate(date)
  if (!end) return start
  const finish = checkedDate(end)
  if (finish.includes('T') !== start.includes('T'))
    throw Error('Include a time on both dates or neither date.')
  if (Date.parse(finish) < Date.parse(start)) throw Error('Choose an end date on or after the start.')
  return start + '/' + finish
}
export function calendarFinalDay(date: string, end = '', event = false) {
  if (!end || end.slice(0, 10) <= date.slice(0, 10)) return date.slice(0, 10)
  // All-day iCalendar events end at the beginning of the following day.
  if ((event && end.length === 10) || /T00:00(?::00(?:\.0+)?)?$/.test(end)) return addDays(end, -1)
  return end.slice(0, 10)
}
export function shiftDate(date: string, offset: number) {
  return addDays(date, offset) + date.slice(10)
}
export function changeSpan(date: string, end: string, side: 'start' | 'end' | 'both', days: number) {
  const start = side === 'end' ? date : shiftDate(date, days)
  const tail = end || date
  const finish = side === 'start' ? tail : shiftDate(tail, days)
  if (Date.parse(finish) < Date.parse(start)) return { date, end }
  return { date: start, end: side === 'both' && !end ? '' : finish }
}
export function moveDate(start: string, to: string, end: string) {
  const diff = (Date.parse(to.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86400000
  return addDays(end, diff) + end.slice(10)
}
export function repeatDates(start: string, end?: string, repeat: Repeat = 'once', count = 1) {
  const date = checkedDate(start),
    finish = end && checkedDate(end)
  if (finish && (finish.includes('T') !== date.includes('T') || Date.parse(finish) < Date.parse(date)))
    throw Error('The event must end after it starts.')
  if (
    !['once', 'daily', 'weekly', 'monthly', 'yearly'].includes(repeat) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 366
  )
    throw Error('Choose between 1 and 366 occurrences.')
  return Array.from({ length: repeat === 'once' ? 1 : count }, (_, n) => {
    let instance = date
    if (repeat === 'monthly' || repeat === 'yearly') {
      const d = new Date(date.slice(0, 10) + 'T12:00:00'),
        day = d.getDate()
      d.setDate(1)
      d.setMonth(d.getMonth() + n * (repeat === 'monthly' ? 1 : 12))
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
      instance = today(d) + date.slice(10)
    } else if (n) instance = addDays(date, n * (repeat === 'weekly' ? 7 : 1)) + date.slice(10)
    return { Date: instance, End: finish ? moveDate(date, instance, finish) : null }
  })
}
export type CalEntry = {
  p: Summary
  field: string
  date: string
  end?: string
  mark?: import('./mentions').DateReference
}
export function calendarItems(pages: Summary[], includeDates = false): CalEntry[] {
  const byId = new Map(pages.map((p) => [p.id, p]))
  return pages
    .filter((p) => !p.trashed && !p.template)
    .flatMap((p) => {
      const db = byId.get(p.parent || '')?.db
      const dates = db ? db.fields.filter((f) => f.type === 'date').map((f) => f.name) : ['Date']
      const items: CalEntry[] = dates.flatMap((field) => {
        const { date, end: rangeEnd } = dateParts(stringValue(p.props[field]))
        if (!date || !Number.isFinite(Date.parse(date))) return []
        const end = p.kind === 'event' ? stringValue(p.props.End) : rangeEnd
        return [{ p, field, date, end }]
      })
      if (includeDates)
        for (const mark of p.dates || [])
          items.push({
            p,
            field: 'Date mention',
            mark,
            date: mark.day + (mark.time ? 'T' + mark.time : ''),
          })
      return items
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.p.order - b.p.order)
}
export function rescheduled(p: Summary, key: string, newDate: string): Values {
  const { date, end } = dateParts(stringValue(p.props[key]))
  const props: Values = {
    [key]: end && date ? checkedRange(newDate + '/' + moveDate(date, newDate, end)) : newDate,
  }
  if (p.kind === 'event' && key === 'Date' && p.props.Date && p.props.End)
    props.End = moveDate(stringValue(p.props.Date), newDate, stringValue(p.props.End))
  return props
}
