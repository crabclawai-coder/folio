import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Workspace } from '../core/store'
import { readSprints, editSprint, suggestLoad } from '../core/sprints'
import { runButton } from '../core/actions'
import { blocksText } from '../core/blocks'
import { formula, type Fragment } from '../core/formula'
import type { Database } from '../core/types'
function fixture(t: { after: (f: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), 'folio-local16-')),
    db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
const base = (): Database => ({
  title: 'Task',
  fields: [
    { type: 'number', name: 'Effort' },
    { type: 'number', name: 'Cost' },
    { type: 'checkbox', name: 'Done' },
  ],
  views: [{ id: 'all', name: 'Tasks', type: 'table' }],
})
test('Rules work on creation, templates, renames and failed calculations roll back', (t) => {
  const db = fixture(t)
  const project = db.create({
    title: 'Estimates',
    kind: 'database',
    db: {
      ...base(),
      rules: [
        {
          id: 'rule',
          enabled: true,
          trigger: 'create',
          set: { Cost: '[Effort] * 20' },
          expressions: ['Cost'],
          pin: true,
          append: '- [ ] Check {{title}} · {{Effort}}',
          alertMinutes: 30,
        },
      ],
    },
  })
  const row = db.create({ parent: project.id, title: 'Prepare', props: { Effort: 3 } })
  assert.equal(row.props.Cost, 60)
  assert.ok(row.favourite)
  assert.match(blocksText(row.blocks), /Check Prepare · 3/)
  assert.ok(Date.parse(row.reminder!) > Date.now())
  const after = db.renameField(project.id, 'Effort', 'Hours', project.rev)
  const temp = db.create({ parent: project.id, template: true, title: 'Review', props: { Hours: 2 } })
  const copy = db.createFromTemplate(project.id, {
    expected: after.rev,
    template: temp.id,
    templateRevision: temp.rev,
  })
  assert.equal(copy.props.Cost, 40)
  assert.match(blocksText(copy.blocks), /Check Review · 2/)
  assert.ok(copy.favourite && copy.reminder)
  const cfg = db.get(project.id).db!
  cfg.rules![0].set.Cost = '1 / 0'
  db.update(project.id, { db: cfg }, after.rev)
  const count = db.children(project.id).length
  assert.throws(() => db.create({ parent: project.id, title: 'Invalid' }))
  assert.equal(count, db.children(project.id).length)
})
test('Sprints reject stale assignments and retain historic totals when moving open work', (t) => {
  const db = fixture(t)
  const { id } = db.create({ title: 'Plan', kind: 'database', db: base() })
  const todo = db.create({ parent: id, title: 'Open', props: { Effort: 7 } })
  const done = db.create({ parent: id, title: 'Done', props: { Effort: 2, Done: true } })
  const read = () => readSprints(db, id)
  const change = (args: Parameters<typeof editSprint>[3]) =>
    editSprint(db, id, read().rev, args, read().serial)
  change({ op: 'settings', estimate: 'Effort' })
  for (const name of ['One', 'Two']) change({ op: 'save', start: '2027-01-01', end: '2027-01-14', name })
  const [one, two] = read().cycles
  change({ op: 'assign', cycle: one.id, tasks: [todo.id, done.id] })
  change({ op: 'start', cycle: one.id })
  const stale = read()
  db.update(todo.id, { title: 'Revised' }, todo.rev)
  assert.throws(() => editSprint(db, id, stale.rev, { op: 'finish', cycle: one.id }, stale.serial), /changed/)
  change({ op: 'finish', cycle: one.id, target: two.id })
  db.update(todo.id, { props: { Effort: 20 } })
  const [first, second] = read().cycles
  assert.equal(first.stats.points, 9)
  assert.equal(first.stats.earned, 2)
  assert.equal(second.stats.points, 20)
  assert.deepEqual(second.tasks, [todo.id])
})
test('Combined views constrain source columns, names, types and matching records', (t) => {
  const db = fixture(t)
  const work = db.create({
    title: 'Team',
    kind: 'database',
    db: {
      ...base(),
      views: [
        {
          type: 'table',
          id: 'show',
          name: 'Open',
          visible: ['Effort'],
          filters: [{ field: 'Done', op: 'is', value: false }],
        },
      ],
    },
  })
  db.create({ parent: work.id, title: 'Comment', props: { Effort: 12, Cost: 472, Done: false } })
  db.create({ parent: work.id, title: 'Hidden', props: { Effort: 90, Done: true } })
  const summary = db.create({
    title: 'Overview',
    kind: 'database',
    db: {
      ...base(),
      views: [
        { type: 'combined', id: 'v', name: 'Combined', sources: [{ database: work.id, view: 'show' }] },
      ],
    },
  })
  const combined = summary.db!.views[0]
  const results = db.query(summary.id, combined)
  assert.equal(results.total, 1)
  assert.equal(results.rows[0].properties.Cost, null)
  assert.equal(results.rows[0].properties.Effort, 12)
  assert.equal(db.query(summary.id, combined, '472').total, 0)
})
test('Balanced preview respects the current workload, capacity, filters and blockers', (t) => {
  const db = fixture(t)
  const config = base()
  config.fields.push({ name: 'Owner', type: 'text' })
  const { id } = db.create({ kind: 'database', title: 'Sprint', db: config })
  for (const [name, points] of [
    ['Red', 6],
    ['Red', 2],
    ['Blue', 2],
    ['Blue', 1],
    ['Yellow', 0],
  ] as const)
    db.create({ parent: id, title: name, props: { Owner: name, Effort: points } })
  const read = () => readSprints(db, id)
  const change = (args: Parameters<typeof editSprint>[3]) =>
    editSprint(db, id, read().rev, args, read().serial)
  change({ op: 'settings', owner: 'Owner', estimate: 'Effort' })
  change({ op: 'save', name: 'One', capacity: 8, start: '2027-01-01', end: '2027-01-12' })
  change({ op: 'assign', cycle: read().cycles[0].id, tasks: [read().rows.find((r) => r.points === 6)!.id] })
  const plan = read(),
    cycle = plan.cycles[0]
  const rows = plan.rows.map((r) => ({ ...r, blocked: r.points === 1 }))
  assert.deepEqual(suggestLoad(rows, cycle), [rows.find((r) => r.title === 'Blue' && r.points === 2)!.id])
  assert.deepEqual(
    suggestLoad(
      rows.filter((r) => r.title === 'Yellow'),
      cycle,
    ),
    [],
  )
  assert.deepEqual(read(), plan)
})
test('Rich lists preserve marks and item links through join without changing the text', () => {
  const rich: Fragment[] = []
  const source = 'join(map(list("A","B"),link(style(current,"b"),"https://example.org/"+current))," / ")'
  assert.equal(
    formula(source, () => null, { rich }),
    'A / B',
  )
  assert.equal(
    formula(source, () => null),
    'A / B',
  )
  assert.deepEqual(
    rich.map((p) => p.text),
    ['A', ' / ', 'B'],
  )
  assert.deepEqual(rich[0].marks, ['b'])
  assert.equal(rich[1].href, undefined)
  assert.equal(rich[2].href, 'https://example.org/B')
})
test('Styled conditional values keep original plain values and nested links', () => {
  const rich: Fragment[] = []
  const text = formula(
    'if(true,link(style("Go","b","green"),"https://example.org") + style(" now","i"),"skip")',
    () => null,
    { rich },
  )
  assert.equal(text, 'Go now')
  assert.equal(rich[0].href, 'https://example.org')
  assert.deepEqual(rich[1].marks, ['i'])
})
test('Page actions are explicit and a stale plan cannot create duplicate subpages', (t) => {
  const db = fixture(t)
  const page = db.create({
    title: 'Brief',
    blocks: [
      {
        id: 'btn',
        type: 'button',
        props: {
          title: 'Review',
          recipe: JSON.stringify({
            name: 'Review',
            steps: [
              { type: 'child', title: 'Follow up {{title}}' },
              { type: 'comment', text: 'Reviewed' },
            ],
          }),
        },
      },
    ],
  })
  const preview = runButton(db, page.id, 'Review', page.rev, undefined, 'btn')
  if (!('token' in preview)) throw Error('Missing plan')
  assert.equal(db.children(page.id).length, 0)
  runButton(db, page.id, 'Review', page.rev, preview.token, 'btn')
  assert.equal(db.children(page.id)[0].title, 'Follow up Brief')
  assert.throws(() => runButton(db, page.id, 'Review', page.rev, preview.token, 'btn'))
})
