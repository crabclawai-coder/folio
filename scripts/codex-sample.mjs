/** Test only. Use a disposable Codex home with a single local MCP server.
 * A marker is checked across the transport before allowing any write calls.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

export function isolatedServer(dev = false) {
  const entry = dev
    ? fileURLToPath(new URL('../dist/folio-mcp.cjs', import.meta.url))
    : join(homedir(), 'Library/Application Support/Folio/Bridge/folio-mcp.cjs')
  if (!existsSync(entry)) throw Error('No local Folio server found')
  const marker = 'Folio synthetic workspace ' + randomUUID()
  const home = mkdtempSync(join(tmpdir(), 'folio-codex-check-'))
  const root = join(home, 'Workspace')
  mkdirSync(root, { mode: 0o700 })
  const path = join(root, 'workspace.sqlite')
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  db.prepare('INSERT INTO meta VALUES(?,?)').run('prefs', JSON.stringify({ name: marker }))
  db.close()
  const config = [
    '[mcp_servers.folio]',
    'command = ' + JSON.stringify(process.execPath),
    'args = ' + JSON.stringify([entry]),
    'startup_timeout_sec = 30',
    'tool_timeout_sec = 930',
    '[mcp_servers.folio.env]',
    'FOLIO_HOME = ' + JSON.stringify(root),
    '',
  ].join('\n')
  writeFileSync(join(home, 'config.toml'), config, { mode: 0o600, flag: 'wx' })
  return { home, marker, path, clear: () => rmSync(home, { recursive: true, force: true }) }
}
export async function sampleWrites(call, sandbox, self) {
  assert.equal(
    self.workspace,
    sandbox.marker,
    'The test workspace marker did not match. No test writes requested.',
  )
  assert.equal(self.pages, 0)
  const [p] = await call('create_pages', {
    pages: [{ title: 'Launch checklist', markdown: '## Opening\n\n- [ ] Check the inventory' }],
  })
  const log = await call('create_database', {
    title: 'Product reviews',
    fields: [
      { name: 'When', type: 'date' },
      { name: 'Attendees', type: 'person' },
      { name: 'Topic', type: 'select', options: ['Inventory', 'Theatre'], autofill: { task: 'categorise' } },
    ],
  })
  const setup = await call('convert_to_meetings_database', {
    id: log.id,
    expected_revision: log.rev,
    make_default: true,
  })
  const entry = await call('calendar_create_event', { title: 'Readiness', date: '2031-04-05T09:30' })
  const note = await call('create_meeting_note', {
    title: 'Stock and availability',
    participants: ['Sam', 'Jess'],
    database_revision: setup.rev,
    notes: 'Review the order numbers',
    event_id: entry.id,
  })
  const result = await call('query_meeting_notes', {
    participant: 'Jess',
    event_id: entry.id,
    database_id: log.id,
  })
  assert.equal(result.results[0].id, note.id)
  assert.equal(result.results[0].date, '2031-04-05T09:30')
  if (process.argv.includes('--fill')) {
    const scope = { database: log.id, expected_revision: setup.rev, property: 'Topic' }
    const ref = { id: note.id, expected_revision: note.rev }
    const review = await call('preview_autofill', { ...scope, rows: [ref] })
    assert.equal(review.items.length, 1)
    assert.equal(review.items[0].excerpt, undefined)
    assert.equal(review.items[0].value, 'Inventory')
    assert.equal((await call('fetch', { id: note.id })).rev, note.rev)
    const applied = await call('apply_autofill', {
      ...scope,
      edits: [{ ...ref, value: review.items[0].value }],
    })
    assert.equal(applied.changed, 1)
    assert.equal((await call('fetch', { id: note.id })).properties.Topic, 'Inventory')
    console.log(
      'Codex invoked Glimmer on a synthetic row, checked its suggestion and wrote just one reviewed value',
    )
  }
  const f = await call('create_folder', { title: 'Review files', parent_id: note.id })
  const file = await call('create_attachment', {
    id: f.id,
    expected_revision: f.rev,
    name: 'inventory.txt',
    type: 'text/plain',
    base64: Buffer.from('Orders for collection').toString('base64'),
  })
  const second = await call('update_folder', {
    id: f.id,
    expected_revision: file.page.rev,
    change: { command: 'add_subfolder', title: 'Orders' },
  })
  const dest = second.child
  await call('update_folder', {
    id: f.id,
    expected_revision: file.page.rev,
    change: { command: 'move_files', to: dest.id, files: [file.url], destination_revision: dest.rev },
  })
  const fetched = await call('get_folder', { id: dest.id })
  assert.equal(fetched.trail.at(-1).id, f.id)
  assert.equal(fetched.files[0].hash, file.file.hash)
  const d = await call('set_date_mention', {
    id: p.id,
    expected_revision: p.rev,
    day: '2031-04-05',
    time: '11:00',
  })
  const details = await call('open_in_folio', { id: p.id, block_id: d.mark.block, preview_only: true })
  assert.equal(details.url, p.url + '#' + d.mark.block)
  const read = await call('fetch', { id: p.id })
  assert.ok(read.markdown.includes('2031'))
  await call('delete_pages', { ids: [dest.id] })
  assert.equal((await call('list_pages', { source: 'trash' })).total, 1)
  await call('restore_pages', { ids: [dest.id] })
  const health = await call('workspace_health')
  assert.equal(health.integrity, 'ok')
  assert.equal(health.orphanPages.length + health.missingLinks.length + health.badFiles.length, 0)
  const live = new DatabaseSync(sandbox.path, { readOnly: true })
  try {
    assert.equal(live.prepare('SELECT count(*) AS n FROM pages').get().n, 6)
    const saved = JSON.parse(live.prepare('SELECT data FROM pages WHERE id=?').get(note.id).data)
    assert.equal(saved.parent, log.id)
    assert.equal(saved.meeting, true)
  } finally {
    live.close()
  }
  console.log(
    'Codex wrote and re-read synthetic pages, meeting records, a date, a linked event and nested files, then restored a folder. Isolated SQLite check passed.',
  )
}
