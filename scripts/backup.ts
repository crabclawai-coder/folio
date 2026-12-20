/** Take a private portable backup, restore it independently, then verify every record. */
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Workspace, defaultRoot } from '../core/store'
import { importFiles, portable } from '../core/transfer'
import { now } from '../core/types'
process.umask(0o077)
const flag = (name: string) => process.argv.find((s) => s.startsWith(name + '='))?.slice(name.length + 1)
const src = flag('--source') || defaultRoot()
if (!existsSync(join(src, 'workspace.sqlite'))) throw Error('No workspace at source path')
if (!flag('--source') && !process.argv.includes('--live')) throw Error('Choose --live or --source=path')
const home = resolve(src)
const dir = join(home, 'Backups')
mkdirSync(dir, { recursive: true, mode: 0o700 })
const path = resolve(flag('--output') || join(dir, 'Folio ' + now().replaceAll(':', '-') + '.zip'))
const existing = flag('--verify')
const db = new Workspace(home, 'Backup verification')
const scratch = mkdtempSync(join(tmpdir(), 'folio-restore-'))
const dest = new Workspace(scratch, 'Backup verification')
function records(workspace: Workspace) {
  const rows = (table: string) =>
    workspace.all('SELECT data FROM ' + table + ' ORDER BY data').map((r) => JSON.parse(r.data))
  return {
    prefs: workspace.prefs(),
    pages: rows('pages'),
    files: rows('files'),
    comments: rows('comments'),
    history: rows('history'),
  }
}
function check(value: unknown, details: string): asserts value {
  if (!value) throw Error(details)
}
try {
  const source = db.readSnapshot(() => ({
    original: records(db),
    serial: db.serial,
    archive: existing ? undefined : portable(db),
  }))
  const original = source.original
  check(original.pages.length > 0, 'No pages to back up')
  const archive = existing ? resolve(existing) : path
  if (!existing) writeFileSync(path, source.archive!, { flag: 'wx', mode: 0o600 })
  check((statSync(archive).mode & 0o077) === 0, 'Unexpected access permissions on private backup')
  const bytes = readFileSync(archive)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  if (source.archive)
    check(sha256 === createHash('sha256').update(source.archive).digest('hex'), 'On-disk backup differs')
  const unzip = () => importFiles(dest, { [basename(archive)]: bytes })
  const start = Date.now()
  const imported = unzip()
  const restored = records(dest)
  check(imported.count === source.original.pages.length, 'Number of pages differs')
  const integrity = dest.verify()
  check(
    integrity.integrity === 'ok' &&
      !integrity.badFiles.length &&
      !integrity.orphanPages.length &&
      !integrity.missingLinks.length &&
      integrity.indexed === integrity.pages,
    'Integrity check failed',
  )
  for (const key of ['prefs', 'pages', 'files', 'comments', 'history'] as const) {
    check(isDeepStrictEqual(original[key], restored[key]), 'Restored ' + key + ' differ from originals')
  }
  let alongside = false
  if (process.argv.includes('--alongside')) {
    const again = unzip(),
      after = dest.verify()
    check(
      again.count === imported.count &&
        after.pages === original.pages.length * 2 + 1 &&
        after.files === original.files.length * 2,
      'Unexpected counts after second restore',
    )
    check(
      !after.orphanPages.length &&
        !after.badFiles.length &&
        !after.missingLinks.length &&
        after.indexed === after.pages,
      'Broken references after second restore',
    )
    check(dest.comments().length === original.comments.length * 2, 'Second restore lost comments')
    const secondIds = dest.descendants(again.id!)
    check(secondIds.length === original.pages.length, 'Second copy has a missing child')
    const originalIds = new Set(original.pages.map((p) => p.id))
    const leaks = dest
      .all('SELECT src,dest FROM links')
      .filter((l) => !originalIds.has(l.src) && originalIds.has(l.dest))
    check(!leaks.length, 'Second restore still links to original pages')
    alongside = true
  }
  const result = {
    verified: now(),
    archive,
    bytes: bytes.length,
    sha256,
    pages: integrity.pages,
    files: integrity.files,
    databases: integrity.databases,
    rows: integrity.rows,
    comments: original.comments.length,
    versions: original.history.length,
    sameSourceRevision: db.serial === source.serial,
    identical: true,
    alongside,
    elapsed: Date.now() - start,
  }
  if (!existing)
    writeFileSync(archive + '.verification.json', JSON.stringify(result, null, 2), {
      mode: 0o600,
      flag: 'wx',
    })
  console.log(JSON.stringify(result))
} finally {
  db.close()
  dest.close()
  // scratch was uniquely created above and contains only the test restores.
  rmSync(scratch, { recursive: true, force: true })
}
