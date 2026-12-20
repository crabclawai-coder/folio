import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { newDatabase } from '../core/types'
import { projectFields, taskPlan, outlineRows } from '../core/projects'

function fixture(t: import('node:test').TestContext) {
  const db = new Workspace(mkdtempSync(join(tmpdir(), 'folio-project-')))
  t.after(() => {
    db.close()
    rmSync(db.root, { recursive: true, force: true })
  })
  const table = db.create({ title: 'Launch', kind: 'database', db: newDatabase(true) })
  const result = db.configureProject(
    table.id,
    { add_parent: true, add_dependency: true, view_id: table.db!.views[0].id, hierarchy: 'nested' },
    table.rev,
  )
  const one = db.create({ parent: table.id, title: 'Plan', props: { Due: '2026-11-30' } })
  const two = db.create({ parent: table.id, title: 'Research', props: { Due: '2026-11-20' } })
  const three = db.create({
    parent: table.id,
    title: 'Draft',
    props: { 'Parent task': [one.id], 'Depends on': [two.id], Due: '2026-11-19' },
  })
  const four = db.create({
    parent: table.id,
    title: 'Review',
    props: { 'Parent task': [one.id], 'Depends on': [three.id], Due: '2026-11-22' },
  })
  return { db, table: result, one, two, three, four }
}
test('task dependencies, schedule conflicts and outstanding prerequisite chains stay in sync', (t) => {
  const { db, table, one, two, three, four } = fixture(t)
  let graph = taskPlan(db.list())
  assert.equal(graph.info(four.id).state, 'blocked')
  assert.deepEqual(graph.chain(four.id), [three.id, two.id])
  assert.deepEqual(graph.info(three.id).conflicts, [two.id])
  assert.deepEqual(graph.info(one.id).subtasks, [three.id, four.id])
  assert.deepEqual(db.get(one.id).props.Subtasks, [three.id, four.id])
  assert.deepEqual(db.get(two.id).props.Unblocks, [three.id])
  assert.equal(db.get(three.id).props.Due, '2026-11-19')
  assert.equal(graph.info(one.id).completed, 0)
  db.update(two.id, { props: { Status: 'Done' } })
  graph = taskPlan(db.list())
  assert.equal(graph.info(three.id).state, 'unblocked')
  assert.deepEqual(graph.chain(four.id), [three.id])
  db.update(three.id, { props: { Status: 'Done' } })
  graph = taskPlan(db.list())
  assert.equal(graph.info(one.id).completed, 1)
  assert.equal(graph.info(four.id).state, 'unblocked')
  db.trash(three.id)
  assert.deepEqual(taskPlan(db.list()).info(four.id).unavailable, [three.id])
  db.trash(three.id, true)
  assert.equal(taskPlan(db.list()).info(four.id).state, 'unblocked')
  const off = db.configureProject(table.id, { parent: null, dependency: null }, table.rev)
  assert.equal(projectFields(off).parent, undefined)
  assert.equal(projectFields(off).dependency, undefined)
  assert.deepEqual(db.get(one.id).props.Subtasks, [three.id, four.id])
})
test('cyclic edges and second parents are rejected in either direction and roll back entirely', (t) => {
  const { db, one, two, three, four } = fixture(t)
  const serial = db.serial
  assert.throws(() => db.update(two.id, { props: { 'Depends on': [four.id] } }), /circular/)
  assert.throws(() => db.update(four.id, { props: { Unblocks: [two.id] } }), /circular/)
  assert.throws(() => db.update(one.id, { props: { 'Parent task': [four.id] } }), /circular/)
  assert.throws(() => db.update(three.id, { props: { Subtasks: [one.id] } }), /circular/)
  assert.throws(() => db.update(two.id, { props: { Subtasks: [three.id] } }), /only one parent/)
  assert.equal(db.serial, serial)
  assert.deepEqual(db.get(three.id).props['Parent task'], [one.id])
  db.update(three.id, { props: { 'Parent task': [two.id] } })
  assert.deepEqual(db.get(one.id).props.Subtasks, [four.id])
  assert.deepEqual(db.get(two.id).props.Subtasks, [three.id])
})
test('nest, collapse and filter sub-items while preserving manual order within siblings', (t) => {
  const { db, table, one, two, three, four } = fixture(t)
  const v = table.db!.views[0]
  assert.deepEqual(
    db.query(table.id, v).rows.map((r) => r.id),
    [one.id, three.id, four.id, two.id],
  )
  assert.deepEqual(
    db.query(table.id, { ...v, hierarchy: 'parents' }).rows.map((r) => r.id),
    [one.id, two.id],
  )
  const rows = db.children(table.id)
  const plan = outlineRows(rows, projectFields(table).parent, 'nested', [one.id])
  assert.deepEqual(
    plan.rows.map((r) => r.id),
    [one.id, two.id],
  )
  assert.deepEqual(
    db.query(table.id, v, 'draft').rows.map((r) => r.id),
    [three.id],
  )
  assert.equal(db.query(table.id).total, 4)
})
