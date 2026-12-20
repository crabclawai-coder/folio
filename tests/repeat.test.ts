import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Workspace } from '../core/store'
import { nextTime, runDue, schedules, setSchedule, type Pattern } from '../core/repeat'
const p: Pattern = { start: '2024-01-31', time: '09:00', unit: 'month', every: 1, enabled: true }
test('Calendar recurrence retains month ends and skips weekends', () => {
  assert.equal(nextTime(p, '2024-01-31T09:00'), '2024-02-29T09:00')
  assert.equal(nextTime(p, '2024-02-29T09:00'), '2024-03-31T09:00')
  assert.equal(nextTime({ ...p, start: '2024-02-29', unit: 'year' }, '2027-03-01T08:00'), '2028-02-29T09:00')
  assert.equal(nextTime({ ...p, unit: 'weekday' }, '2024-02-02T17:00'), '2024-02-05T09:00')
  assert.equal(nextTime({ ...p, unit: 'week', every: 2 }, '2024-02-07T08:00'), '2024-02-14T09:00')
  assert.throws(() => nextTime({ ...p, every: 0 }, '2024-02-07T08:00'))
})
test('Desktop catches up once, protects against concurrent edits and pauses broken schedules', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-repeat-'))
  const db = new Workspace(dir),
    b = new Workspace(dir)
  t.after(() => {
    db.close()
    b.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const parent = db.create({
    kind: 'database',
    title: 'Studio',
    db: {
      title: 'Name',
      fields: [
        { type: 'text', name: 'Task' },
        { type: 'text', name: 'Type' },
        { type: 'checkbox', name: 'Sent' },
      ],
      views: [{ id: 't', type: 'table', name: 'All' }],
      rules: [
        {
          id: 'r',
          enabled: true,
          trigger: 'change',
          where: { match: 'and', filters: [{ field: 'Task', op: 'is', value: 'Review' }] },
          set: { Type: 'Test', Sent: true },
        },
      ],
    },
  })
  const row = db.create({ parent: parent.id, template: true, title: 'Release {{today}}' })
  const launch = setSchedule(db, parent.id, row.id, '', p, new Date('2024-01-01T09:00:00'))!
  const now = new Date('2024-05-01T09:00:00')
  const [made] = runDue(db, now)
  assert.ok(db.get(made).title.startsWith('Release '))
  assert.deepEqual(runDue(b, now), [])
  assert.equal(schedules(db, parent.id)[0].next, '2024-05-31T09:00')
  assert.throws(() => setSchedule(b, parent.id, row.id, launch.version, null), /changed/)
  let a = db.update(made, { props: { Task: 'Start' } }, 1)
  assert.ok(!a.props.Sent)
  a = db.update(made, { props: { Task: 'Review' } }, a.rev)
  assert.equal(a.props.Sent, true)
  assert.equal(a.props.Type, 'Test')
  db.update(parent.id, { locked: true }, parent.rev)
  assert.deepEqual(runDue(b, new Date('2024-06-01T09:00:00')), [])
  assert.equal(schedules(db, parent.id)[0].enabled, false)
})
import { checkAlerts, reminderAlerts } from '../core/alerts'
import { aggregate } from '../core/compute'
test('Alerts start on opt-in, group missed reminders, never repeat and stop on opt-out', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'folio-alert-'))
  const db = new Workspace(dir)
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  for (const n of [1, 3, 4, 8]) db.create({ title: 'Reminder', reminder: new Date(n * 1000).toISOString() })
  const counts: number[] = []
  const poll = (n: number) => checkAlerts(db, (n) => counts.push(n), n * 1000)
  poll(2)
  reminderAlerts(db, true, 2000)
  poll(5)
  poll(6)
  reminderAlerts(db, false)
  poll(10)
  assert.deepEqual(counts, [2])
  assert.equal(aggregate([1, 2, 9], 'range'), 8)
  assert.equal(aggregate([1, null, 2, 4], 'percent_empty'), 25)
  assert.equal(aggregate(['2028-02-28', '2028-03-01'], 'date_span'), 2)
})
