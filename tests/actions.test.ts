import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Workspace } from '../core/store'
import { runButton } from '../core/actions'
import { blocksText } from '../core/blocks'
test('Buttons materialise explicit changes before writing and reject stale previews', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-action-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const dest = db.create({
    title: 'Next',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [{ type: 'text', name: 'Note' }],
      views: [{ id: 'all', name: 'All', type: 'table' }],
    },
  })
  const target = db.create({ parent: dest.id, title: 'Other' })
  const host = db.create({
    title: 'Queue',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [
        { name: 'Hours', type: 'number' },
        {
          name: 'Start',
          type: 'button',
          steps: [
            { type: 'set', field: 'Hours', value: '[Hours]+1', expression: true },
            { type: 'append', text: '- [ ] Follow up with {{title}}' },
            { type: 'add', database: dest.id, title: 'Review {{title}}', open: true },
            { type: 'edit', database: dest.id, view: 'all', field: 'Note', value: '{{title}}' },
            { type: 'comment', text: 'Manually advanced' },
          ],
        },
      ],
      views: [{ name: 'List', type: 'list', id: 'list' }],
    },
  })
  const item = db.create({ parent: host.id, title: 'Rehearsal', props: { Hours: 5 } })
  const preview = () => {
    const a = runButton(db, item.id, 'Start', 1)
    if (!('token' in a)) throw Error()
    return a
  }
  const a = preview()
  assert.equal(db.get(item.id).props.Hours, 5)
  assert.equal(db.comments(item.id).length, 0)
  db.renameField(dest.id, 'Note', 'Source', 1)
  assert.throws(() => runButton(db, item.id, 'Start', 1, a.token), /changed/)
  const b = preview()
  assert.equal(b.rows.length, 2)
  const saved = runButton(db, item.id, 'Start', 1, b.token)
  assert.ok('open' in saved && db.get(saved.open).title === 'Review Rehearsal')
  assert.equal(db.get(item.id).props.Hours, 6)
  assert.equal(db.get(target.id).props.Source, 'Rehearsal')
  assert.match(blocksText(db.get(item.id).blocks), /Follow up/)
  assert.equal(db.comments(item.id).length, 1)
  assert.throws(() => runButton(db, item.id, 'Start', 1, b.token), /changed/)
})
