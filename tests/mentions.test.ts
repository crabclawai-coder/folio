import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { block, blocksText } from '../core/blocks'
import {
  dateHref,
  dateOptions,
  dateReferences,
  dateSpan,
  editDate,
  readDate,
  reminders,
} from '../core/mentions'
import { Workspace } from '../core/store'
import { calendarItems } from '../core/dates'
import { exportCalendar, createEvents } from '../core/calendar'
import { type Summary } from '../core/types'

test('UK dates, source time zones and explicit reminder offsets are independent', () => {
  const sunday = '2026-12-20'
  assert.equal(dateOptions('next Monday', sunday)[0].day, '2026-12-21')
  assert.equal(dateOptions('next su', sunday)[0].day, '2026-12-27')
  assert.equal(dateOptions('tomorrow', '2026-12-31')[0].day, '2027-01-01')
  assert.equal(dateOptions('29/02/2028')[0].day, '2028-02-29')
  assert.deepEqual(dateOptions('29/02/2026'), [])
  assert.throws(() => dateHref({ day: sunday, zone: 'Time/Nowhere' }))
  assert.throws(() => dateHref({ day: sunday, time: '24:01' }))
  assert.throws(() => dateHref({ day: sunday, alert: '2026-12-20T09:00' }))
  assert.throws(() => dateHref({ day: '2026-02-30' }))
  assert.equal(readDate('folio://date/' + sunday + '?remind=1'), undefined)
  assert.equal(readDate('folio://date/' + sunday + '#unread'), undefined)
  assert.equal(readDate('https://not-a-date.invalid'), undefined)
  const before = {
    day: '2027-10-31',
    time: '01:30',
    zone: 'Europe/London',
    alert: '2027-10-31T01:15:00+01:00',
  }
  const after = { ...before, alert: '2027-10-31T01:15:00+00:00' }
  assert.equal(readDate(dateHref(before))?.alert, '2027-10-31T00:15:00.000Z')
  assert.equal(readDate(dateHref(after))?.alert, '2027-10-31T01:15:00.000Z')
})
test('two identical dates in one block and a table cell retain separate identities, styles and source labels', () => {
  const mark = { day: '2030-09-04' }
  const stamp = dateSpan(mark, '4 September', { bold: true })
  const spans = [structuredClone(stamp), { type: 'text', text: ' to ', styles: {} }, structuredClone(stamp)]
  const tree = [
    block('paragraph', spans, {}, [
      block('table', { type: 'tableContent', rows: [{ cells: [{ content: [stamp] }] }] }),
    ]),
  ]
  const original = structuredClone(tree)
  const refs = dateReferences(tree)
  assert.deepEqual(
    refs.map((r) => r.ordinal),
    [0, 1, 0],
  )
  assert.equal(refs[2].block, tree[0].children![0].id)
  const enabled = editDate(tree, { at: refs[1], alert: '2030-09-04T09:00Z' })
  assert.equal(dateReferences(enabled)[1].label, '4 September')
  assert.equal(dateReferences(enabled)[0].alert, undefined)
  assert.deepEqual(tree, original)
  assert.throws(() => editDate(enabled, { at: refs[1], day: '2030-09-05' }), /changed/)
  assert.throws(() => editDate(enabled, { at: { ...refs[0], ordinal: 9 } }), /missing/)
  const updated = editDate(enabled, { at: dateReferences(enabled)[1], day: '2030-09-05', alert: null })
  assert.equal(dateReferences(updated)[1].alert, undefined)
  assert.equal(dateReferences(updated)[1].label, '5 Sept 2030')
  assert.deepEqual((updated[0].content as any)[2].content[0].styles, { bold: true })
  assert.deepEqual(dateReferences(updated)[2], refs[2])
  assert.match(blocksText(updated), /4 September to 5 Sep/)
})
test('local Inbox orders page and inline reminders, ignores hidden items and keeps calendar exports independent', (t) => {
  const home = mkdtempSync(join(tmpdir(), 'folio-noted-dates-'))
  const db = new Workspace(home)
  t.after(() => {
    db.close()
    rmSync(home, { recursive: true, force: true })
  })
  const p = db.create({ title: 'Diary', reminder: '2028-03-26T06:00:00Z' })
  const early = db.updateDate(
    p.id,
    { day: '2028-03-25', time: '11:00', alert: '2028-03-25T10:55:00Z' },
    p.rev,
  )
  assert.throws(() => db.updateDate(p.id, { day: '2028-03-26' }, p.rev), /Conflict/)
  const late = db.updateDate(p.id, { day: '2028-03-27', alert: '2028-03-27T07:00:00Z' }, early.rev)
  const record = db.list().find((r) => r.id === p.id)!
  const group: Summary[] = [
    record,
    { ...record, template: true },
    { ...record, trashed: '2028-03-26T06:00:00Z' },
  ]
  const cutoff = Date.parse('2028-03-26T06:00:00Z')
  assert.equal(reminders(group, false, cutoff - 1).length, 1)
  assert.equal(reminders(group, true, cutoff).length, 3)
  assert.deepEqual(
    reminders(group, false, cutoff).map((r) => r.mark?.day),
    ['2028-03-25', undefined],
  )
  assert.equal(calendarItems(group).length, 0)
  assert.deepEqual(
    calendarItems(group, true).map((e) => e.date),
    ['2028-03-25T11:00', '2028-03-27'],
  )
  assert.throws(() => exportCalendar(db), /event/)
  createEvents(db, { title: 'Outing', date: '2028-03-27' })
  assert.equal(exportCalendar(db).match(/BEGIN:VEVENT/g)?.length, 1)
  const dismissed = db.updateDate(p.id, { at: record.dates![0], alert: null }, late.rev)
  assert.equal(reminders(db.list(), false, cutoff).length, 1)
  assert.equal(dismissed.reminder, p.reminder)
  const locked = db.update(p.id, { locked: true }, dismissed.rev)
  assert.throws(() => db.updateDate(p.id, { at: record.dates![1], alert: null }, locked.rev), /unlocked/)
})
