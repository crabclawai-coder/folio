import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { linkedUrl, isPageLink, sourceView, blockInLink, newDatabase } from '../core/types'

test('search applies quoted phrases, title constraints, scope, dates and content filters before pagination', (t) => {
  const db = new Workspace(mkdtempSync(join(tmpdir(), 'folio-find-')))
  t.after(() => {
    db.close()
    rmSync(db.root, { recursive: true, force: true })
  })
  const parent = db.create({ title: 'Design' })
  const red = db.create({
    title: 'Red boat',
    parent: parent.id,
    createdBy: 'Em',
    markdown: '- [ ] Make the sail blue',
    updated: '2025-12-01T11:01:02Z',
  })
  const blue = db.create({
    title: 'Blue boat',
    markdown: 'First red boat',
    favourite: true,
    updated: '2025-10-01T11:00:00Z',
  })
  db.create({ title: 'Yellow boat', markdown: 'A red and blue boat' })
  db.comment(red.id, 'Test')
  assert.deepEqual(
    db
      .search('"red boat"')
      .map((p) => p.id)
      .sort(),
    [red.id, blue.id].sort(),
  )
  assert.deepEqual(
    db.search('blue', 20, undefined, undefined, 0, { titleOnly: true }).map((p) => p.id),
    [blue.id],
  )
  assert.deepEqual(
    db.search('boat', 1, parent.id).map((p) => p.id),
    [red.id],
  )
  assert.equal(db.search('boat', 1, undefined, undefined, 0, { order: 'title' })[0].id, blue.id)
  assert.equal(db.search('boat', 1, undefined, undefined, 1, { order: 'title' })[0].id, red.id)
  for (const opts of [
    { author: 'Em' },
    { contains: 'checklist' as const },
    { contains: 'comment' as const },
    { after: '2025-12-01', before: '2025-12-02' },
  ])
    assert.deepEqual(
      db.search('', 20, undefined, undefined, 0, opts).map((p) => p.id),
      [red.id],
    )
  assert.equal(db.search('', 20, undefined, undefined, 0, { favourite: true })[0].id, blue.id)
  assert.equal(db.search('red', 20, undefined, undefined, 0, { contains: 'attachment' }).length, 0)
  for (const input of ['"', '"-near"', '"AND" OR *', '"#()""look"', '""', 'x"y', '"a OR b"'])
    assert.ok(Array.isArray(db.search(input)))
  const key = red.blocks[0].id!
  const link = linkedUrl(red.id, undefined, key)
  assert.ok(isPageLink(link))
  assert.equal(blockInLink(link), key)
  assert.equal(db.search(link)[0].block, key)
  assert.equal(db.get(link).id, red.id)
  assert.equal(isPageLink(link + '?file=bad'), false)
  assert.equal(isPageLink('folio://page/../bad'), false)
  const work = db.create({ title: 'Projects', kind: 'database', db: newDatabase(true) })
  const view = work.db!.views[1].id
  const url = linkedUrl(work.id, view)
  assert.ok(isPageLink(url))
  assert.equal(sourceView(url, work.db), view)
  assert.equal(db.search(url)[0].view, view)
})
