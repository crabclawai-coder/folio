import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { applyFill, previewFill } from '../core/autofillRunner'
import { normaliseFill, checkOptions } from '../core/autofill'
import { type Page, pageUrl } from '../core/types'
const ref = (p: Page) => ({ id: p.id, expected_revision: p.rev })
function create(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'folio-test-fill-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const p = db.create({
    kind: 'database',
    title: 'Labels',
    db: {
      title: 'Title',
      fields: [
        { type: 'text', name: 'Comment', autofill: { task: 'actions' } },
        { type: 'select', name: 'Topic', options: ['One', 'Two'] },
        { type: 'multi_select', name: 'Tags', options: ['Good', 'Bad'] },
        { type: 'email', name: 'Recipient' },
      ],
      views: [{ type: 'table', name: 'Table', id: 'first' }],
    },
  })
  const row = db.create({
    title: 'Short',
    markdown: 'Confirm Tuesday',
    parent: p.id,
    props: { Recipient: 'sample@example.invalid' },
  })
  const long = db.create({ title: 'Long', markdown: 'Z'.repeat(24000), parent: p.id })
  const target = { database: p.id, expected_revision: p.rev, property: 'Topic' }
  const ask = { ...target, rows: [ref(row), ref(long)] }
  return { db, p, row, long, target, ask }
}
test('Autofill previews strictly scoped excerpt rows and validates categories before applying accepted cells', async (t) => {
  const { db, row, long, ask, target } = create(t)
  const serial = db.serial
  const preview = await previewFill(db, ask, async (_, prompt) => {
    assert.ok(prompt.includes('Confirm Tuesday'))
    assert.ok(!prompt.includes('sample@example.invalid') && !prompt.includes(row.id))
    return JSON.stringify({
      items: [
        { key: 2, value: 'Unknown option' },
        { key: 1, value: 'oNe' },
      ],
    })
  })
  assert.equal(db.serial, serial)
  assert.deepEqual(
    preview.items.map((i) => [i.value, i.truncated]),
    [
      ['One', false],
      [null, true],
    ],
  )
  assert.match(preview.items[1].reason!, /existing option/)
  const edits = [
    { ...ref(row), value: 'One' },
    { ...ref(long), value: 'Four' },
  ]
  assert.throws(() => applyFill(db, { ...target, edits }), /existing option/)
  assert.equal(db.get(row.id).rev, 1)
  const result = applyFill(db, { ...target, edits: edits.slice(0, 1) })
  assert.equal(result.changed, 1)
  const latest = db.get(row.id)
  assert.equal(latest.props.Topic, 'One')
  assert.equal(db.get(long.id).rev, 1)
  const replace = { ...target, edits: [{ ...ref(latest), value: 'Two' }] }
  assert.throws(() => applyFill(db, replace), /empty cells/)
  applyFill(db, { ...replace, replace_existing: true })
  assert.equal(db.get(row.id).props.Topic, 'Two')
  assert.deepEqual(
    normaliseFill({ name: 'Tags', type: 'multi_select', options: ['Good', 'Bad'] }, ['good', 'Good', 'bad']),
    ['Good', 'Bad'],
  )
})
test('Stale edits during inference, model keys, disabled properties and locks cannot change rows', async (t) => {
  const { db, row, long, p, target, ask } = create(t)
  const answers = async () =>
    JSON.stringify({
      items: [
        { key: 1, value: 'One' },
        { key: 2, value: 'Two' },
      ],
    })
  await assert.rejects(previewFill(db, { ...ask, property: 'Recipient' }, answers), /Choose text/)
  await assert.rejects(
    previewFill(db, { ...ask, rows: [ref(row), { ...ref(row), id: pageUrl(row.id) }] }, answers),
    /once/,
  )
  await assert.rejects(
    previewFill(db, ask, async () =>
      JSON.stringify({
        items: [
          { key: 2, value: 'One' },
          { key: 2, value: 'Two' },
        ],
      }),
    ),
    /complete table/,
  )
  await assert.rejects(
    previewFill(db, ask, async () => {
      db.update(long.id, { title: 'More recent' }, long.rev)
      return answers()
    }),
    /row changed/,
  )
  const edits = [
    { ...ref(row), value: 'Two' },
    { ...ref(long), value: 'One' },
  ]
  assert.throws(() => applyFill(db, { ...target, edits }), /row changed/)
  assert.equal(db.get(row.id).rev, 1)
  const locked = db.update(long.id, { locked: true })
  assert.throws(
    () => applyFill(db, { ...target, edits: [edits[0], { ...ref(locked), value: 'One' }] }),
    /unlocked/,
  )
  assert.throws(() => checkOptions(p.db!.fields[0], { task: 'translate' }), /language/)
  db.update(p.id, { title: 'Changed database' })
  assert.throws(() => applyFill(db, { ...target, edits }), /database changed/)
})
test('Autofill obeys existing change rules and rolls back earlier rows if the target is rewritten', async (t) => {
  const { db, p, row, long, target } = create(t)
  const revised = db.update(p.id, {
    db: {
      ...p.db!,
      rules: [
        { id: 'test', enabled: true, trigger: 'change', field: 'Topic', value: 'Two', set: { Topic: 'One' } },
      ],
    },
  })
  const changes = {
    ...target,
    expected_revision: revised.rev,
    edits: [
      { ...ref(row), value: 'One' },
      { ...ref(long), value: 'Two' },
    ],
  }
  assert.throws(() => applyFill(db, changes), /rule/)
  assert.equal(db.get(row.id).rev, 1)
  assert.equal(db.get(long.id).rev, 1)
})
