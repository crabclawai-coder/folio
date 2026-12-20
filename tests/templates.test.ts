import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { defaultChoice, emptyRow, templateSetting, templateContent } from '../core/templates'
import { newDatabase, today, addDays, pageUrl } from '../core/types'
import { blocksText, parseMarkdown } from '../core/blocks'

function sample(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'folio-tpl-'))
  const db = new Workspace(dir, 'Local tester')
  t.after(() => {
    db.close()
    rmSync(dir, { force: true, recursive: true })
  })
  db.settings({ user: 'Reviewer' })
  const settings = newDatabase(true)
  settings.fields.push(
    { name: 'Brief', type: 'text' },
    { name: 'Hours', type: 'number' },
    { name: 'Flag', type: 'checkbox' },
  )
  settings.views[0].filters = [{ field: 'Priority', op: 'is', value: 'Medium' }]
  settings.rules = [{ id: 'default', enabled: true, trigger: 'create', set: { Owner: 'Creator' } }]
  const parent = db.create({ title: 'Reviews', kind: 'database', db: settings })
  const page = db.create({
    title: 'Review {{today}}',
    parent: parent.id,
    icon: '📓',
    template: true,
    props: { Priority: 'Low', Status: 'In progress', Brief: 'With {{me}}', Flag: true, Hours: 4 },
  })
  const part = db.create({
    parent: page.id,
    title: 'Follow up {{tomorrow}}',
    markdown: 'Self [Parent](' + pageUrl(page.id) + ')',
  })
  const template = db.update(page.id, {
    blocks: parseMarkdown(
      'Hello **{{me}}**\n\n- [ ] Book for {{tomorrow}}\n\n[Steps](' +
        pageUrl(part.id) +
        ')\n\n```text\n{{me}}\n```',
    ),
  })
  const defaults = templateSetting(parent, db.children(parent.id), template.id)
  const root = db.update(parent.id, { db: defaults })
  return { db, template, root, view: settings.views[0].id, part }
}
test('Database templates honour view filters, board overrides, explicit empty views, tokens and copied subpages', (t) => {
  const { db, root, template, view, part } = sample(t)
  const opts = { view, expected: root.rev, templateRevision: template.rev }
  const result = db.createFromTemplate(root.id, opts)
  assert.equal(result.title, 'Review ' + today())
  assert.equal(result.props.Priority, 'Medium')
  assert.equal(result.props.Status, 'In progress')
  assert.equal(result.props.Owner, 'Creator')
  assert.equal(result.props.Brief, 'With Reviewer')
  assert.equal(result.template, false)
  assert.equal(result.icon, template.icon)
  assert.equal(template.props.Owner, undefined)
  assert.equal(result.props.Hours, 4)
  assert.notEqual(result.blocks[0].id, template.blocks[0].id)
  const text = blocksText(result.blocks, true)
  assert.match(text, /Reviewer/)
  assert.match(text, /\{\{me\}\}/)
  const child = db.children(result.id)[0]
  assert.equal(child.title, 'Follow up ' + addDays(today(), 1))
  assert.ok(text.includes(pageUrl(child.id)))
  assert.ok(blocksText(db.get(child.id).blocks, true).includes(pageUrl(result.id)))
  assert.ok(!text.includes(pageUrl(part.id)))
  assert.equal(
    db.createFromTemplate(root.id, { ...opts, props: { Priority: 'High', Due: '2026-01-02' } }).props
      .Priority,
    'High',
  )
  assert.equal(defaultChoice(root.db!, view), template.id)
  const config = templateSetting(root, [], null, view)
  assert.equal(defaultChoice(config, view), null)
  const updated = db.update(root.id, { db: config })
  assert.equal(db.createFromTemplate(root.id, { view, expected: updated.rev }).title, '')
  assert.equal(defaultChoice(templateSetting(updated, [], null, view, true), view), template.id)
  assert.throws(() => db.createFromTemplate(root.id, opts), /database has changed/)
  assert.equal(db.get(template.id).title, 'Review {{today}}')
  assert.equal(templateContent(template, 'Chris', '2024-02-28').title, 'Review 2024-02-28')
})
test('Filling a blank row preserves its identity, existing values including zero and false, and refuses a second fill', (t) => {
  const { db, root, template } = sample(t)
  const row = db.create({
    parent: root.id,
    title: 'A particular visit',
    icon: '🌸',
    props: { Priority: 'High', Flag: false, Hours: 0 },
  })
  const opts = { existing: { id: row.id, rev: row.rev }, expected: root.rev, templateRevision: template.rev }
  assert.ok(emptyRow(row))
  const updated = db.createFromTemplate(root.id, opts)
  assert.equal(updated.id, row.id)
  assert.equal(updated.title, row.title)
  assert.equal(updated.icon, row.icon)
  assert.equal(updated.props.Priority, 'High')
  assert.equal(updated.props.Hours, 0)
  assert.equal(updated.props.Flag, false)
  assert.equal(updated.props.Brief, 'With Reviewer')
  assert.equal(db.children(row.id).length, 1)
  assert.equal(db.version(row.id, 1).blocks.length, 0)
  assert.throws(
    () => db.createFromTemplate(root.id, { ...opts, existing: { id: row.id, rev: updated.rev } }),
    /empty/,
  )
  assert.equal(db.children(root.id).length, 2)
  assert.equal(db.get(row.id).rev, 2)
})
test('Templates validate ownership, revision and lock state, and remap when a database is duplicated', (t) => {
  const { db, root, template, view } = sample(t)
  const another = db.create({ kind: 'database' })
  const opts = { view, expected: root.rev, templateRevision: template.rev }
  assert.throws(() => templateSetting(another, db.children(root.id), template.id), /this database/)
  const copy = db.createFromTemplate(root.id, { ...opts, copyAsTemplate: true })
  assert.ok(copy.template)
  assert.equal(copy.title, 'Review {{today}} (copy)')
  const other = db.duplicate(root.id)
  const newTemplate = db.get(other.db!.defaultTemplate!)
  assert.ok(newTemplate.template)
  assert.equal(newTemplate.parent, other.id)
  assert.notEqual(newTemplate.id, template.id)
  assert.equal(
    db.createFromTemplate(other.id, { view, expected: other.rev, templateRevision: newTemplate.rev }).parent,
    other.id,
  )
  db.update(template.id, { title: 'Changed after preview' })
  assert.throws(() => db.createFromTemplate(root.id, opts), /template has changed/)
  assert.throws(
    () =>
      db.createFromTemplate(another.id, {
        template: template.id,
        expected: another.rev,
        templateRevision: template.rev + 1,
      }),
    /this database/,
  )
  db.update(root.id, { locked: true })
  assert.throws(() => db.createFromTemplate(root.id, opts), /unlocked/)
  assert.equal(db.verify().missingLinks.length, 0)
})
test('Relation values on a template are inactive until a new instance is created', (t) => {
  const { db } = sample(t)
  const right = db.create({ kind: 'database' })
  const left = db.create({ kind: 'database' })
  const a = db.update(left.id, {
    db: { ...left.db!, fields: [{ name: 'Links', type: 'relation', relation: right.id }] },
  })
  const b = db.update(right.id, {
    db: { ...right.db!, fields: [{ name: 'Back', type: 'relation', relation: left.id }] },
  })
  const target = db.create({ parent: b.id })
  db.setRelationPair(a.id, 'Links', 'Back', a.rev, b.rev)
  const p = db.get(left.id)
  const template = db.create({ parent: left.id, template: true, props: { Links: [target.id] } })
  assert.ok(!db.get(target.id).props.Back)
  const row = db.createFromTemplate(left.id, {
    template: template.id,
    templateRevision: template.rev,
    expected: p.rev,
  })
  assert.deepEqual(db.get(target.id).props.Back, [row.id])
})
