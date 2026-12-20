import test from 'node:test'
import assert from 'node:assert/strict'
import { basename, join } from 'node:path'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { zipSync, strToU8 } from 'fflate'
import { Workspace } from '../core/store'
import { fileBlock, importFiles, portable, restoreSnapshot, unpack } from '../core/transfer'
import { blocksText, walkBlocks, parseMarkdown } from '../core/blocks'
import { newDatabase, pageUrl, type Database } from '../core/types'
import { notionBlocks, rowProps, titleLinks, type Mapping } from '../core/notion'
import { calculator, groupRows, queryRows } from '../core/compute'
const mapping = (): Mapping => ({
  ids: new Set(),
  aliases: new Map(),
  files: new Map(),
  titles: new Map(),
  missing: new Set(),
  unknown: new Set(),
})
function isolated(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'folio-unit-'))
  const db = new Workspace(root)
  t.after(() => {
    db.close()
    rmSync(root, { recursive: true, force: true })
  })
  return db
}
test('Notion fields support serialised relation and multi-select arrays, dates and checkbox tokens', () => {
  const db: Database = {
    title: 'Task',
    views: [],
    fields: [
      { name: 'Chosen', type: 'checkbox' },
      { name: 'Owner', type: 'relation' },
      { name: 'Labels', type: 'multi_select' },
      { name: 'Day', type: 'date' },
    ],
  }
  const m = mapping()
  const id = 'a'.repeat(32)
  const entry = {
    Chosen: '__YES__',
    Owner: JSON.stringify(['https://app.notion.com/p/' + id]),
    Labels: '["A","B"]',
    'date:Day:start': '2026-12-20',
  }
  assert.deepEqual(rowProps(entry, db, m), {
    Chosen: true,
    Owner: [id],
    Labels: ['A', 'B'],
    Day: '2026-12-20',
  })
  assert.equal(rowProps({ Chosen: '__NO__' }, db, m).Chosen, false)
  assert.deepEqual(titleLinks('[Website](https://example.org)', m), [
    { url: 'https://example.org', label: 'Website' },
  ])
})
test('Enhanced Markdown preserves nested grids, local mentions, time zones, callouts and unknown button links', () => {
  const m = mapping(),
    id = 'a'.repeat(32)
  m.ids.add(id)
  const arr = notionBlocks(
    [
      '<callout icon="💡">',
      '<b>Title </b>with a time',
      '<date start="2026-09-19" start-time="17:00" time-zone="Europe/London" />',
      '</callout>',
      '<columns>',
      '<column ratio="48">',
      '<mention url="https://app.notion.com/p/' + id + '">Doc</mention>',
      '</column>',
      '<column ratio="52">',
      '<columns>',
      '<column>One</column>',
      '<column>Two</column>',
      '</columns>',
      '</column>',
      '</columns>',
      'Create your first project',
      '<unknown url="https://app.notion.com/p/' + id + '" alt="button" />',
    ].join('\n'),
    m,
  )
  const md = blocksText(arr, true)
  assert.ok(md.includes('**Title** with a time'))
  assert.ok(md.includes('17:00 (Europe/London)'))
  assert.ok(md.includes(pageUrl(id)))
  assert.ok(md.includes('Original Notion button'))
  const kinds: string[] = []
  walkBlocks(arr, (b) => kinds.push(b.type))
  assert.ok(kinds.includes('nestedColumns') && kinds.includes('starterAction'))
})
test('Custom select option order, stable manual order, grouping and hidden groups', (t) => {
  const db = isolated(t),
    config = newDatabase()
  config.fields = [{ name: 'Prioritise', type: 'select', options: ['Urgent', 'Normal', 'Backlog', 'Later'] }]
  const p = db.create({ kind: 'database', db: config })
  const rows = ['Normal', 'Urgent', 'Urgent', 'Backlog'].map((Prioritise) =>
    db.create({ parent: p.id, props: { Prioritise } }),
  )
  const get = calculator(db.list())
  const filtered = queryRows(
    rows,
    { sorts: [{ field: 'Prioritise' }], rowOrder: [rows[2].id, rows[1].id] },
    get,
  )
  assert.deepEqual(
    filtered.map((r) => r.id),
    [rows[2], rows[1], rows[0], rows[3]].map((r) => r.id),
  )
  assert.deepEqual(
    groupRows(rows, config.fields[0], get, {
      groupOrder: ['Normal'],
      hideEmpty: true,
      hiddenGroups: ['Backlog'],
    }).map((g) => g[0]),
    ['Normal', 'Urgent'],
  )
})
test('Full export is selected when a Notion CSV also has a filtered copy', (t) => {
  const db = isolated(t)
  const full = zipSync({
    'Roadmap.csv': strToU8('Title,Count\nOne,1'),
    'Roadmap_all.csv': strToU8('Title,Count\nOne,1\nTwo,2'),
    'Roadmap/One.md': strToU8('# One\n\nNote'),
    'Readme.md': strToU8('[All](Roadmap_all.csv)'),
  })
  importFiles(db, { 'Notion.zip': full })
  assert.equal(db.list().filter((p) => p.db).length, 1)
  const data = db.list().find((p) => p.db)!
  assert.equal(db.query(data.id).total, 2)
  assert.equal(db.backlinks(data.id).length, 1)
  assert.equal(db.query(data.id).rows[1].properties.Count, 2)
})
test('Snapshot recovery beside existing data preserves the saved state and internal links, without moving existing pages', (t) => {
  const db = isolated(t)
  const root = db.create({ id: 'parent-custom', title: 'Folder' })
  const file = db.addFile('Archive (1).zip', 'application/zip', zipSync({ 'note.md': strToU8('# Inside') }))
  const first = db.create({ parent: root.id, title: 'Before', blocks: [fileBlock(file)] })
  const second = db.create({
    parent: root.id,
    title: 'Linked',
    markdown: '[Before](' + pageUrl(first.id) + ')',
  })
  db.comment(second.id, 'A note')
  const snap = db.snapshot(),
    serial = db.serial
  const zip = portable(db)
  assert.equal(db.serial, serial)
  const unpacked = unpack(zip)
  assert.ok(Object.keys(unpacked).some((k) => k.endsWith('Archive (1).zip')))
  db.update(first.id, { title: 'After' })
  const result = restoreSnapshot(db, basename(snap))
  assert.equal(result.count, 3)
  assert.equal(db.get(first.id).title, 'After')
  const newRoot = db.children(result.id!)[0]
  const earlier = db.children(newRoot.id).find((p) => p.title === 'Before')!
  assert.ok(earlier.id !== first.id)
  assert.equal(db.backlinks(earlier.id)[0].title, 'Linked')
  assert.equal(db.attachments(earlier.id)[0].hash, file.hash)
  assert.equal(db.comments().length, 2)
  assert.deepEqual(db.verify().missingLinks, [])
  assert.throws(() => restoreSnapshot(db, '../' + basename(snap)))
  const extra = isolated(t)
  importFiles(extra, { 'Folio.zip': zip })
  assert.equal(extra.list().length, 3)
  assert.equal(extra.attachments()[0].name, 'Archive (1).zip')
  assert.deepEqual(readFileSync(extra.file(file.id).path), readFileSync(db.file(file.id).path))
})
test('Changing or moving the original does not alter history and duplicated references', (t) => {
  const db = isolated(t)
  const root = db.create({ title: 'Original' })
  const page = db.create({
    title: 'Test',
    parent: root.id,
    blocks: parseMarkdown('The ID ' + root.id + ' and [link](' + pageUrl(root.id) + ')'),
  })
  const duplicate = db.duplicate(root.id)
  const child = db.get(db.children(duplicate.id)[0].id)
  assert.equal(
    blocksText(child.blocks, true),
    'The ID ' + root.id + ' and [link](' + pageUrl(duplicate.id) + ')',
  )
  assert.notEqual(page.id, child.id)
})

import { exportHtml } from '../core/offline'
test('Offline HTML retains formatting and file bytes, with no executable document markup or linked page contents', (t) => {
  const db = isolated(t)
  const privatePage = db.create({ title: 'Referenced page', markdown: 'A different page body' })
  const attached = db.addFile('Test.html', 'text/html', Buffer.from('<script>alert(1)</script>'))
  const p = db.create({
    title: '<script>alert()</script>',
    blocks: [
      ...parseMarkdown(
        '## A heading\n\n**Bold** and [local link](' +
          pageUrl(privatePage.id) +
          ')\n\n- [x] Done\n\n|One|Two|\n|--|--|\n|A|B|',
      ),
      fileBlock(attached),
    ],
  })
  const html = exportHtml(db, p)
  assert.ok(html.includes('Content-Security-Policy'))
  assert.ok(
    html.includes('<strong>Bold</strong>') && html.includes('disabled checked') && html.includes('<table>'),
  )
  assert.ok(!html.includes('<script>') && !html.includes('A different page body'))
  assert.ok(
    html.includes(
      'data:application/octet-stream;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64'),
    ),
  )
  const table = db.create({ title: 'Tasks', kind: 'database', db: newDatabase(true) })
  db.create({ parent: table.id, title: 'Clean windows', props: { Status: 'Done' } })
  const asHtml = exportHtml(db, table)
  assert.ok(asHtml.includes('<th>Status</th>') && asHtml.includes('<td>Clean windows</td>'))
})

import { exportLibrary } from '../core/library'
import { readdirSync, statSync } from 'node:fs'
test('A scoped offline library links subpages and database records, excludes unrelated content and copies only reachable files', (t) => {
  const db = isolated(t)
  const outside = db.create({ title: 'Outside group', markdown: 'Not in this folder' })
  const group = db.create({ title: 'Inside section', markdown: 'Sample [link](' + pageUrl(outside.id) + ')' })
  const book = newDatabase()
  book.fields.push({ name: 'Related', type: 'relation', relation: '' })
  const dbPage = db.create({ parent: group.id, title: 'Spending', kind: 'database', db: book })
  const a = db.addFile('website.html', 'text/html', Buffer.from('<h1>Sample</h1>'))
  const b = db.addFile('website copy.html', 'text/html', Buffer.from('<h1>Sample</h1>'))
  const sample = db.create({ parent: dbPage.id, title: 'Invoices', blocks: [fileBlock(a), fileBlock(b)] })
  const old = db.create({ parent: group.id, title: 'Old data' })
  db.trash(old.id)
  db.create({ parent: dbPage.id, title: 'Template example', template: true })
  const extra = db.create({
    parent: group.id,
    title: 'Quoted page',
    markdown: '</template><script>bad()</script>',
  })
  const exported = exportLibrary(db, db.root, group.id)
  assert.equal(exported.pages, 4)
  assert.equal(exported.files, 2)
  assert.equal(exported.copied, 1)
  assert.equal(statSync(exported.directory).mode & 0o077, 0)
  const index = readFileSync(exported.index, 'utf8')
  assert.ok(
    !['Outside group', 'Old data', 'Template example', '<script>bad()'].some((text) => index.includes(text)),
  )
  const page = (id: string) => readFileSync(join(exported.directory, 'Pages', id + '.html'), 'utf8')
  assert.ok(!page(group.id).includes('Outside group'))
  assert.ok(page(group.id).includes('href="' + dbPage.id + '.html"'))
  assert.ok(page(dbPage.id).includes('href="' + sample.id + '.html"'))
  assert.ok(!page(extra.id).includes('<script>'))
  const files = readdirSync(join(exported.directory, 'Files'))
  assert.equal(files.length, 1)
  assert.match(files[0], /^[0-9a-f]{64}\.download$/)
  assert.ok(page(sample.id).includes('download="website.html"'))
  assert.ok(page(sample.id).includes('download="website copy.html"'))
  assert.ok(page(sample.id).includes('href="../Files/' + files[0] + '"'))
})

test('tabbed sections and nested checklists stay editable and searchable', (t) => {
  const db = isolated(t)
  const nodes = notionBlocks(
    '<tabs>\n<tab icon="📎">\nPacking\n\n- [ ] Compass\n</tab>\n<tab>\nReviews\n\nTrip report\n</tab>\n</tabs>',
    mapping(),
  )
  assert.equal(nodes[0].type, 'tabGroup')
  assert.deepEqual(
    nodes[0].children?.map((x) => x.type),
    ['tabPanel', 'tabPanel'],
  )
  const page = db.create({ title: 'Travel', blocks: nodes })
  assert.ok(blocksText(page.blocks, true).includes('📎 Packing'))
  assert.equal(db.search('trip report')[0].id, page.id)
  assert.equal(db.checklists(page.id).length, 1)
})

test('toggles retain their heading level and unique highlight colours survive import', () => {
  const arr = notionBlocks(
    '<toggle heading="h3">\nGuide\n\nThis has a <span color="purple">purple phrase</span>.\n</toggle>',
    mapping(),
  )
  assert.equal(arr[0].type, 'heading')
  assert.equal(arr[0].props?.level, 3)
  assert.equal(arr[0].props?.isToggleable, true)
  assert.equal(arr[0].children?.[0].content[1].styles.textColor, 'purple')
})

test('decorated pages retain crop, icon, local colours and tabbed content in the offline export', async (t) => {
  const db = isolated(t)
  const { exportHtml } = await import('../core/offline')
  const blocks = notionBlocks(
    '<tabs>\n<tab>\nChapter one\n\nA <span color="purple">violet</span>.\n</tab>\n<tab>\nMore\n\nHello again.\n</tab>\n</tabs>',
    mapping(),
  )
  const p = db.create({
    title: 'Journey',
    cover: 'coast',
    coverFocus: { x: 50, y: 22 },
    icon: 'symbol:compass:teal',
    blocks,
  })
  const html = exportHtml(db, p, () => 'data:image/svg+xml,%3Csvg%3E')
  assert.match(html, /object-position:50% 22%/)
  assert.match(html, /image\/svg\+xml;charset=utf-8/)
  assert.match(html, /<summary>Chapter one<\/summary>/)
  assert.match(html, /color:#966dd4/)
  assert.match(html, /Hello again/)
  assert.throws(() => db.update(p.id, { coverFocus: { x: -1, y: 100 } }), /position/)
  assert.equal(db.get(p.id).rev, 1)
})
