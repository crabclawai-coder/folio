import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { planSourceChange, alignSourceBlocks } from '../core/reconcile'
import { block, cloneBlocks } from '../core/blocks'
import type { Page } from '../core/types'
function setup(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'folio-compare-'))
  const db = new Workspace(dir, 'Local tester')
  t.after(() => {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const before = db.create(
    {
      title: 'Source page',
      source: 'https://app.notion.com/p/' + 'b'.repeat(32),
      markdown: 'Hello\n\n# Original',
      updatedBy: 'Notion',
      created: '2026-12-01T07:17:00.345Z',
      updated: '2026-12-01T07:17:00.345Z',
    },
    true,
  )
  const earlier = { ...before, blocks: cloneBlocks(before.blocks), updated: '2026-12-01T07:17:00.001Z' }
  const later = {
    ...earlier,
    updated: '2026-12-02T00:01:00.000Z',
    blocks: [...cloneBlocks(before.blocks), block('paragraph', 'Fresh')],
  }
  return { db, before, earlier, later }
}
test('Reconcile a previously imported page without losing old handles, precise source dates or earlier revisions', (t) => {
  const { db, before, earlier, later } = setup(t)
  const first = planSourceChange(before, earlier, earlier, false, true)
  assert.equal(first.status, 'change')
  assert.deepEqual(first.changes, ['updated'])
  const fixed = db.refreshImportedPage(first.page, before.rev)
  assert.equal(fixed.created, earlier.updated)
  assert.equal(fixed.updated, earlier.updated)
  assert.deepEqual(fixed.blocks, before.blocks)
  assert.deepEqual(db.version(fixed.id, 1).blocks, before.blocks)
  assert.throws(() => planSourceChange(fixed, later, undefined, false), /match/)
  const next = planSourceChange(fixed, later, earlier, false, true)
  assert.equal(next.status, 'change')
  const after = db.refreshImportedPage(next.page, fixed.rev)
  assert.equal(after.blocks[0].id, before.blocks[0].id)
  assert.equal(after.blocks.length, before.blocks.length + 1)
  assert.equal(planSourceChange(after, later, earlier, false, true).status, 'same')
  assert.equal(after.rev, 3)
  assert.equal(db.history(after.id).length, 3)
})
test('Concurrent local changes, a previous local edit and a false baseline cannot be overwritten by an import', (t) => {
  const { db, before, earlier, later } = setup(t)
  const proposed = planSourceChange(before, later, earlier, false)
  assert.equal(proposed.status, 'change')
  const local = db.update(before.id, { title: 'Local draft' }, before.rev)
  assert.equal(planSourceChange(local, later, earlier, true).status, 'conflict')
  assert.equal(planSourceChange(local, earlier, earlier, true).status, 'local')
  assert.equal(planSourceChange({ ...before, locked: true }, later, earlier, false).status, 'conflict')
  assert.equal(planSourceChange({ ...before, trashed: 'bin' }, later, earlier, false).status, 'conflict')
  assert.equal(planSourceChange(before, later, earlier, true).status, 'conflict')
  assert.throws(() => planSourceChange(before, later, { ...earlier, props: { flag: true } }, false), /match/)
  assert.throws(() => planSourceChange(before, { ...later, source: undefined }, earlier, false), /identity/)
  assert.throws(() => db.refreshImportedPage(proposed.page, before.rev), /conflict/i)
  assert.deepEqual(db.get(before.id).title, 'Local draft')
})
test('Source matching distinguishes meaningful inline IDs and handles repeated blocks one by one', () => {
  const before = [
    block('paragraph', 'Twice'),
    block('paragraph', 'Twice'),
    block('paragraph', 'Parent', {}, [block('paragraph', 'Child')]),
  ]
  const fresh = cloneBlocks(before)
  const amended = alignSourceBlocks(before, [block('paragraph', 'New'), ...fresh])
  assert.deepEqual(amended.slice(1), before)
  assert.notEqual(fresh[0].id, before[0].id)
  const withId = (id: string): Page['blocks'] => [
    { type: 'paragraph', id: 'a', content: [{ type: 'mention', props: { id } }] },
  ]
  assert.equal(alignSourceBlocks(withId('source'), withId('changed'))[0].content[0].props.id, 'changed')
})
