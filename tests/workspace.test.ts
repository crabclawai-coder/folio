import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { formula } from '../core/compute'
import { parseMarkdown, blocksText } from '../core/blocks'
import { newDatabase, pageUrl } from '../core/types'
import { importFiles, portable, fileBlock, unpack, restorePortable } from '../core/transfer'
import { zipSync, strToU8 } from 'fflate'
function instance() {
  return new Workspace(mkdtempSync(tmpdir() + '/folio-tests-'))
}
test('conflicts, revisions and transaction rollback across independent clients', () => {
  const db = instance(),
    other = new Workspace(db.root, 'Codex')
  const p = db.create({ title: 'Start', markdown: 'A ship' })
  const edit = other.update(p.id, { title: 'Arrival' }, p.rev)
  assert.throws(() => db.update(p.id, { title: 'Late' }, p.rev), /Conflict/)
  assert.equal(db.get(p.id).title, 'Arrival')
  const restored = db.restoreVersion(p.id, 1, edit.rev)
  assert.equal(restored.title, 'Start')
  assert.equal(db.version(p.id, 2).title, 'Arrival')
  assert.throws(() =>
    db.transaction(() => {
      db.create({ title: 'Should roll back' })
      db.update('missing', {})
    }),
  )
  assert.equal(db.list().length, 1)
  assert.equal(db.search('arrival').length, 0)
  other.close()
  db.close()
})
test('nested trash, restore, copy, cycle protection, locking, backlinks', () => {
  const db = instance()
  const root = db.create({ title: 'Parent' })
  const child = db.create({ title: 'Child', parent: root.id, markdown: '[Parent](' + pageUrl(root.id) + ')' })
  const deleted = db.create({ title: 'Gone', parent: child.id })
  assert.throws(() => db.update(root.id, { parent: child.id }), /itself/)
  db.trash(deleted.id)
  db.trash(root.id)
  assert.equal(db.list().length, 0)
  db.trash(root.id, true)
  assert.equal(db.list().length, 2)
  assert.equal(db.backlinks(root.id)[0].id, child.id)
  const copy = db.duplicate(root.id)
  assert.equal(db.children(copy.id).length, 1)
  assert.equal(db.backlinks(copy.id).length, 1)
  db.update(root.id, { locked: true })
  assert.throws(() => db.update(root.id, { title: 'Bypass' }), /Unlock/)
  db.close()
})
test('database formulas, rollups, filter logic, property migration and rules', () => {
  const db = instance(),
    config = newDatabase(true)
  config.fields.push(
    { name: 'Qty', type: 'number' },
    { name: 'Price', type: 'number' },
    { name: 'Cost', type: 'formula', formula: 'round(prop("Qty") * [Price], 2)' },
  )
  config.rules = [
    {
      id: 'rule',
      enabled: true,
      trigger: 'change',
      field: 'Status',
      value: 'Done',
      set: { Priority: 'Low' },
    },
  ]
  const tasks = db.create({ kind: 'database', db: config })
  const first = db.create({
    parent: tasks.id,
    title: 'Freight',
    props: { Qty: 3, Price: 4.2, Priority: 'High' },
  })
  const second = db.create({ parent: tasks.id, title: 'Boxes', props: { Qty: 2, Price: 3 } })
  assert.equal(db.query(tasks.id, { sorts: [{ field: 'Cost', desc: true }] }).rows[0].properties.Cost, 12.6)
  assert.equal(db.query(tasks.id, { filters: [{ field: 'Cost', op: 'at least', value: 10 }] }).total, 1)
  db.update(first.id, { props: { Status: 'Done' } })
  assert.equal(db.get(first.id).props.Priority, 'Low')
  db.renameField(tasks.id, 'Qty', 'Quantity')
  assert.equal(db.get(first.id).props.Quantity, 3)
  const group = newDatabase()
  group.fields.push(
    { name: 'Items', type: 'relation', relation: tasks.id },
    { name: 'Total', type: 'rollup', source: 'Items', target: 'Cost', aggregation: 'sum' },
  )
  const projects = db.create({ kind: 'database', db: group })
  db.create({ parent: projects.id, props: { Items: [first.id, second.id] } })
  assert.equal(db.query(projects.id).rows[0].properties.Total, 18.6)
  assert.throws(() => formula('process.exit()', () => null))
  assert.equal(
    formula('if([x] > 2, "yes", "no")', () => 3),
    'yes',
  )
  db.close()
})
test('rich Markdown, reversible suggestion, full backup with files, restores alongside existing data', () => {
  const db = instance()
  const f = db.addFile('proof.txt', 'text/plain', Buffer.from('proof'))
  const p = db.create({
    title: 'Root',
    blocks: [
      ...parseMarkdown('## Travel\n\n- [x] Checked\n- [ ] Pending\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'),
      fileBlock(f),
    ],
  })
  const c = db.comment(p.id, 'Clarify', { quote: 'Pending', suggestion: 'In review' })
  db.changeComment(c.id, { accepted: true })
  assert.match(blocksText(db.get(p.id).blocks, true), /\[ \] In review/)
  const out = portable(db)
  const dest = instance()
  const restored = restorePortable(dest, unpack(out))
  assert.equal(restored.count, 1)
  assert.deepEqual(dest.get(p.id), db.get(p.id))
  assert.deepEqual(dest.history(p.id), db.history(p.id))
  assert.equal(readFileSync(dest.file(f.id).path, 'utf8'), 'proof')
  assert.equal(dest.comments(p.id)[0].resolved, true)
  restorePortable(dest, unpack(out))
  assert.equal(dest.list().length, 3)
  assert.equal(dest.comments().length, 2)
  assert.deepEqual(dest.verify().badFiles, [])
  assert.ok(db.snapshot().endsWith('.sqlite'))
  db.close()
  dest.close()
})
test('Notion-style ZIP with child pages, CSV, row content and attached images', () => {
  const db = instance()
  const content = zipSync({
    'Parent.md': strToU8('# Parent\n\n[Tasks](Parent/Tasks.csv)\n\n![pic](Parent/x.png)'),
    'Parent/Tasks.csv': strToU8('Name,Status,Quantity\nFirst,Started,4\nSecond,Done,6'),
    'Parent/Tasks/First.md': strToU8('# First\n\nContents preserved'),
    'Parent/x.png': new Uint8Array([1, 2, 3]),
  })
  importFiles(db, { 'export.zip': content })
  const table = db.list().find((p) => p.db)!
  assert.equal(db.query(table.id).total, 2)
  assert.equal(db.search('preserved').length, 1)
  assert.equal(db.backlinks(table.id)[0].title, 'Parent')
  assert.equal(db.verify().files, 1)
  assert.throws(() => unpack(zipSync({ '../bad.txt': strToU8('bad') })))
  db.close()
})

test('a stale suggestion cannot fall back to identical text in a different block', () => {
  const db = instance()
  try {
    const page = db.create({ title: 'Duplicate passages', markdown: 'Draft text\n\nDraft text' })
    const c = db.comment(page.id, 'Clarify', {
      block: page.blocks[1].id,
      quote: 'Draft',
      suggestion: 'Final',
    })
    const blocks = structuredClone(page.blocks)
    blocks[1].content = parseMarkdown('Reworked text')[0].content
    db.update(page.id, { blocks }, page.rev)
    assert.throws(() => db.changeComment(c.id, { accepted: true }), /changed/)
    const remaining = db.get(page.id)
    assert.equal(remaining.rev, page.rev + 1)
    assert.deepEqual(remaining.blocks, blocks)
    assert.equal(db.comments(page.id)[0].resolved, false)
  } finally {
    db.close()
  }
})

test('a writing brief stays local until enabled for connected clients and is never run from page context', async () => {
  const { readSkill, userBrief } = await import('../core/skills')
  const db = instance()
  try {
    const p = db.create({ title: 'Prompt', markdown: 'Summarise as a list.' })
    const skill = db.configureSkill(
      p.id,
      { enabled: true, connected: false, locations: ['chat'], description: 'Short' },
      p.rev,
    )
    const pick = { id: p.id, rev: skill.rev }
    const view = readSkill(db, pick, false)
    assert.match(userBrief('', view), /Summarise as a list/)
    assert.throws(() => readSkill(db, pick, true), /enabled/)
    assert.equal(db.duplicate(p.id).skill, undefined)
    const next = db.update(p.id, { title: 'Revised brief' })
    assert.throws(() => readSkill(db, pick, false), /changed/)
    assert.throws(() => db.configureSkill(p.id, null, skill.rev), /Conflict/)
    assert.equal(db.configureSkill(p.id, null, next.rev).skill, undefined)
    assert.equal(blocksText(db.get(p.id).blocks), 'Summarise as a list.')
    const empty = db.create({ title: 'Empty' })
    assert.throws(() => db.configureSkill(empty.id, skill.skill!, 1), /instructions/)
  } finally {
    db.close()
  }
})
