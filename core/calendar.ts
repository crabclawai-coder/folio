import ICAL from 'ical.js'
import { createHash } from 'node:crypto'
import { block, blocksText } from './blocks'
import { calendarItems, localStamp, repeatDates, type Repeat } from './dates'
import { addDays, stringValue, today, type PageInput } from './types'
import { type Workspace } from './store'
import { meetingInfo } from './meetings'

export function createEvents(
  db: Workspace,
  data: {
    title: string
    date: string
    end?: string
    location?: string
    markdown?: string
    reminder?: string
    repeat?: Repeat
    count?: number
  },
) {
  if (!data.title.trim()) throw Error('Give the event a title.')
  const dates = repeatDates(data.date, data.end, data.repeat, data.count)
  return db.transaction(() =>
    dates.map((slot, i) =>
      db.create({
        kind: 'event',
        title: data.title,
        icon: '📅',
        props: { ...slot, Location: data.location || '' },
        markdown: data.markdown,
        reminder: i === 0 ? data.reminder : undefined,
      }),
    ),
  )
}
export function exportCalendar(db: Workspace, selected?: string) {
  const cal = new ICAL.Component('vcalendar')
  cal.updatePropertyWithValue('version', '2.0')
  cal.updatePropertyWithValue('prodid', '-//Folio//Local calendar 1//EN')
  const pages = db.list()
  const choices = calendarItems(pages).filter(({ p }) =>
    selected ? p.id === selected && !p.meeting : p.kind === 'event' || p.kind === 'meeting',
  )
  const sources = new Map(pages.map((p) => [p.id, p.db]))
  for (const p of pages) {
    if (p.kind !== 'row' || !p.meeting || p.template || (selected && selected !== p.id)) continue
    const { date } = meetingInfo(p, sources.get(p.parent || ''))
    if (date && Number.isFinite(Date.parse(date))) choices.push({ p, date, field: 'Date' })
  }
  if (!choices.length) throw Error('Create an event or dated meeting note to export a calendar.')
  const time = (s: string) =>
    s.length === 10 ? ICAL.Time.fromDateString(s) : ICAL.Time.fromJSDate(new Date(s), true)
  for (const { p, date, end } of choices) {
    const item = new ICAL.Event()
    item.uid = p.id + '@folio.local'
    item.summary = p.title || 'Untitled'
    item.startDate = time(date)
    if (end && date.length === 10 && end.length === 10 && p.kind !== 'event')
      item.endDate = time(addDays(end, 1))
    else if (end && Date.parse(end) > Date.parse(date)) item.endDate = time(end)
    else if (date.length === 10) item.endDate = time(addDays(date, 1))
    const location = stringValue(p.props.Location)
    if (location) item.location = location
    const description = blocksText(db.get(p.id).blocks)
    if (description) item.description = description
    item.component.updatePropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(), true))
    cal.addSubcomponent(item.component)
  }
  return cal.toString() + '\r\n'
}
type EventTime = InstanceType<typeof ICAL.Time>
type EventItem = InstanceType<typeof ICAL.Event>
function wallTime(stamp: string, zone: string) {
  // Some calendars specify IANA names but omit VTIMEZONE. Resolve those names using macOS time-zone data.
  let format
  try {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  } catch {
    throw Error('The calendar contains an unsupported time zone. Export it with time-zone definitions.')
  }
  const target = Date.parse(stamp + 'Z')
  let at = target
  for (let i = 0; i < 4; i++) {
    const values = Object.fromEntries(format.formatToParts(at).map((v) => [v.type, v.value]))
    const actual = Date.UTC(
      +values.year,
      +values.month - 1,
      +values.day,
      +values.hour,
      +values.minute,
      +values.second,
    )
    if (actual === target) return localStamp(new Date(at))
    at += target - actual
  }
  throw Error('The calendar contains an invalid local time.')
}
function local(value: EventTime, item: EventItem, name = 'dtstart') {
  if (value.isDate) return value.toString()
  if (value.zone.tzid !== 'floating') return localStamp(value.toJSDate())
  const prop = item.component.getFirstProperty(name) ?? item.component.getFirstProperty('dtstart')
  const zone = prop?.getParameter('tzid')
  return typeof zone === 'string' && zone ? wallTime(value.toString(), zone) : value.toString()
}
export function parseCalendar(text: string) {
  if (Buffer.byteLength(text) > 10000000) throw Error('Choose an iCalendar file smaller than 10 MB.')
  const cal = new ICAL.Component(ICAL.parse(text.trim().replace(/^\uFEFF/, '')))
  if (cal.name !== 'vcalendar') throw Error('Choose an iCalendar file.')
  const components = cal.getAllSubcomponents('vevent')
  const seen = new Set<string>()
  const pages: PageInput[] = []
  let bounded = false
  const add = (event: EventItem, start: EventTime, end: EventTime, key: string) => {
    if (String(event.component.getFirstPropertyValue('status')).toUpperCase() === 'CANCELLED') return
    const date = local(start, event)
    const until = local(end, event, 'dtend')
    const uid = event.uid || event.summary + ' ' + date
    const source =
      'ics:' +
      createHash('sha256')
        .update(uid + '\n' + key)
        .digest('hex')
    if (seen.has(source)) return
    seen.add(source)
    if (pages.length >= 5000) throw Error('Choose a smaller calendar with fewer than 5,000 events.')
    const description = event.description || ''
    pages.push({
      title: event.summary || 'Calendar event',
      source,
      kind: 'event',
      icon: '📅',
      props: { Date: date, End: until !== date ? until : null, Location: event.location || '' },
      blocks: description ? [block('paragraph', description)] : [],
    })
  }
  for (const c of components) {
    const event = new ICAL.Event(c, { exceptions: [] })
    if (event.isRecurrenceException()) continue
    if (!event.startDate) throw Error('A calendar event has no start date.')
    if (!event.isRecurring()) {
      add(event, event.startDate, event.endDate, '')
      continue
    }
    for (const other of components)
      if (
        other !== c &&
        other.hasProperty('recurrence-id') &&
        other.getFirstPropertyValue('uid') === event.uid
      )
        event.relateException(other)
    const type = String(c.getFirstPropertyValue('rrule') || '')
    if (/FREQ=(SECONDLY|MINUTELY|HOURLY)|BYSECOND|BYMINUTE|BYHOUR|INTERVAL=0(?:;|$)/i.test(type))
      throw Error('Import a calendar with daily or less frequent repeats.')
    const iterator = event.iterator()
    const first = event.startDate.toString().slice(0, 10)
    const last = addDays(first > today() ? first : today(), 730)
    for (let i = 0; ; i++) {
      if (i > 10000) throw Error('Too many recurring dates. Import a shorter time range.')
      const next = iterator.next()
      if (!next) break
      if (next.toString().slice(0, 10) > last) {
        bounded = true
        break
      }
      const current = event.getOccurrenceDetails(next)
      add(current.item, current.startDate, current.endDate, next.toString())
    }
  }
  if (!pages.length) throw Error('There are no active events in this file.')
  return { pages, bounded }
}
export function importCalendar(db: Workspace, name: string, bytes: Uint8Array) {
  const parsed = parseCalendar(new TextDecoder().decode(bytes))
  return db.transaction(() => {
    const missing = parsed.pages.filter((p) => !db.bySource(p.source!))
    if (!missing.length) return { count: 0, files: 0, bounded: parsed.bounded, skipped: parsed.pages.length }
    const file = db.addFile(name, 'text/calendar', bytes)
    const note = parsed.bounded
      ? 'Repeated events were expanded for two years from today or the first occurrence, whichever is later. The source file contains the original rules.'
      : 'Each event is an independent copy. Editing it will not update the original calendar.'
    const parent = db.create({
      title: name.replace(/\.ics$/i, ''),
      icon: '🗓️',
      blocks: [
        block('paragraph', note),
        block('file', undefined, {
          name: file.name,
          url: 'folio-asset://files/' + file.id + '/' + encodeURIComponent(file.name),
        }),
      ],
    })
    for (const p of missing) db.create({ ...p, parent: parent.id })
    return {
      count: missing.length,
      files: 1,
      id: parent.id,
      bounded: parsed.bounded,
      skipped: parsed.pages.length - missing.length,
    }
  })
}
