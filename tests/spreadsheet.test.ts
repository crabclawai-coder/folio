import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { previewRows, importRows, parseSheet, type Sheet } from '../core/spreadsheet'
import { newDatabase } from '../core/types'
function setup(t: import('node:test').TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'folio-import-test-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const schema = newDatabase(true)
  schema.fields.push(
    { name: 'Pounds', type: 'number' },
    { name: 'Signed', type: 'checkbox' },
    { name: 'Comments', type: 'text' },
  )
  const owner = db.create({ title: 'Reviews', kind: 'database', db: schema })
  return { db, owner }
}
test('Quoted headings, tabs, UK dates, repeated titles, new properties and typed fields resolve before commit', (t) => {
  const { db, owner } = setup(t)
  const source: Sheet = {
    text: '\ufeffTask,Pounds,Due,Signed,Comments,Team,Secret\r\nOne,"£1,543.50",10/02/2027,TRUE,"A, B\r\nand ""C""",North,omit\r\nTwo,0,2027-03-01,n,Note,West,Y\r\nONE,99,,yes,Extra,East,N',
    skip_duplicate_titles: true,
    day_first: true,
  }
  const preview = previewRows(db, owner.id, source)
  assert.equal(preview.errors, 0)
  assert.equal(preview.ready, 2)
  assert.deepEqual(preview.ignored, ['Team', 'Secret'])
  assert.equal(preview.duplicates, 1)
  assert.equal(preview.skipped, 1)
  assert.equal(db.children(owner.id).length, 0)
  source.columns = preview.columns
  source.columns[5] = { name: 'Group', type: 'select' }
  assert.throws(() => importRows(db, owner.id, source, 1, preview.preview_id!), /changed/)
  const checked = previewRows(db, owner.id, source)
  assert.deepEqual(checked.added, ['Group'])
  const done = importRows(db, owner.id, source, 1, checked.preview_id!)
  assert.equal(done.created, 2)
  const [one, two] = db.children(owner.id)
  assert.equal(one.props.Pounds, 1543.5)
  assert.equal(one.props.Signed, true)
  assert.equal(one.props.Due, '2027-02-10')
  assert.equal(one.props.Comments, 'A, B\r\nand "C"')
  assert.equal(one.props.Group, 'North')
  assert.equal(two.props.Signed, false)
  assert.equal(two.props.Pounds, 0)
  assert.equal(two.props.Secret, undefined)
  assert.match(previewRows(db, owner.id, source).problems[0], /Duplicate property/)
  source.columns[5] = 'Group'
  assert.equal(previewRows(db, owner.id, source).skipped, 3)
  assert.equal(db.version(owner.id, 1).db?.fields.length, owner.db!.fields.length)
})
test('Malformed, stale and ambiguous imports never partly write a database', (t) => {
  const { db, owner } = setup(t)
  assert.throws(() => parseSheet({ text: 'Task,Description\nA,"no end' }), /quotation/)
  const invalid = previewRows(db, owner.id, {
    text: 'Task,Pounds,Signed\nA,NaN,yes\nB,100,other\nC,0',
    separator: 'comma',
  })
  assert.equal(invalid.errors, 3)
  assert.equal(invalid.preview_id, null)
  assert.throws(() => importRows(db, owner.id, { text: 'Task\nA' }, 1, ''), /changed/)
  assert.equal(db.children(owner.id).length, 0)
  const sheet: Sheet = { text: 'Row 1\tPending\nRow 2\tReviewed', header: false }
  const p = previewRows(db, owner.id, sheet)
  assert.equal(p.separator, 'tab')
  assert.deepEqual(p.columns, ['Task', 'Status'])
  db.create({ parent: owner.id, title: 'Additional' })
  assert.throws(() => importRows(db, owner.id, sheet, 1, p.preview_id!), /changed/)
  const v = previewRows(db, owner.id, sheet)
  importRows(db, owner.id, sheet, 1, v.preview_id!)
  assert.throws(() => importRows(db, owner.id, sheet, 1, v.preview_id!), /changed/)
  assert.equal(db.children(owner.id).length, 3)
  assert.equal(
    previewRows(db, owner.id, { text: 'Task;Status\nA;X', columns: ['Task', 'Task'] }).preview_id,
    null,
  )
  assert.equal(
    previewRows(db, owner.id, {
      text: 'Task;Status\nA;X',
      columns: ['Task', { name: '__proto__', type: 'text' }],
    }).preview_id,
    null,
  )
})
test('Related titles resolve exactly once. Missing or ambiguous relations reject the batch.', (t) => {
  const { db, owner } = setup(t)
  const roster = db.create({ title: 'Members', kind: 'database', db: newDatabase() })
  const names = ['Lee, Sam', 'Jane', 'Alex', 'Alex'].map((title) => db.create({ parent: roster.id, title }))
  const schema = owner.db!
  schema.fields.push({ name: 'Reviewer', type: 'relation', relation: roster.id })
  db.update(owner.id, { db: schema }, 1)
  const bad = { text: 'Task,Reviewer\nOne,Jane\nTwo,Alex\nThree,Unknown' }
  assert.equal(previewRows(db, owner.id, bad).errors, 2)
  assert.equal(db.children(owner.id).length, 0)
  const table = { text: 'Task,Reviewer\nOne,"Lee, Sam"\nTwo,folio://page/' + names[2].id }
  const v = previewRows(db, owner.id, table)
  assert.equal(v.errors, 0)
  const done = importRows(db, owner.id, table, v.rev, v.preview_id!)
  assert.deepEqual(db.get(done.ids[0]).props.Reviewer, [names[0].id])
  assert.deepEqual(db.get(done.ids[1]).props.Reviewer, [names[2].id])
})
test('A failed rule restores the previous schema and rows as one transaction', (t) => {
  const { db, owner } = setup(t)
  const schema = owner.db!
  schema.rules = [
    { id: 'bad', enabled: true, trigger: 'create', field: 'Status', value: 'Stop', set: { Pounds: 'wrong' } },
  ]
  db.update(owner.id, { db: schema }, 1)
  const sheet: Sheet = {
    text: 'Task,Status,New\nOne,Go,Blue\nTwo,Stop,Orange',
    columns: ['Task', 'Status', { name: 'Trade', type: 'text' }],
  }
  const p = previewRows(db, owner.id, sheet)
  assert.throws(() => importRows(db, owner.id, sheet, p.rev, p.preview_id!), /number/)
  assert.equal(db.children(owner.id).length, 0)
  assert.ok(!db.get(owner.id).db!.fields.find((f) => f.name === 'Trade'))
  assert.equal(db.get(owner.id).rev, p.rev)
})
