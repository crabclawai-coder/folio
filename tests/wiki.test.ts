import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { today, addDays, newDatabase } from '../core/types'
import { reviewState, reviewOwner, enclosingWiki, wikiMembers, reviewDue } from '../core/wiki'
import { portable, restorePortable, unpack } from '../core/transfer'

function workspace(run: (db: Workspace) => void) {
  const root = mkdtempSync(join(tmpdir(), 'folio-wiki-'))
  const db = new Workspace(root)
  try {
    run(db)
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
}

test('wiki boundaries respect nesting, moving, locks, the bin and undo', () =>
  workspace((db) => {
    const home = db.create({ title: 'Resource hub', markdown: 'Keep this text.' })
    const another = db.create({ title: 'Other' })
    const nested = db.create({ title: 'Team', parent: home.id })
    const source = db.create({ title: 'Actions', kind: 'database', db: newDatabase(), parent: nested.id })
    const row = db.create({ parent: source.id, title: 'Transfer' })
    assert.throws(() => db.reviewPage(source.id, { wiki: true }, source.rev), /ordinary/)
    const wiki = db.reviewPage(home.id, { wiki: true }, home.rev)
    const root = () => enclosingWiki(row, new Map(db.list().map((q) => [q.id, q])))
    assert.equal(root()?.id, home.id)
    assert.deepEqual(
      wikiMembers(home.id, db.list()).map((p) => p.id),
      [nested.id, source.id, row.id],
    )
    db.trash(source.id)
    assert.equal(wikiMembers(home.id, db.list(true)).length, 1)
    db.trash(source.id, true)
    db.reviewPage(nested.id, { wiki: true }, nested.rev)
    assert.equal(root()?.id, nested.id)
    db.update(nested.id, { parent: another.id })
    assert.deepEqual(wikiMembers(home.id, db.list()), [])
    const reverted = db.reviewPage(home.id, { wiki: false }, wiki.rev)
    assert.equal(reverted.review, undefined)
    assert.deepEqual(reverted.blocks, home.blocks)
    const locked = db.update(home.id, { locked: true })
    assert.throws(() => db.reviewPage(home.id, { wiki: true }, locked.rev), /Unlock/)
  }))

test('page verification tracks dates, editing, searches and conflicts', () =>
  workspace((db) => {
    const p = db.create({ title: 'Reference' })
    const date = today()
    assert.throws(
      () => db.reviewPage(p.id, { action: 'verify', through: addDays(date, -1) }, p.rev),
      /later date/,
    )
    assert.throws(() => db.reviewPage(p.id, { action: 'verify', through: '2999-02-30' }, p.rev), /valid ISO/)
    assert.throws(() => db.reviewPage(p.id, { owner: '\\n'.repeat(500) }, p.rev), /owner/)
    const ok = db.reviewPage(p.id, { action: 'verify', through: date, owner: '  Team A ' }, p.rev)
    assert.equal(reviewOwner(ok, 'Me'), 'Team A')
    assert.equal(reviewState(ok, date), 'verified')
    assert.equal(reviewState(ok, addDays(date, 1)), 'expired')
    assert.equal(
      db.search('Reference', 10, undefined, undefined, 0, { verification: 'verified' })[0].id,
      p.id,
    )
    assert.throws(() => db.reviewPage(p.id, { action: 'remove' }, p.rev), /Conflict/)
    const fav = db.update(p.id, { favourite: true, wide: true })
    assert.equal(reviewState(fav), 'verified')
    const copy = db.duplicate(p.id)
    assert.equal(reviewState(copy), 'unverified')
    const edit = db.update(p.id, { title: 'New reference' })
    assert.equal(reviewState(edit), 'changed')
    assert.equal(reviewDue(edit), true)
    assert.equal(db.search(p.id, 30, undefined, undefined, 0, { verification: 'verified' }).length, 0)
    assert.equal(db.search('', 30, undefined, undefined, 0, { verification: 'changed' }).length, 1)
    const earlier = db.restoreVersion(edit.id, ok.rev, edit.rev)
    assert.equal(reviewState(earlier), 'changed')
    const again = db.reviewPage(p.id, { action: 'verify', owner: '' }, earlier.rev)
    assert.equal(again.review?.through, undefined)
    assert.equal(reviewState(again, '2999-11-02'), 'verified')
    const removed = db.reviewPage(p.id, { action: 'remove' }, again.rev)
    assert.equal(removed.review, undefined)
    assert.equal(reviewState(removed), 'unverified')
  }))

test('verification is preserved in a portable restore and invalidated by row edits', () =>
  workspace((db) => {
    const source = db.create({ title: 'Activities', kind: 'database', db: newDatabase(true) })
    const row = db.create({ parent: source.id, title: 'Transfer', props: { Status: 'In progress' } })
    const verified = db.reviewPage(row.id, { action: 'verify' }, row.rev)
    const archive = portable(db)
    workspace((dest) => {
      restorePortable(dest, unpack(archive))
      assert.deepEqual(dest.get(row.id).review, verified.review)
      assert.equal(reviewState(dest.update(row.id, { props: { Status: 'Done' } })), 'changed')
    })
  }))
