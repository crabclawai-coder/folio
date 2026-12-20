import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  configureMeetings,
  meetingRows,
  saveMeeting,
  setMeetingDefault,
  setupMeetingDatabase,
} from '../core/meetings'
import { Workspace } from '../core/store'
import { newDatabase, type Database } from '../core/types'
import { createEvents, exportCalendar } from '../core/calendar'
const workspace = (t: any) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-meet-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
test('Meeting destinations preserve existing rows, handle duplicate property names and reject ambiguity', (t) => {
  const db = workspace(t)
  const schema: Database = {
    ...newDatabase(),
    fields: [
      { name: 'Start', type: 'date' },
      { name: 'Finish', type: 'date' },
      { name: 'Team', type: 'person' },
      { name: 'Attendees', type: 'text' },
      { name: 'Date', type: 'email' },
    ],
  }
  const source = db.create({ title: 'Studio', kind: 'database', db: schema })
  const original = db.create({
    parent: source.id,
    title: 'Existing',
    props: { Start: '2028-02-03', Team: 'Ava' },
  })
  const before = db.get(source.id),
    oldRow = db.get(original.id)
  assert.throws(() => setupMeetingDatabase(db, { id: source.id, revision: 1 }), /which date/)
  assert.deepEqual(db.get(source.id), before)
  const extra = configureMeetings(schema, { date: '', attendees: '' })
  assert.deepEqual(extra.meetings, { date: 'Date 2', attendees: 'Attendees 2' })
  const converted = setupMeetingDatabase(db, { id: source.id, revision: 1, fields: { date: 'Start' } })
  assert.deepEqual(converted.db?.meetings, { date: 'Start', attendees: 'Team' })
  assert.equal(converted.db?.fields.length, schema.fields.length)
  assert.deepEqual(db.get(original.id), oldRow)
  assert.deepEqual(meetingRows(db), [])
  assert.throws(() => setupMeetingDatabase(db, { id: source.id, revision: 1, makeDefault: true }), /Conflict/)
  assert.equal(db.prefs().meetingDatabase ?? null, null)
  assert.throws(() => setMeetingDefault(db, original.id, null))
  setMeetingDefault(db, source.id, null)
  assert.throws(() => setMeetingDefault(db, null, null))
  const [event] = createEvents(db, { title: 'Launch', date: '2028-04-16T09:00' })
  const note = saveMeeting(db, {
    title: 'Launch notes',
    props: { Participants: ['Lea', 'Jo', 'Lea'] },
    links: [{ id: event.id }],
  })
  assert.equal(note.kind, 'row')
  assert.equal(note.meeting, true)
  assert.equal(note.parent, source.id)
  assert.equal(note.props.Start, '2028-04-16T09:00')
  assert.deepEqual(meetingRows(db)[0].participants, ['Lea', 'Jo'])
  assert.equal(note.links?.[0].id, event.id)
  assert.equal(exportCalendar(db).match(/BEGIN:VEVENT/g)?.length, 2)
  const one = db.renameField(source.id, 'Start', 'Time', converted.rev)
  const again = db.renameField(source.id, 'Team', 'Attending', one.rev)
  assert.deepEqual(again.db?.meetings, { date: 'Time', attendees: 'Attending' })
  assert.deepEqual(meetingRows(db)[0].participants, ['Lea', 'Jo'])
  assert.equal(meetingRows(db)[0].date, '2028-04-16T09:00')
  assert.throws(
    () => setupMeetingDatabase(db, { id: source.id, revision: again.rev, fields: { date: 'Finish' } }),
    /filed/,
  )
  assert.throws(() => saveMeeting(db, { title: 'No write' }, one.rev), /changed/)
  const aside = saveMeeting(db, { parent: null, title: 'Another note' })
  assert.equal(aside.kind, 'meeting')
  assert.equal(aside.parent, null)
  setMeetingDefault(db, null, source.id)
  assert.equal(saveMeeting(db, { title: 'Private note' }).parent, null)
})
test('A new meetings database accepts recordings and retains its calendar. A locked target cannot silently divert filing', (t) => {
  const db = workspace(t)
  const storage = setupMeetingDatabase(db, { title: 'Meeting log', makeDefault: true })
  assert.equal(storage.db?.views[1].type, 'calendar')
  const note = saveMeeting(db, { title: 'Notes', props: { Participants: ['Jo', ' Lee '] } })
  assert.deepEqual(note.props.Attendees, ['Jo', 'Lee'])
  assert.equal(meetingRows(db).length, 1)
  db.update(storage.id, { locked: true }, storage.rev)
  assert.throws(() => saveMeeting(db, { title: 'Must fail' }), /unlocked/)
  assert.equal(meetingRows(db).length, 1)
})
