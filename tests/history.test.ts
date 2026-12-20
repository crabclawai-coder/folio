import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { Workspace } from '../core/store'
import { compareVersions, sourceSnapshot, versionBody } from '../core/history'
import { portable, importFiles } from '../core/transfer'
import { parseMarkdown } from '../core/blocks'

function isolated(t: import('node:test').TestContext) {
  const path = mkdtempSync(join(tmpdir(), 'folio-diff-'))
  const db = new Workspace(path)
  t.after(() => {
    db.close()
    rmSync(path, { recursive: true, force: true })
  })
  return db
}

test('version comparison preserves identical lines and reports title, text, property and style changes', (t) => {
  const db = isolated(t)
  const p = db.create({ title: 'Morning', markdown: 'Blue\n\nGreen\n\nWhite', props: { Stage: 'Draft' } })
  const q = db.update(
    p.id,
    {
      title: 'Evening',
      wide: true,
      blocks: parseMarkdown('Blue\n\nGold\n\nWhite'),
      props: { Stage: 'Ready' },
    },
    1,
  )
  const result = compareVersions(p, q)
  assert.deepEqual(result.settings, ['wide'])
  assert.equal(result.added, 3)
  assert.equal(result.removed, 3)
  assert.deepEqual(
    result.changes.filter((v) => v.kind === 'added').map((v) => v.text),
    ['# Evening', 'Stage · Ready', 'Gold'],
  )
  assert.equal(compareVersions(q, q).changes.length, 0)
  const lines = Array.from({ length: 1300 }, (_, i) => 'Paragraph ' + i)
  const large = compareVersions(
    { ...p, blocks: parseMarkdown(lines.join('\n\n')) },
    { ...q, blocks: parseMarkdown(lines.reverse().join('\n\n')) },
  )
  assert.equal(large.wholeSection, true)
  assert.ok(large.added > 1300)
})

test('read-only source snapshots round-trip with the backup, remain out of search and never replace the current page', (t) => {
  const db = isolated(t),
    fresh = isolated(t)
  const key = '1'.repeat(32)
  const p = db.create({
    id: key,
    title: 'Visit',
    source: 'https://app.notion.com/p/' + key,
    markdown: 'New note',
  })
  const old = sourceSnapshot(
    p,
    0,
    '2026-11-01T13:22:55Z',
    'Visit',
    { Stage: 'Draft' },
    '## Archival\n\nPrevious text & links',
  )
  db.exec('INSERT INTO history VALUES(?,?,?,?,?)', old.id, 0, old.updated, old.updatedBy, JSON.stringify(old))
  assert.equal(db.search('Archival').length, 0)
  assert.equal(versionBody(db.version(key, 0)), '## Archival\n\nPrevious text & links')
  assert.deepEqual(
    db.history(key).map((r) => r.rev),
    [1, 0],
  )
  assert.throws(() => db.restoreVersion(key, 0, 1), /read-only/)
  assert.equal(db.get(key).rev, 1)
  const zip = portable(db)
  importFiles(fresh, { 'recovery.zip': zip })
  assert.deepEqual(fresh.version(key, 0), old)
  const duplicate = importFiles(fresh, { 'alongside.zip': zip })
  const remapped = fresh.children(duplicate.id!)[0]
  assert.equal(fresh.version(remapped.id, 0).id, remapped.id)
  assert.throws(() => fresh.restoreVersion(remapped.id, 0, 1), /read-only/)
})
