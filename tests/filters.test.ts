import test from 'node:test'
import assert from 'node:assert/strict'
import { matches, filterCaption, rowDefaults, checkFilters } from '../core/compute'
import { newDatabase, type View, type FilterNode } from '../core/types'
import { convertFilter } from '../core/notion'
import { Workspace } from '../core/store'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('three-level filter groups combine all and any. A property rename keeps nested rules and column preferences', (t) => {
  const db = new Workspace(mkdtempSync(join(tmpdir(), 'folio-filter-')))
  t.after(() => {
    db.close()
    rmSync(db.root, { recursive: true, force: true })
  })
  const schema = newDatabase(true),
    view: View = schema.views[0]
  view.match = 'and'
  view.filters = [
    { field: 'Status', op: 'is', value: 'In progress' },
    {
      match: 'or',
      filters: [
        { field: 'Priority', op: 'is', value: 'High' },
        {
          match: 'and',
          filters: [
            { field: 'Tags', op: 'one of', value: ['Client', 'Review'] },
            { field: 'Owner', op: 'is', value: 'Sam' },
          ],
        },
      ],
    },
  ]
  view.required = ['Owner']
  view.widths = { Owner: 259 }
  view.summary = { Owner: 'filled' }
  const parent = db.create({ title: 'Test filters', db: schema, kind: 'database' })
  for (const [title, Status, Priority, Owner] of [
    ['A', 'Done', 'High', 'Sam'],
    ['B', 'In progress', 'High', 'Alex'],
    ['C', 'In progress', 'Low', 'Sam'],
    ['D', 'In progress', 'Low', 'Alex'],
  ]) {
    db.create({ title, parent: parent.id, props: { Status, Priority, Owner, Tags: ['Review', 'Mock'] } })
  }
  assert.deepEqual(
    db.query(parent.id, view).rows.map((r) => r.title),
    ['B', 'C'],
  )
  assert.equal(
    filterCaption(view.filters[1]),
    '(Priority is High OR (Tags one of Client, Review AND Owner is Sam))',
  )
  assert.deepEqual(rowDefaults(schema, view), { Status: 'In progress' })
  assert.deepEqual(rowDefaults(schema, { ...view, match: 'or' }), {})
  const updated = db.renameField(parent.id, 'Owner', 'Lead', parent.rev).db!.views[0]
  assert.equal(updated.widths?.Lead, 259)
  assert.deepEqual(updated.required, ['Lead'])
  assert.deepEqual(updated.summary, { Lead: 'filled' })
  assert.deepEqual(
    db.query(parent.id, updated).rows.map((r) => r.title),
    ['B', 'C'],
  )
  const monster: FilterNode = { filters: view.filters, match: 'or' }
  assert.throws(() => checkFilters([monster]), /three levels/)
})
test('relative dates use calendar boundaries and Monday as the start of a week', () => {
  const day = '2026-12-20'
  assert.equal(matches('2026-12-20T23:00', { field: 'Due', op: 'today' }, day), true)
  assert.equal(matches('2026-12-14', { field: 'Due', op: 'this week' }, day), true)
  assert.equal(matches('2026-12-13', { field: 'Due', op: 'this week' }, day), false)
  assert.equal(matches('2026-12-21', { field: 'Due', op: 'next week' }, day), true)
  assert.equal(matches('2026-12-31', { field: 'Due', op: 'next 7 days' }, day), false)
  assert.equal(matches('2026-12-20T16:00', { field: 'Due', op: 'is', value: day }, day), true)
  assert.equal(matches('2026-12-21T02:00', { field: 'Due', op: 'after', value: day }, day), true)
  assert.equal(matches(null, { field: 'Due', op: 'overdue' }, day), false)
  assert.equal(matches(['A', 'B'], { field: 'Tags', op: 'none of', value: 'B, C' }), false)
})
test('nested Notion conditions with different properties remain a group', () => {
  assert.deepEqual(
    convertFilter({
      type: 'group',
      operator: 'or',
      filters: [
        { property: 'A', operator: 'enum_is', value: { value: 'Open' } },
        { property: 'B', operator: 'number_less_than', value: { value: 3 } },
      ],
    }),
    {
      match: 'or',
      filters: [
        { field: 'A', op: 'is', value: 'Open' },
        { field: 'B', op: 'before', value: 3 },
      ],
    },
  )
})
