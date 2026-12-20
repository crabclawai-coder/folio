import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createEvents, importCalendar, parseCalendar, exportCalendar } from '../core/calendar'
import { checkedDate, repeatDates, localStamp, rescheduled } from '../core/dates'
import { Workspace } from '../core/store'
import { blocksText } from '../core/blocks'
const make = (t: any) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-schedule-')),
    db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
const event = (content: string) => ['BEGIN:VEVENT', ...content.split('\n'), 'END:VEVENT'].join('\r\n')
const ics = (...items: string[]) =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', ...items.map(event), 'END:VCALENDAR', ''].join('\r\n')
test('calendar import supports local, all-day and zoned recurring dates with exceptions and no duplicates', (t) => {
  const db = make(t)
  const content = ics(
    'UID:block\nSUMMARY:Reading day\nDTSTART;VALUE=DATE:20260706',
    'UID:yoga\nSUMMARY:Class\nDTSTART;TZID=America/New_York:20260701T100000\nDTEND;TZID=America/New_York:20260701T110000\nRRULE:FREQ=DAILY;COUNT=4\nEXDATE;TZID=America/New_York:20260702T100000',
    'UID:yoga\nSUMMARY:Evening class\nRECURRENCE-ID;TZID=America/New_York:20260703T100000\nDTSTART;TZID=America/New_York:20260703T170000\nDTEND;TZID=America/New_York:20260703T180000',
    'UID:cancelled\nSTATUS:CANCELLED\nSUMMARY:Cancelled\nDTSTART:20260706T140000Z',
  )
  const first = importCalendar(db, 'Courses.ics', Buffer.from(content))
  assert.equal(first.count, 4)
  const pages = db.children(first.id!)
  assert.equal(pages[0].props.Date, '2026-07-06')
  assert.equal(pages[1].props.Date, localStamp(new Date('2026-07-01T14:00Z')))
  assert.equal(pages[1].props.End, localStamp(new Date('2026-07-01T15:00Z')))
  assert.equal(pages[2].title, 'Evening class')
  assert.equal(pages[2].props.Date, localStamp(new Date('2026-07-03T21:00Z')))
  assert.equal(pages[3].props.Date, localStamp(new Date('2026-07-04T14:00Z')))
  assert.equal(importCalendar(db, 'Copy.ics', Buffer.from(content)).count, 0)
  assert.equal(db.list().length, 5)
  assert.equal(db.verify().files, 1)
  assert.throws(() => parseCalendar(ics('UID:x\nDTSTART:20261219T090000\nRRULE:FREQ=SECONDLY')))
  const unbounded = parseCalendar(ics('UID:x\nDTSTART:20350101T090000\nRRULE:FREQ=WEEKLY'))
  assert.ok(unbounded.bounded && unbounded.pages.length === 105)
})
test('local calendar exports as passive iCalendar with exact dates and safe text', (t) => {
  const db = make(t)
  const [first] = createEvents(db, {
    title: 'Planning, board; checklist',
    date: '2026-12-29T23:45',
    end: '2026-12-30T00:15',
    location: 'London',
    markdown: 'Meeting notes\n\nNext section\n\nBEGIN:VALARM',
    repeat: 'weekly',
    count: 2,
  })
  const contents = exportCalendar(db)
  assert.ok(!contents.includes('\r\nBEGIN:VALARM'))
  const result = parseCalendar(contents)
  assert.equal(result.pages.length, 2)
  assert.equal(result.pages[0].title, first.title)
  assert.equal(result.pages[0].props?.Location, 'London')
  assert.equal(result.pages[1].props?.Date, '2027-01-05T23:45:00')
  assert.equal(result.pages[1].props?.End, '2027-01-06T00:15:00')
  assert.match(blocksText(result.pages[0].blocks!), /Meeting notes/)
  assert.equal(parseCalendar(exportCalendar(db, first.id)).pages.length, 1)
  assert.deepEqual(rescheduled(db.summary(first.id)!, 'Date', '2027-03-28T23:45'), {
    Date: '2027-03-28T23:45',
    End: '2027-03-29T00:15',
  })
})
test('date validation and monthly repeats handle end-of-month dates', () => {
  assert.throws(() => checkedDate('2026-02-30'))
  assert.throws(() => checkedDate('31/02/2026'))
  assert.throws(() => repeatDates('2026-07-03', '2026-07-02'))
  assert.deepEqual(
    repeatDates('2028-01-31', undefined, 'monthly', 3).map((d) => d.Date),
    ['2028-01-31', '2028-02-29', '2028-03-31'],
  )
})

import { changeSpan, calendarItems, checkedRange, calendarFinalDay } from '../core/dates'
import { matches } from '../core/compute'
import { dateValue, newDatabase } from '../core/types'

test('date ranges survive database edits, calendar moves, views, filters and iCalendar export', (t) => {
  const db = make(t)
  const schema = newDatabase(true)
  const tracker = db.create({ title: 'Planning', kind: 'database', db: schema })
  const item = db.create({ title: 'Event week', parent: tracker.id, props: { Due: '2028-02-27/2028-03-02' } })
  const [ev] = calendarItems(db.list())
  assert.equal(ev.date, '2028-02-27')
  assert.equal(ev.end, '2028-03-02')
  assert.equal(dateValue(item, schema), '2028-03-02')
  assert.ok(matches(item.props.Due, { field: 'Due', op: 'is', value: '2028-02-27' }))
  assert.ok(!matches(item.props.Due, { field: 'Due', op: 'overdue' }, '2028-03-01'))
  assert.ok(matches(item.props.Due, { field: 'Due', op: 'overdue' }, '2028-03-03'))
  const [roundtrip] = parseCalendar(exportCalendar(db, item.id)).pages
  assert.deepEqual([roundtrip.props!.Date, roundtrip.props!.End], ['2028-02-27', '2028-03-03'])
  assert.equal(
    calendarFinalDay(String(roundtrip.props!.Date), String(roundtrip.props!.End), true),
    '2028-03-02',
  )
  assert.equal(calendarFinalDay('2027-01-01T20:00', '2027-01-02T00:00'), '2027-01-01')
  assert.deepEqual(rescheduled(ev.p, 'Due', '2028-02-28'), { Due: '2028-02-28/2028-03-03' })
  const instant = '2027-05-03T12:15/2027-05-03T19:30'
  assert.equal(checkedRange(instant), instant)
  for (const input of [
    '2027-04-31',
    '2027-01-01/',
    '2027-01-02/2027-01-01',
    '2027-01-01/2027-01-01T00:45',
    '2027-01-01/2027-02-01/2027-03-01',
    '2027-05-03T11:59/2027-05-03T09:00',
  ]) {
    assert.throws(() => db.update(item.id, { props: { Due: input } }, item.rev), /ISO date/)
  }
})
test('timeline resize clamps backwards ranges and moves dates with their wall times intact', () => {
  const start = '2027-03-26T11:30',
    finish = '2027-03-27T12:30'
  assert.deepEqual(changeSpan(start, finish, 'start', 2), { date: start, end: finish })
  assert.deepEqual(changeSpan(start, finish, 'end', 2), { date: start, end: '2027-03-29T12:30' })
  assert.deepEqual(changeSpan(start, finish, 'both', 2), {
    date: '2027-03-28T11:30',
    end: '2027-03-29T12:30',
  })
  assert.deepEqual(changeSpan(start, '', 'both', 1), { date: '2027-03-27T11:30', end: '' })
  assert.deepEqual(changeSpan(start, '', 'start', -1), { date: '2027-03-25T11:30', end: start })
})
