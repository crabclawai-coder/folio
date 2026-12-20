import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { inferPairs } from '../core/relations'
import { newDatabase, pageUrl, sourceView } from '../core/types'
const make = (t: any) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-pairs-')),
    db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
test('mirrored relations backfill, handle conflicts, locks, duplication and history, then disconnect without losing data', (t) => {
  const db = make(t)
  const tasks = db.create({ title: 'Tasks', kind: 'database' })
  const config = newDatabase()
  config.fields.push({ name: 'Tasks', type: 'relation', relation: tasks.id })
  const jobs = db.create({ title: 'Jobs', kind: 'database', db: config })
  const t1 = db.create({ parent: tasks.id, title: 'Task A' })
  const j1 = db.create({ parent: jobs.id, title: 'Job 1', props: { Tasks: [pageUrl(t1.id)] } })
  assert.throws(() => db.setRelationPair(jobs.id, 'Tasks', 'Jobs', 2, tasks.rev), /Conflict/)
  assert.equal(db.get(tasks.id).db?.fields.length, 1)
  const enabled = db.setRelationPair(jobs.id, 'Tasks', 'Jobs', jobs.rev, tasks.rev)
  assert.equal(enabled.rows_changed, 1)
  assert.deepEqual(db.get(t1.id).props.Jobs, [j1.id])
  assert.deepEqual(db.get(j1.id).props.Tasks, [t1.id])
  assert.throws(() => db.update(t1.id, { title: 'stale' }, t1.rev), /Conflict/)
  const t2 = db.create({ title: 'Task B', parent: tasks.id, props: { Jobs: [j1.id] } })
  assert.deepEqual(db.get(j1.id).props.Tasks, [t1.id, t2.id])
  const j2 = db.duplicate(j1.id)
  assert.deepEqual(db.get(t2.id).props.Jobs, [j1.id, j2.id])
  const copy = db.duplicate(jobs.id)
  assert.equal(copy.db?.fields[1].paired, undefined)
  assert.deepEqual(db.get(t2.id).props.Jobs, [j1.id, j2.id])
  db.update(t2.id, { locked: true })
  const last = db.get(j1.id).rev
  assert.throws(() => db.update(j1.id, { props: { Tasks: [] } }), /Unlock/)
  assert.deepEqual(db.get(t1.id).props.Jobs, [j1.id, j2.id])
  assert.equal(db.get(j1.id).rev, last)
  db.update(t2.id, { locked: false })
  const updated = db.update(j1.id, { props: { Tasks: [] } })
  assert.deepEqual(db.get(t2.id).props.Jobs, [j2.id])
  db.restoreVersion(j1.id, last, updated.rev)
  assert.deepEqual(new Set(db.get(t2.id).props.Jobs as string[]), new Set([j1.id, j2.id]))
  assert.throws(() => db.renameField(jobs.id, 'Tasks', 'Things'), /Disconnect/)
  db.setRelationPair(jobs.id, 'Tasks', null, enabled.rev, enabled.target_revision)
  assert.deepEqual(db.get(j1.id).props.Tasks, [t1.id, t2.id])
  db.update(t2.id, { props: { Jobs: [] } })
  assert.deepEqual(db.get(j1.id).props.Tasks, [t1.id, t2.id])
  assert.deepEqual(db.verify().missingLinks, [])
})
test('inference requires a non-empty unambiguous inverse and handles two directions in the same database', (t) => {
  const db = make(t)
  const cfg = newDatabase()
  const id = 'tasks'
  cfg.fields = ['Needs', 'Blocks', 'References', 'Empty'].map((name) => ({
    name,
    type: 'relation',
    relation: id,
  }))
  const linked = new Map([[id, cfg]])
  assert.equal(
    inferPairs(linked, [
      { id: 'a', parent: id, props: { Needs: ['b'] } },
      { id: 'b', parent: id, props: { Blocks: ['a'] } },
    ]),
    1,
  )
  assert.equal(cfg.fields[0].paired, 'Blocks')
  assert.equal(cfg.fields[2].paired, undefined)
  const items = db.create({ id, title: 'Tasks', kind: 'database', db: cfg })
  const a = db.create({ parent: items.id, title: 'A' }),
    b = db.create({ parent: items.id, title: 'B' })
  db.update(a.id, { props: { Needs: [b.id] } })
  assert.deepEqual(db.get(b.id).props.Blocks, [a.id])
  assert.throws(() => db.update(a.id, { props: { Needs: [a.id] } }), /different row/)
  db.update(b.id, { props: { Blocks: [] } })
  assert.deepEqual(db.get(a.id).props.Needs, [])
  const next = db.duplicate(items.id)
  assert.equal(next.db?.fields[0].paired, 'Blocks')
  const rows = db.children(next.id)
  db.update(rows[0].id, { props: { Needs: [rows[1].id] } })
  assert.deepEqual(db.get(rows[1].id).props.Blocks, [rows[0].id])
})
test('existing database, page, data source and linked view addresses resolve without creating duplicate rows', (t) => {
  const db = make(t)
  const schema = newDatabase()
  const id = 'a'.repeat(32),
    alias = 'b'.repeat(32),
    view = 'c'.repeat(32),
    source = 'e'.repeat(32)
  schema.views.push({ id: view, type: 'board', name: 'Other', sourcePage: alias })
  schema.collection = source
  const database = db.create({ kind: 'database', id, source: 'https://app.notion.com/p/' + id, db: schema })
  const urls = [
    'https://www.notion.so/site-' + alias + '?pvs=4',
    'view://' + view,
    'collection://' + source,
    'https://app.notion.com/p/' + id + '?v=' + view,
  ]
  for (const key of urls) {
    assert.equal(db.get(key).id, database.id)
    assert.equal(db.search(key)[0].id, id)
    assert.equal(sourceView(key, database.db), key.startsWith('collection') ? undefined : view)
  }
  assert.equal(db.list().length, 1)
})
