import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, writeFileSync, lstatSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import { backupFolder, fileBlock, restoreFolder } from '../core/transfer'

test('independent folder backup, integrity checks and non-destructive recovery', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'folio-folder-'))
  const original = new Workspace(join(base, 'original')),
    fresh = new Workspace(join(base, 'fresh')),
    test = new Workspace(join(base, 'test'))
  t.after(() => {
    original.close()
    fresh.close()
    test.close()
    rmSync(base, { recursive: true, force: true })
  })
  const file = original.addFile('note.txt', 'text/plain', Buffer.from('hello'))
  const dup = original.addFile('other.txt', 'text/plain', Buffer.from('hello'))
  const p = original.create({ title: 'Original', blocks: [fileBlock(file), fileBlock(dup)] })
  original.update(p.id, { title: 'Updated' })
  original.settings({ name: 'Test' })
  const out = backupFolder(original)
  assert.equal(out.files, 1)
  assert.equal(lstatSync(join(out.path, 'Files', file.hash)).mode & 0o777, 0o600)
  assert.equal(out.pages, 1)
  assert.equal(restoreFolder(fresh, out.path).count, 1)
  assert.deepEqual(fresh.get(p.id), original.get(p.id))
  assert.equal(fresh.prefs().name, 'Test')
  assert.deepEqual(fresh.history(p.id), original.history(p.id))
  assert.equal(restoreFolder(fresh, out.path).count, 1)
  assert.equal(fresh.list().length, 3)
  writeFileSync(join(out.path, 'Files', file.hash), 'wrong')
  assert.throws(() => restoreFolder(test, out.path), /hash/)
  assert.equal(test.list().length, 0)
  assert.equal(original.verify().badFiles.length, 0)
  assert.equal(fresh.verify().badFiles.length, 0)
  appendFileSync(join(out.path, 'Folio.sqlite'), 'broken')
  assert.throws(() => restoreFolder(test, out.path), /incomplete/)
})
