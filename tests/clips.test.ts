import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Workspace } from '../core/store'
import {
  queueClip,
  readClip,
  releaseClip,
  saveClip,
  clipboardClip,
  webAddress,
  clipId,
  queuedClips,
} from '../core/clips'
import { newDatabase } from '../core/types'
import { blocksText } from '../core/blocks'
function setup(t: import('node:test').TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'folio-web-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
test('A queued clip is local, single-use, permission-restricted and separate from saved pages', (t) => {
  const db = setup(t)
  const s = clipboardClip('Some text\n\nPage two')
  const id = queueClip(db.root, s)
  assert.equal(clipId('folio://clip/' + id), id)
  assert.equal(clipId('folio://clip/' + id + '/other'), undefined)
  assert.equal(queuedClips(db.root).length, 1)
  assert.equal(statSync(join(db.root, 'Pending clips', id + '.json')).mode & 0o777, 0o600)
  assert.equal(db.list().length, 0)
  assert.equal(readClip(db.root, id).content, s.content)
  assert.throws(() => readClip(db.root, '../other'))
  releaseClip(db.root, id)
  assert.equal(queuedClips(db.root).length, 0)
  assert.throws(() => readClip(db.root, id))
})
test('Clips strip unwanted parameters and never turn pasted data into local file references', (t) => {
  const db = setup(t)
  assert.equal(
    webAddress('https://example.org/?id=45&utm_source=notes&session=Example#page'),
    'https://example.org/?id=45#page',
  )
  assert.throws(() => clipboardClip('https://sample@example.org'))
  assert.throws(() => webAddress('file:///private/tmp'))
  const clip = saveClip(db, {
    title: 'Local notes',
    url: '',
    format: 'markdown',
    content: '## Check me\n\n![private](folio-asset://files/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/sample.png)',
  })
  assert.doesNotMatch(JSON.stringify(clip.blocks), /folio-asset:/)
  assert.match(blocksText(clip.blocks), /Check me/)
})
test('Creating a clip can update a database only with a reviewed revision and a URL field', (t) => {
  const db = setup(t)
  const schema = newDatabase()
  schema.fields.push({ name: 'URL', type: 'text' })
  const dest = db.create({ title: 'Reading list', kind: 'database', db: schema })
  const draft = { ...clipboardClip('https://example.org/article'), parent: dest.id, rev: dest.rev }
  assert.throws(() => saveClip(db, { ...draft, url_field: 'URL' }), /URL property/)
  assert.equal(db.children(dest.id).length, 0)
  const r = saveClip(db, { ...draft, add_url: true })
  assert.equal(r.props['Source URL'], draft.url)
  assert.throws(() => saveClip(db, { ...draft, add_url: true }), /changed/)
  assert.equal(db.children(dest.id).length, 1)
})
