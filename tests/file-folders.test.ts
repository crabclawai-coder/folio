import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Workspace, fileUrl } from '../core/store'
import { fileBlock, portable, unpack, restorePortable } from '../core/transfer'
import { createFolder, updateFolder, folderView } from '../core/fileFolders'
import { block } from '../core/blocks'

test('Folder membership is independent of the source file, including across nesting, stale moves and restores', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-membership-'))
  const db = new Workspace(join(root, 'source'))
  const restored = new Workspace(join(root, 'restored'))
  t.after(() => {
    db.close()
    restored.close()
    rmSync(root, { recursive: true, force: true })
  })
  const file = db.addFile('Dispatch (April).md', 'text/markdown', Buffer.from('# Hello'))
  const link = fileUrl(file)
  const another = db.addFile('Weekly notes.md', 'text/markdown', Buffer.from('# Second'))
  const note = db.create({ title: 'Dispatch', blocks: [fileBlock(file), fileBlock(another)] })
  const a = createFolder(db, 'Archive', note.id, note.rev)
  const again = updateFolder(db, a.id, a.rev, { command: 'add_files', files: [file.id, link] })
  assert.equal(again.folder.rev, 2)
  const already = updateFolder(db, a.id, again.folder.rev, { command: 'add_files', files: [link] })
  assert.equal(already.folder.rev, 2)
  assert.equal(folderView(db, a.id).files.length, 1)
  const b = updateFolder(db, a.id, 2, { command: 'add_subfolder', title: 'Transcripts' }).child!
  assert.deepEqual(
    folderView(db, b.id).trail.map((p) => p.title),
    ['Dispatch', 'Archive'],
  )
  assert.throws(() => updateFolder(db, a.id, 2, { command: 'move', parent_id: b.id }), /itself/)
  assert.throws(() => updateFolder(db, a.id, 2, { command: 'remove_files', files: [file.id] }), /exact/)
  assert.throws(() => updateFolder(db, a.id, 2, { command: 'remove_files', files: [link + '-bad'] }), /name/)
  const request = { command: 'move_files' as const, to: b.id, files: [link], destination_revision: b.rev }
  const change = updateFolder(db, b.id, 1, { command: 'rename', title: '2028' })
  assert.throws(() => updateFolder(db, a.id, 2, request), /Conflict/)
  assert.equal(folderView(db, a.id).files.length, 1)
  request.destination_revision = change.folder.rev
  assert.throws(() => updateFolder(db, a.id, 2, { ...request, files: [link, fileUrl(another)] }), /missing/)
  assert.equal(folderView(db, b.id).files.length, 0)
  const moved = updateFolder(db, a.id, 2, request)
  assert.equal(folderView(db, a.id).files.length, 0)
  assert.equal(folderView(db, b.id).files[0].url, link)
  assert.equal(db.attachments().find((f) => f.url === link)?.pages.length, 2)
  assert.equal(db.get(note.id).rev, 1)
  const recorded = db.get(b.id)
  const captioned = fileBlock(another)
  captioned.props!.caption = 'Do not remove'
  db.update(
    b.id,
    { blocks: [...recorded.blocks, block('paragraph', 'Keep notes'), captioned] },
    moved.destination?.rev,
  )
  assert.equal(folderView(db, b.id).files.length, 1)
  assert.throws(
    () => updateFolder(db, b.id, 4, { command: 'remove_files', files: [fileUrl(another)] }),
    /missing/,
  )
  const check = db.verify()
  assert.equal(check.badFiles.length + check.missingLinks.length, 0)
  restorePortable(restored, unpack(portable(db)))
  const folder = restored.list().find((p) => p.folder && p.title === '2028')!
  const content = folderView(restored, folder.id)
  assert.equal(content.files.length, 1)
  assert.equal(content.files[0].hash, file.hash)
  assert.equal(content.trail.at(-1)?.title, 'Archive')
  assert.equal(restored.verify().badFiles.length, 0)
})
test('Folder changes require an editable local destination', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'folio-locked-files-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  const f = createFolder(db, 'New')
  const item = db.update(f.id, { locked: true }, f.rev)
  assert.throws(() => createFolder(db, 'Child', item.id))
  assert.throws(() => updateFolder(db, f.id, item.rev, { command: 'rename', title: 'Changed' }))
  assert.throws(() => createFolder(db, 'Bad', db.create({ kind: 'database' }).id))
  assert.equal(db.get(item.id).title, 'New')
})
