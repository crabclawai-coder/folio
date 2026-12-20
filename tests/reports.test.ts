import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Workspace } from '../core/store'
import { report, periodLabel } from '../core/reports'
import { portable, unpack, restorePortable } from '../core/transfer'
test('Dashboard filters and aliases follow linked rows through rename, duplicate and restore', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-test-reports-'))
  const db = new Workspace(root),
    target = new Workspace(join(root, 'restore'))
  t.after(() => {
    db.close()
    target.close()
    rmSync(root, { recursive: true, force: true })
  })
  const project = db.create({
    kind: 'database',
    title: 'Projects',
    db: {
      title: 'Name',
      fields: [
        { name: 'Labels', type: 'multi_select' },
        { name: 'Value', type: 'number' },
        { name: 'Done', type: 'checkbox' },
      ],
      views: [{ name: 'All', type: 'table', id: 'table' }],
    },
  })
  for (const [i, v] of [10, -2, 23].entries())
    db.create({
      parent: project.id,
      title: 'Order ' + i,
      props: { Labels: i === 1 ? ['A'] : ['A', 'B'], Value: v, Done: i === 2 },
    })
  const split = report(
    project,
    { name: 'Compare', id: 'table', type: 'chart', group: 'Labels', splitBy: 'Done', metric: 'Value' },
    db.list(),
    '',
    'table',
    'A',
    'false',
  )[0]
  assert.equal(split.matching, 2)
  assert.equal(split.groups?.[0].series?.[0].value, 8)
  const host = db.create({
    kind: 'database',
    title: 'Overview',
    db: {
      title: 'Title',
      fields: [{ name: 'Done', type: 'checkbox' }],
      views: [
        {
          type: 'dashboard',
          name: 'Report',
          id: 'report',
          filters: [{ field: 'Done', op: 'is', value: false }],
          widgets: [
            {
              id: 'sales',
              title: 'Income',
              source: project.id,
              kind: 'chart',
              group: 'Labels',
              metric: 'Value',
              view: 'table',
            },
          ],
        },
      ],
    },
  })
  const read = (workspace: Workspace) => {
    const item = workspace.list().find((p) => p.title === 'Overview')!
    return report(item, item.db!.views[0], workspace.list())[0]
  }
  assert.equal(read(db).count, 2)
  assert.equal(read(db).value, 8)
  assert.deepEqual(
    read(db).groups?.map((g) => g.value),
    [8, 10],
  )
  assert.equal(report(host, host.db!.views[0], db.list(), '', 'sales', 'B')[0].matching, 1)
  db.renameField(project.id, 'Value', 'Amount', project.rev)
  assert.equal(read(db).value, 8)
  target.create({ title: 'Unrelated' })
  restorePortable(target, unpack(portable(db)))
  assert.equal(read(target).value, 8)
  assert.notEqual(read(target).source, project.id)
  assert.equal(periodLabel('2024-01-01', 'week'), '2024-01-01')
  assert.equal(periodLabel('2026-01-01', 'week'), '2025-12-29')
})
