import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { newDatabase } from '../core/types'
import { collectContext } from '../core/context'
test('local AI uses the relevant part of long notes, all rows for summaries, separate chat and no unrelated fallback', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-excerpts-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const project = db.create({ title: 'Orders', kind: 'database', db: newDatabase(true) })
  db.transaction(() => {
    for (let i = 1; i <= 310; i++)
      db.create({
        parent: project.id,
        title: i === 309 ? 'Scarlet train station' : 'Deliver different stock ' + i,
        props: { Priority: i === 309 ? 'Critical' : 'High', Status: i === 309 ? 'In progress' : 'Done' },
      })
  })
  const key = db.create({
    title: 'Diary',
    markdown:
      'First section. '.repeat(2000) +
      'Daily briefing, Violet aircraft number 7710. ' +
      'Unrelated matter. '.repeat(3100),
  })
  db.settings({ recent: [key.id] })
  const question = 'What is the priority of the scarlet train?'
  const table = collectContext(db, question, [project.id])
  assert.match(table.material[0], /Scarlet train station/)
  assert.match(table.material[0], /Critical/)
  assert.match(table.material[0], /1 open, 309 completed/)
  const evidence = collectContext(db, 'Identify the violet aircraft.', [key.id])
  assert.match(evidence.material[0], /Violet aircraft number 7710/)
  assert.ok(evidence.material[0].length <= 24000)
  assert.equal(collectContext(db, question).material.length, 0)
  assert.equal(collectContext(db, 'Unmatchedtokenextra', [], true).material.length, 0)
  assert.equal(collectContext(db, 'violet aircraft', [], true).sources[0].id, key.id)
})
test('A saved view supplies exactly its matching and visible row excerpts, counts, totals and independent links', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-view-context-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const config = newDatabase(true)
  config.fields.push({ name: 'Cost', type: 'number' }, { name: 'Secret', type: 'text' })
  config.views[0].visible = ['Status', 'Cost']
  config.views[0].filters = [{ field: 'Status', op: 'is', value: 'In progress' }]
  config.views[1].group = 'Status'
  config.views[1].hiddenGroups = ['In progress']
  const project = db.create({
    kind: 'database',
    title: 'Gallery',
    markdown: 'Private project description',
    db: config,
  })
  const active = db.create({
    parent: project.id,
    title: 'Show',
    props: { Status: 'In progress', Cost: 189.25, Secret: 'Private field' },
  })
  const done = db.create({
    parent: project.id,
    title: 'Off site',
    props: { Status: 'Done', Cost: 222, Secret: 'Previous field' },
  })
  const link = (index: number) => 'folio://page/' + project.id + '?v=' + config.views[index].id
  const { sources, material } = collectContext(db, 'What is the cost?', [link(0), link(1), link(0)])
  assert.equal(sources.length, 2)
  assert.equal(sources[0].url, link(0))
  assert.equal(sources[0].count, 1)
  assert.deepEqual(
    sources[0].rows?.map((r) => r.id),
    [active.id],
  )
  assert.deepEqual(
    sources[1].rows?.map((r) => r.id),
    [done.id],
  )
  assert.match(material[0], /1 open, 0 completed/)
  assert.match(material[0], /Sums for these rows.*189\.25/)
  assert.doesNotMatch(material[0], /Secret|Private|Off site|222/)
  assert.match(material[1], /0 open, 1 completed/)
  assert.doesNotMatch(material[1], /Show|189\.25/)
  assert.throws(() => collectContext(db, 'What is the cost?', [link(0) + 'missing']), /unavailable/)
  const all = collectContext(db, 'Cost', [project.id])
  assert.equal(all.sources[0].count, 2)
  assert.match(all.material[0], /411\.25/)
  assert.match(all.material[0], /Private project description/)
})
test('Very large views mark incomplete row excerpts and return only the rows the model was given', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-ai-count-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const project = db.create({ kind: 'database', title: 'Inventory' })
  db.transaction(() => {
    for (let i = 0; i < 215; i++) db.create({ title: 'Item ' + i, parent: project.id })
  })
  const { sources, material } = collectContext(db, 'Count', [project.id])
  assert.equal(sources[0].count, 215)
  assert.equal(sources[0].rows?.length, 100)
  assert.equal((material[0].match(/^Row \d+ · /gm) || []).length, 100)
  assert.match(sources[0].notice || '', /215 rows in total · 100 included/)
  assert.ok(material[0].length <= 24000)
})
