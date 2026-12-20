import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const root = mkdtempSync(tmpdir() + '/folio-mcp-')
const client = new Client({ name: 'folio-test', version: '1.0.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [resolve(process.argv[2] || 'dist/folio-mcp.cjs')],
  env: { ...process.env, FOLIO_HOME: root },
})
await client.connect(transport)
const call = async (name, args = {}, error = false) => {
  const result = await client.callTool({ name, arguments: args })
  assert.equal(!!result.isError, error, name + ' ' + result.content[0].text.slice(0, 150))
  return error ? result.content[0].text : JSON.parse(result.content[0].text)
}
try {
  const { tools } = await client.listTools()
  assert.ok(tools.length >= 30)
  console.log(tools.length, 'MCP tools')
  const [p] = await call('create_pages', {
    pages: [{ title: 'Launch plan', markdown: '## Test flight\n\n- [ ] Verify local integration' }],
  })
  assert.equal((await call('search', { query: 'integ' })).results[0].id, p.id)
  const initial = await call('fetch', { id: p.url, include_blocks: true })
  assert.equal(initial.blocks[1].type, 'checkListItem')
  const previewOpen = await call('open_in_folio', {
    id: p.id,
    block_id: initial.blocks[1].id,
    destination: 'window',
    preview_only: true,
  })
  assert.equal(previewOpen.url, p.url + '#' + initial.blocks[1].id)
  assert.equal(previewOpen.requested, false)
  await call('open_in_folio', { id: p.id, block_id: 'missing', preview_only: true }, true)
  await call('open_in_folio', { id: p.id, view_id: 'missing', preview_only: true }, true)
  await call('open_in_folio', { id: p.id }, true)
  assert.equal(
    (await call('list_checklist_items', { query: 'integration' })).results[0].block,
    initial.blocks[1].id,
  )
  const changed = await call('edit_block', {
    id: p.id,
    expected_revision: p.rev,
    block_id: initial.blocks[1].id,
    action: 'check',
  })
  assert.equal((await call('list_checklist_items', { state: 'done' })).total, 1)
  const differences = await call('get_version_changes', { id: p.id, from_revision: 1, limit: 1 })
  assert.equal(differences.total, 2)
  assert.equal(differences.next_offset, 1)
  assert.equal(differences.changes[0].kind, 'removed')
  const later = await call('get_version_changes', {
    id: p.id,
    from_revision: 1,
    to_revision: changed.rev,
    offset: 1,
  })
  assert.match(later.changes[0].text, /\[x\]/)
  assert.equal((await call('view_version', { id: p.id, revision: 1, max_chars: 6 })).next_offset, 6)
  assert.match(
    await call('update_page', { id: p.id, expected_revision: p.rev, title: 'collision' }, true),
    /Conflict/,
  )
  const db = await call('create_database', { title: 'Deliverables', task: true, parent: p.id })
  const [task] = await call('create_pages', {
    parent: db.id,
    pages: [{ title: 'Publish', properties: { Status: 'In progress', Priority: 'High', Due: '2026-11-03' } }],
  })
  assert.equal(
    (
      await call('preview_formula', {
        id: db.id,
        row_id: task.id,
        formula: 'formatDate(prop("Due"), "D MMMM YYYY")',
      })
    )[0].result,
    '3 November 2026',
  )
  assert.match((await call('preview_formula', { id: db.id, formula: '1 / 0' }))[0].error, /finite/)
  assert.equal(
    (
      await call('query_data_sources', {
        id: db.id,
        filters: [{ field: 'Status', op: 'is', value: 'In progress' }],
      })
    ).rows[0].id,
    task.id,
  )
  assert.equal((await call('list_tasks')).total, 1)
  const nested = await call('query_data_sources', {
    id: db.id,
    match: 'and',
    filters: [
      { field: 'Status', op: 'is not', value: 'Done' },
      {
        match: 'or',
        filters: [
          { field: 'Priority', op: 'is', value: 'Low' },
          {
            match: 'and',
            filters: [
              { field: 'Priority', op: 'is', value: 'High' },
              { field: 'Due', op: 'before', value: '2026-11-04' },
            ],
          },
        ],
      },
    ],
  })
  assert.equal(nested.total, 1)
  const view = await call('create_view', { id: db.id, type: 'chart', expected_revision: db.rev })
  assert.equal(view.view.group, 'Status')
  await call('update_view', {
    id: db.id,
    view_id: view.view.id,
    expected_revision: view.rev,
    name: 'Chart revised',
  })
  const c = await call('create_comment', { id: p.id, text: 'All good' })
  await call('update_comment', { comment_id: c.id, resolved: true })
  assert.equal((await call('get_comments', { id: p.id }))[0].resolved, true)
  const attachment = await call('create_attachment', {
    id: p.id,
    expected_revision: changed.rev,
    name: 'Test.txt',
    type: 'text/plain',
    base64: Buffer.from('Hello').toString('base64'),
  })
  assert.equal(
    (await call('get_file_content', { file_id: attachment.url, encoding: 'utf8' })).content,
    'Hello',
  )
  assert.equal((await call('list_attachments', { page_id: p.url, query: 'Test' })).total, 1)
  const read = await call('extract_attachment_text', { file_id: attachment.url, limit: 3 })
  assert.equal(read.text, 'Hel')
  assert.equal(read.next_offset, 3)
  assert.equal((await call('extract_attachment_text', { file_id: attachment.file.id, offset: 3 })).text, 'lo')
  await call('extract_attachment_text', { file_id: '/tmp/no-file-path-accepted' }, true)
  const raw = Buffer.from('A colourful 🦆 and a cup of tea. '.repeat(200000))
  const sha256 = createHash('sha256').update(raw).digest('hex')
  const upload = await call('create_file_upload', { name: 'large note.txt', sha256, bytes: raw.length })
  const complete = (revision) => ({ upload_id: upload.upload_id, id: p.id, expected_revision: revision })
  await call('complete_file_upload', complete(attachment.page.rev), true)
  let offset = 0
  while (offset < raw.length) {
    const base64 = raw.subarray(offset, offset + upload.max_part_bytes).toString('base64')
    const value = await call('upload_file_part', { upload_id: upload.upload_id, offset, base64 })
    offset = value.next_offset
  }
  await call('complete_file_upload', complete(1), true)
  const saved = await call('complete_file_upload', complete(attachment.page.rev))
  assert.equal(saved.file.hash, sha256)
  const utf8 = await call('get_file_content', { file_id: saved.file.id, length: 14, encoding: 'utf8' })
  assert.equal(utf8.content, 'A colourful ')
  assert.equal(utf8.next_offset, 12)
  assert.equal(
    (
      await call('get_file_content', {
        file_id: saved.file.id,
        offset: utf8.next_offset,
        length: 4,
        encoding: 'utf8',
      })
    ).content,
    '🦆',
  )
  console.log('Large file transferred and verified', raw.length, 'bytes')
  await call('delete_pages', { ids: [p.id] })
  assert.equal((await call('list_pages', { source: 'trash' })).total, 3)
  await call('restore_pages', { ids: [p.id] })
  assert.equal((await call('list_pages', { source: 'all' })).total, 3)
  const day = await call('calendar_create_event', {
    title: 'Review',
    date: '2027-01-05T14:00',
    end: '2027-01-05T15:00',
    repeat: 'weekly',
    count: 2,
  })
  assert.equal(day.occurrences.length, 2)
  assert.equal((await call('calendar_list_calendars')).events, 2)
  const meeting = await call('create_meeting_note', {
    title: 'Plan review',
    event_id: day.id,
    notes: 'Bring sample documents',
    participants: ['Kim'],
  })
  const [shifted] = await call('calendar_update_events', {
    events: [{ id: day.id, date: '2027-01-06T14:00', expected_revision: day.rev }],
  })
  const results = await call('calendar_list_events', { start: '2027-01-06', end: '2027-01-06' })
  assert.equal(results.results[0].end, '2027-01-06T15:00')
  const link = await call('link_meeting_note_to_calendar_event', {
    id: meeting.id,
    event_id: day.occurrences[1].id,
    expected_revision: meeting.rev,
  })
  const notes = await call('query_meeting_notes', {
    participant: 'Kim',
    event_id: day.id,
    query: 'documents',
  })
  assert.equal(notes.results[0].rev, link.rev)
  assert.equal(notes.results[0].links.length, 2)
  await call('calendar_cancel_events', { events: [{ id: day.id, expected_revision: day.rev }] }, true)
  await call('calendar_cancel_events', { events: [{ id: day.id, expected_revision: shifted.rev }] })
  assert.equal((await call('calendar_list_calendars')).events, 1)
  const parts = await call('create_database', {
    title: 'Parts',
    fields: [{ type: 'relation', name: 'Tasks', relation: db.id }],
  })
  const paired = await call('set_relation_pair', {
    id: parts.id,
    field: 'Tasks',
    reverse_field: 'Parts',
    expected_revision: parts.rev,
    target_revision: (await call('fetch', { id: db.id })).rev,
  })
  const [part] = await call('create_pages', {
    parent: parts.id,
    pages: [{ title: 'Sample', properties: { Tasks: [task.url] } }],
  })
  assert.deepEqual((await call('fetch', { id: task.id })).properties.Parts, [part.id])
  assert.equal(paired.paired, 'Parts')
  const [shared, host] = await call('create_pages', {
    pages: [{ title: 'Brief', markdown: 'One definition' }, { title: 'Host' }],
  })
  const inserted = await call('insert_linked_block', {
    id: host.id,
    target_id: shared.id,
    kind: 'synced',
    expected_revision: host.rev,
  })
  await call('insert_linked_block', {
    id: host.id,
    target_id: db.id,
    kind: 'database',
    view_id: view.view.id,
    expected_revision: inserted.page.rev,
    after_block_id: inserted.block_id,
  })
  const refs = await call('fetch', { id: host.id, include_blocks: true })
  assert.equal(refs.blocks[0].type, 'syncedPage')
  assert.equal(refs.blocks[1].props.view, view.view.id)
  assert.equal((await call('list_page_backlinks', { id: shared.id }))[0].id, host.id)
  const doc = await client.readResource({ uri: p.url })
  assert.match(doc.contents[0].text, /\[x\]/)
  const project = await call('create_database', { title: 'Project links', task: true })
  const enabled = await call('configure_task_links', {
    id: project.id,
    expected_revision: project.rev,
    add_parent: true,
    add_dependency: true,
    view_id: project.db.views[0].id,
    hierarchy: 'nested',
  })
  assert.equal(enabled.db.taskLinks.parent, 'Parent task')
  const [master, firstStep] = await call('create_pages', {
    parent: project.id,
    pages: [{ title: 'Release' }, { title: 'Sign off' }],
  })
  const [lastStep] = await call('create_pages', {
    parent: project.id,
    pages: [
      { title: 'Publish update', properties: { 'Parent task': [master.id], 'Depends on': [firstStep.id] } },
    ],
  })
  const plan = await call('get_task_plan', { id: lastStep.url })
  assert.deepEqual([plan.state, plan.waiting_on[0].id, plan.parent.id], ['blocked', firstStep.id, master.id])
  assert.equal(
    (await call('list_tasks', { database_id: project.id, state: 'blocked', parent_task: master.id })).total,
    1,
  )
  const freshFirst = await call('fetch', { id: firstStep.id })
  await call('update_page', {
    id: firstStep.id,
    expected_revision: freshFirst.rev,
    properties: { Status: 'Done' },
  })
  assert.equal((await call('get_task_plan', { id: lastStep.id })).state, 'unblocked')
  const flat = await call('create_view', {
    id: project.id,
    expected_revision: (await call('fetch', { id: project.id })).rev,
    type: 'table',
    name: 'Ordered',
    freezeTitle: true,
    highlights: [{ match: 'and', filters: [{ field: 'Status', op: 'is', value: 'Done' }], colour: 'green' }],
  })
  const shiftedRows = await call('reorder_rows', {
    id: project.id,
    view_id: flat.view.id,
    expected_revision: flat.rev,
    rows: [firstStep.id, lastStep.id],
    anchor: master.id,
    place: 'before',
  })
  assert.equal(shiftedRows.moved, 2)
  assert.deepEqual(
    (await call('query_data_sources', { id: project.id, view_id: flat.view.id })).rows.map((x) => x.id),
    [firstStep.id, lastStep.id, master.id],
  )
  await call(
    'reorder_rows',
    {
      id: project.id,
      view_id: flat.view.id,
      expected_revision: flat.rev,
      rows: [firstStep.id],
      anchor: master.id,
      place: 'after',
    },
    true,
  )
  const library = await call('export_library', { id: project.id })
  assert.equal(library.pages, 4)
  const chat = await call('save_chat', {
    title: 'Planning help',
    turns: [{ question: 'What stage?', answer: '**Planning** is next.', sources: [task.id] }],
  })
  assert.equal((await call('list_chats', { query: 'is next' })).results[0].id, chat.id)
  const followup = await call('save_chat', {
    id: chat.url,
    expected_revision: chat.rev,
    turns: [{ question: 'Then?', answer: 'Implementation.' }],
  })
  assert.equal(followup.rev, 2)
  assert.match((await call('fetch', { id: chat.url })).markdown, /Implementation/)
  await call(
    'save_chat',
    { id: chat.id, expected_revision: 1, turns: [{ question: 'Then?', answer: 'A duplicate.' }] },
    true,
  )
  const tabs = await call('get_sidebar_tabs')
  assert.deepEqual(
    tabs.tabs.map((t) => t.name),
    ['Home', 'Chat', 'Meetings'],
  )
  const nextTabs = [
    ...tabs.tabs,
    {
      id: 'sales',
      name: 'Sales',
      icon: 'star',
      shortcuts: ['search'],
      sections: ['links'],
      links: [{ page: project.id, view: flat.view.id }],
    },
  ]
  const pinned = await call('update_sidebar_tabs', { expected_revision: tabs.revision, tabs: nextTabs })
  assert.equal(pinned.tabs.length, 4)
  await call('update_sidebar_tabs', { expected_revision: tabs.revision, tabs: tabs.tabs }, true)
  assert.equal((await call('get_sidebar_tabs')).tabs.at(-1).links[0].view, flat.view.id)
  console.log('Pinned view, sidebar revision, saved local chat and follow-up passed')
  const health = await call('workspace_health')
  const [from, to] = await call('create_pages', {
    pages: [
      { title: 'Agenda', markdown: 'Opening\n\n- **First** section\n    - Related item\n\nClosing' },
      { title: 'Notes', markdown: 'Next topic' },
    ],
  })
  const found = await call('list_blocks', { id: from.id, query: 'section' })
  const head = found.results[0]
  assert.equal(head.children, 1)
  const direct = await call('fetch', { id: head.url })
  assert.ok(!direct.markdown.includes('Opening') && direct.markdown.includes('Related item'))
  const text = await call('edit_passage', {
    id: head.url,
    quote: 'First section',
    replacement: 'New heading',
    styles: { italic: true },
    expected_revision: from.rev,
  })
  assert.equal(text.url, head.url)
  await call(
    'move_block',
    {
      id: from.id,
      block_id: head.id,
      destination: to.id,
      expected_revision: text.page.rev,
      destination_revision: 99,
    },
    true,
  )
  assert.equal((await call('fetch', { id: from.id })).rev, text.page.rev)
  const moved = await call('move_block', {
    id: from.id,
    block_id: head.id,
    destination: to.id,
    expected_revision: text.page.rev,
    destination_revision: to.rev,
  })
  assert.equal((await call('list_blocks', { id: from.id })).total, 2)
  assert.equal((await call('list_blocks', { id: to.id })).total, 3)
  assert.match((await call('fetch', { id: moved.url })).markdown, /Related item/)
  const clone = await call('move_block', {
    id: to.id,
    expected_revision: moved.destination.rev,
    block_id: head.id,
    copy: true,
    position: 'start',
  })
  assert.notEqual(clone.block_id, head.id)
  assert.equal((await call('list_blocks', { id: to.id })).total, 5)
  console.log('Block links, focused fetch, formatting, atomic move and copy passed')
  assert.equal(health.integrity, 'ok')
  assert.equal(health.badFiles.length, 0)
  const evidence = await call('save_chat', {
    turns: [{ question: 'Read local evidence', answer: 'Hello', sources: [attachment.url] }],
  })
  assert.equal((await call('list_attachments', { page_id: evidence.id })).total, 1)
  console.log('Attachment text retrieval, pagination and saved file references passed')
  const support = await call('create_database', {
    title: 'Request centre',
    fields: [
      { name: 'Topic', type: 'select', options: ['Other', 'Billing'] },
      { name: 'Details', type: 'text' },
    ],
    views: [
      {
        type: 'form',
        name: 'Contact form',
        required: ['Topic', 'Details'],
        form: {
          questions: [{ field: 'Details', label: 'Invoice number', when: { field: 'Topic', is: 'Billing' } }],
        },
      },
    ],
  })
  const ref = { id: support.id, view_id: support.db.views[0].id }
  const form = await call('get_form', { ...ref, properties: { Topic: 'Billing' } })
  assert.equal(form.questions[1].visible, true)
  const response = { ...ref, expected_revision: form.rev, title: 'Test' }
  await call('submit_form', { ...response, properties: { Topic: 'Billing' } }, true)
  const answer = await call('submit_form', { ...response, properties: { Topic: 'Other' } })
  assert.equal((await call('fetch', { id: answer.id })).properties.Topic, 'Other')
  assert.equal((await call('query_data_sources', { id: support.id })).total, 1)
  console.log('Conditional form read, incomplete answer rejection and local submission passed')
  const table = {
    id: support.id,
    text: 'Name,Topic\nMango,Billing\nApple,Other\nApple,Other',
    skip_duplicate_titles: true,
  }
  const preview = await call('preview_row_import', table)
  assert.equal(preview.ready, 2)
  assert.equal(preview.duplicates, 1)
  const merge = { ...table, expected_revision: preview.rev, preview_id: preview.preview_id }
  const imports = await call('import_rows', merge)
  assert.equal(imports.created, 2)
  await call('import_rows', merge, true)
  assert.equal((await call('query_data_sources', { id: support.id })).total, 3)
  console.log('Preview, duplicate handling, row import and replay protection passed')
  const clip = await call('create_web_clip', {
    title: 'Test article',
    url: 'https://example.org/press?utm_source=sample&v=27',
    content: 'Overview from a selected paragraph.',
  })
  const copy = await call('fetch', { id: clip.id })
  assert.match(copy.markdown, /example.org\/press\?v=27/)
  assert.match(copy.markdown, /selected paragraph/)
  assert.doesNotMatch(copy.markdown, /utm_source/)
  await call('create_web_clip', { url: 'file:///private/tmp' }, true)
  console.log('Web clip of supplied text and link validation passed')
  const [repeated] = await call('create_pages', {
    pages: [{ title: 'Editing', markdown: 'Draft text\n\nDraft text' }],
  })
  const anchors = (await call('list_blocks', { id: repeated.id })).results
  await call('create_suggested_edit', { id: repeated.id, quote: 'Draft', replacement: 'Final' }, true)
  const mark = await call('create_suggested_edit', {
    id: anchors[1].url,
    quote: 'Draft',
    replacement: 'Final',
  })
  await call('create_comment', { id: repeated.id, reply_to: mark.id, text: 'Ready to apply' })
  assert.equal((await call('get_comments', { id: anchors[1].url })).length, 2)
  assert.equal((await call('get_comments', { id: anchors[0].url })).length, 0)
  await call('update_comment', { comment_id: mark.id, accepted: true })
  assert.equal((await call('get_comments', { id: repeated.id, include_resolved: false })).length, 0)
  assert.match((await call('fetch', { id: repeated.id })).markdown, /Draft text\s+Final text/)
  console.log('Anchored comments and suggestions, replies and thread resolution passed')
  const [hub] = await call('create_pages', { pages: [{ title: 'Staff handbook' }] })
  const [faq] = await call('create_pages', { pages: [{ title: 'Safety notes', parent: hub.id }] })
  const wiki = await call('set_page_verification', { id: hub.id, expected_revision: hub.rev, wiki: true })
  assert.ok(wiki.wiki)
  const check = await call('set_page_verification', {
    id: faq.id,
    expected_revision: faq.rev,
    action: 'verify',
    through: '2999-07-15',
    owner: 'Office',
  })
  assert.equal(check.verification, 'verified')
  await call('set_page_verification', { id: faq.id, expected_revision: faq.rev, action: 'remove' }, true)
  assert.equal((await call('get_wiki', { id: hub.id, owner: 'Office' })).results[0].id, faq.id)
  assert.equal((await call('search', { query: 'Safety', verification: 'verified' })).results[0].id, faq.id)
  await call('update_page', { id: faq.id, title: 'Safety update', expected_revision: check.rev })
  assert.equal((await call('get_wiki', { verification: 'changed' })).total, 1)
  assert.equal((await call('fetch', { id: faq.id })).verification, 'changed')
  console.log('Wiki membership, dated reviews, search and rechecks passed')
  const art = await call('list_page_art', { kind: 'symbol', query: 'mountain', colour: 'blue' })
  const scene = await call('list_page_art', { kind: 'cover', query: 'dunes' })
  const [decorated] = await call('create_pages', {
    pages: [
      {
        title: 'Atlas',
        cover: scene.results[0].value,
        icon: art.results[0].value,
        coverFocus: { x: 42, y: 7 },
      },
    ],
  })
  const coverPage = await call('fetch', { id: decorated.id })
  assert.equal(coverPage.cover, 'dunes')
  assert.ok(coverPage.icon.endsWith(':blue'))
  assert.deepEqual(coverPage.coverFocus, { x: 42, y: 7 })
  await call(
    'update_page',
    { id: decorated.id, expected_revision: coverPage.rev, coverFocus: { x: -1, y: 102 } },
    true,
  )
  await call('update_page', { id: decorated.id, expected_revision: coverPage.rev, cover: 'summit' })
  assert.equal((await call('fetch', { id: decorated.id })).coverFocus, undefined)
  console.log('Artwork catalogue, focus and cover changes passed')
  const script = await call('upload_skill', {
    title: 'Service notes',
    description: 'Turn decisions into a checklist.',
    instructions: 'Return numbered points. Use UK English.',
  })
  assert.equal(script.connected, false)
  assert.equal((await call('get_enabled_skills')).total, 0)
  await call('download_skill', { id: script.id, expected_revision: script.rev }, true)
  const connected = await call('update_skill_settings', {
    id: script.id,
    connected: true,
    locations: ['meeting'],
    expected_revision: script.rev,
  })
  assert.equal((await call('get_enabled_skills', { location: 'page' })).total, 0)
  assert.equal((await call('get_enabled_skills', { location: 'meeting' })).results[0].id, script.id)
  assert.match(
    (await call('download_skill', { id: connected.id, expected_revision: connected.rev })).instructions,
    /numbered points/,
  )
  const newVersion = await call('update_page', {
    id: script.id,
    markdown: 'Use short sentences.',
    expected_revision: connected.rev,
  })
  await call('download_skill', { id: connected.id, expected_revision: connected.rev }, true)
  await call('ask_local_ai', { question: 'Format', skill: { id: connected.id, rev: connected.rev } }, true)
  const off = await call('update_skill_settings', {
    id: script.id,
    expected_revision: newVersion.rev,
    convert_back: true,
  })
  assert.equal((await call('get_enabled_skills')).total, 0)
  assert.match((await call('fetch', { id: off.id })).markdown, /short sentences/)
  const selected = await call('convert_page_to_skill', {
    id: off.id,
    expected_revision: off.rev,
    connected: true,
  })
  assert.equal(selected.enabled, true)
  console.log(
    'Writing skill creation, explicit discovery, disabled state and stale review protections passed',
  )
  const reviewProject = await call('create_database', { title: 'Reviews', task: true })
  const [tpl, blank] = await call('create_pages', {
    parent: reviewProject.id,
    pages: [
      {
        title: 'Review {{today}}',
        template: true,
        markdown: 'Check with {{me}}',
        properties: { Priority: 'High' },
      },
      { title: 'Existing visit', properties: { Priority: 'Medium' } },
    ],
  })
  const info = await call('list_database_templates', { id: reviewProject.id })
  assert.equal(info.templates[0].id, tpl.id)
  const scheduleArgs = {
    id: reviewProject.id,
    template: tpl.id,
    version: '',
    pattern: { start: '2035-01-01', time: '12:00', every: 1, unit: 'year', enabled: false },
  }
  const sch = await call('set_template_schedule', scheduleArgs)
  assert.equal((await call('list_template_schedules', { id: reviewProject.id }))[0].enabled, false)
  await call('set_template_schedule', { ...scheduleArgs, version: sch.schedule.version, pattern: null })
  const pick = await call('set_default_template', {
    id: reviewProject.url,
    expected_revision: info.rev,
    template_id: tpl.url,
  })
  const details = await call('list_database_templates', { id: reviewProject.url })
  assert.equal(details.default_template, tpl.id)
  assert.equal(details.views[0].template, tpl.id)
  const request = {
    id: reviewProject.id,
    expected_revision: pick.rev,
    template_id: tpl.url,
    template_revision: tpl.rev,
  }
  const createdReview = await call('use_database_template', { ...request, view_id: info.views[0].id })
  assert.match(createdReview.title, /Review \d{4}-\d\d-\d\d/)
  assert.equal((await call('fetch', { id: createdReview.id })).props.Priority, 'High')
  const filled = await call('use_database_template', {
    ...request,
    existing: { id: blank.id, rev: blank.rev },
  })
  assert.equal(filled.id, blank.id)
  const afterTemplate = await call('fetch', { id: filled.id })
  assert.equal(afterTemplate.props.Priority, 'Medium')
  assert.equal(afterTemplate.title, 'Existing visit')
  assert.match(afterTemplate.markdown, /Check with/)
  await call('use_database_template', { ...request, existing: { id: filled.id, rev: filled.rev } }, true)
  await call('use_database_template', { ...request, template_revision: tpl.rev + 1 }, true)
  console.log('Database template creation, choice, defaults, population and conflicts passed')
  const arrangement = await call('update_data_source', {
    id: details.id,
    expected_revision: details.rev,
    layout: {
      pinned: ['Status'],
      sections: [{ title: 'Planning', fields: ['Priority'], panel: true }],
      hidden: ['Tags'],
      hideEmpty: ['Due'],
    },
  })
  assert.deepEqual(arrangement.db.layout.pinned, ['Status'])
  const namedLayout = await call('update_data_source', {
    id: details.id,
    expected_revision: arrangement.rev,
    rename: { from: 'Priority', to: 'Importance' },
  })
  assert.deepEqual(namedLayout.db.layout.sections[0].fields, ['Importance'])
  await call(
    'update_data_source',
    {
      id: details.id,
      expected_revision: namedLayout.rev,
      layout: { hidden: ['Status'], pinned: ['Status'] },
    },
    true,
  )
  const originalLayout = await call('update_data_source', {
    id: details.id,
    expected_revision: namedLayout.rev,
    layout: null,
  })
  assert.equal(originalLayout.db.layout, undefined)
  console.log('Page layout settings, validation, property rename and reset passed')
  const chosenView = originalLayout.db.views[0]
  const privateContext = await call('preview_local_context', {
    question: 'List reviews',
    page_ids: [chosenView.url],
  })
  assert.equal(privateContext.sources[0].view, chosenView.id)
  assert.equal(privateContext.sources[0].count, 2)
  assert.equal(privateContext.sources[0].rows.length, 2)
  assert.match(privateContext.sources[0].excerpt, /Existing visit/)
  assert.ok(privateContext.characters <= 24000)
  await call('preview_local_context', { page_ids: [chosenView.url + '-gone'] }, true)
  const sourceChat = await call('save_chat', {
    turns: [{ question: 'Which view?', answer: 'Planning', sources: [chosenView.url] }],
  })
  assert.ok((await call('fetch', { id: sourceChat.id })).markdown.includes(chosenView.url))
  console.log('Saved view context, excerpt review and chat links passed')
  const [diary] = await call('create_pages', {
    pages: [{ title: 'Test diary', reminder: '2020-11-09T14:12:00Z' }],
  })
  const recorded = await call('set_date_mention', {
    id: diary.id,
    expected_revision: diary.rev,
    day: '2020-11-09',
    time: '16:30',
    zone: 'Europe/London',
    remind_at: '2020-11-09T16:00:00Z',
  })
  const listed = await call('list_date_mentions', {
    page_id: diary.url,
    from: '2020-11-08',
    through: '2020-11-10',
  })
  assert.equal(listed.total, 1)
  assert.equal(listed.results[0].block, recorded.mark.block)
  assert.equal((await call('list_reminders', { state: 'due', page_id: diary.url })).total, 2)
  const interval = { start: '2020-11-09', end: '2020-11-09' }
  assert.equal((await call('calendar_list_events', interval)).total, 0)
  const marked = await call('calendar_list_events', { ...interval, include_date_mentions: true })
  assert.equal(marked.total, 1)
  assert.equal(marked.results[0].block_url, listed.results[0].block_url)
  const clearDate = await call('set_date_mention', {
    id: diary.id,
    at: recorded.mark,
    expected_revision: recorded.rev,
    remind_at: null,
  })
  assert.equal(clearDate.mark.day, '2020-11-09')
  assert.equal((await call('list_reminders', { page_id: diary.id })).total, 1)
  await call(
    'set_date_mention',
    { id: diary.id, at: recorded.mark, expected_revision: recorded.rev, day: '2031-01-01' },
    true,
  )
  console.log('Inline dates and private Inbox reminder changes passed')
  const meetingDb = await call('create_database', {
    title: 'Reviews',
    fields: [
      { name: 'When', type: 'date' },
      { name: 'Who', type: 'person' },
    ],
  })
  assert.equal((await call('list_meeting_databases')).default_database, null)
  await call('create_meeting_note', { database_id: meetingDb.id, title: 'Validation' }, true)
  const active = await call('convert_to_meetings_database', {
    id: meetingDb.id,
    expected_revision: meetingDb.rev,
    make_default: true,
  })
  assert.deepEqual(active.mapping, { date: 'When', attendees: 'Who' })
  const filed = await call('create_meeting_note', {
    title: 'Team review',
    date: '2029-03-08T10:15',
    participants: ['Jill', 'Kevin'],
    database_revision: active.rev,
  })
  assert.equal(filed.parent, meetingDb.id)
  const queryNotes = await call('query_meeting_notes', {
    database_id: meetingDb.id,
    start: '2029-03-07',
    end: '2029-03-08',
    participant: 'Jill',
  })
  assert.equal(queryNotes.total, 1)
  assert.equal(queryNotes.results[0].date, '2029-03-08T10:15')
  assert.deepEqual(queryNotes.results[0].participants, ['Jill', 'Kevin'])
  const meetTarget = await call('list_meeting_databases')
  assert.equal(meetTarget.results[0].id, meetingDb.id)
  await call('set_default_meeting_database', { expected_default: null, database_id: null }, true)
  assert.equal(
    (
      await call('set_default_meeting_database', {
        expected_default: meetTarget.default_database,
        database_id: null,
      })
    ).default_database,
    null,
  )
  console.log('Meeting database mapping, default destination and attendee search passed')
  const folder = await call('create_folder', { title: 'Shared assets', parent_id: p.id })
  assert.equal(folder.folder, true)
  const add = await call('update_folder', {
    id: folder.id,
    expected_revision: folder.rev,
    change: { command: 'add_files', files: [attachment.file.id, saved.url] },
  })
  assert.equal(add.files, 2)
  const nestedFolder = await call('update_folder', {
    id: folder.id,
    expected_revision: add.folder.rev,
    change: { command: 'add_subfolder', title: 'Clips' },
  })
  const sub = nestedFolder.child
  assert.equal((await call('get_folder', { id: sub.url })).trail.at(-1).id, folder.id)
  const movedFiles = await call('update_folder', {
    id: folder.id,
    expected_revision: add.folder.rev,
    change: { command: 'move_files', to: sub.id, destination_revision: sub.rev, files: [saved.url] },
  })
  assert.equal(movedFiles.files, 1)
  assert.equal((await call('get_folder', { id: sub.id })).files[0].hash, saved.file.hash)
  await call(
    'update_folder',
    { id: sub.id, expected_revision: sub.rev, change: { command: 'remove_files', files: [saved.url] } },
    true,
  )
  assert.equal((await call('list_pages', { source: 'folders' })).total, 2)
  assert.equal((await call('fetch', { id: sub.id })).folder, true)
  console.log('Nested folders, attachment reuse, moves and stale protection passed')
  const fillProject = await call('create_database', {
    title: 'Classify',
    fields: [
      { name: 'Bucket', type: 'select', options: ['First', 'Second'], autofill: { task: 'categorise' } },
    ],
  })
  const [fillRow] = await call('create_pages', { parent: fillProject.id, pages: [{ title: 'Decision' }] })
  const fillTarget = { database: fillProject.id, property: 'Bucket', expected_revision: fillProject.rev }
  const reference = { id: fillRow.id, expected_revision: fillRow.rev }
  await call('preview_autofill', { ...fillTarget, rows: [reference, reference] }, true)
  await call('apply_autofill', { ...fillTarget, edits: [{ ...reference, value: 'Third' }] }, true)
  assert.equal(
    (await call('apply_autofill', { ...fillTarget, edits: [{ ...reference, value: 'Second' }] })).changed,
    1,
  )
  assert.equal((await call('fetch', { id: fillRow.id })).properties.Bucket, 'Second')
  await call('apply_autofill', { ...fillTarget, edits: [{ ...reference, value: 'First' }] }, true)
  console.log('Reviewed database cell changes and invalid edits passed')
  const actionDb = await call('create_database', {
    title: 'Studio',
    fields: [
      { name: 'Done', type: 'checkbox' },
      { name: 'Finish', type: 'button', steps: [{ type: 'set', field: 'Done', value: 'true' }] },
    ],
    views: [{ name: 'Overview', type: 'dashboard' }],
  })
  const [actionItem] = await call('create_pages', { parent: actionDb.id, pages: [{ title: 'Review' }] })
  const actionArgs = { id: actionItem.id, expected_revision: actionItem.rev, property: 'Finish' }
  const buttonPlan = await call('preview_button', actionArgs)
  await call('run_button', { ...actionArgs, token: 'expired' }, true)
  await call('run_button', { ...actionArgs, token: buttonPlan.token })
  assert.equal((await call('fetch', { id: actionItem.id })).properties.Done, true)
  const reportData = await call('read_report', { id: actionDb.id, view_id: actionDb.db.views[0].id })
  assert.equal(reportData[0].value, 1)
  const configured = await call('set_database_rules', {
    id: actionDb.id,
    expected_revision: actionDb.rev,
    rules: [{ trigger: 'create', enabled: true, set: { Done: true } }],
  })
  assert.ok(configured.db.rules[0].id)
  const [draftReplace] = await call('create_pages', {
    parent: actionDb.id,
    pages: [{ title: 'Demo', markdown: 'Blue blue bluebell' }],
  })
  assert.equal((await call('fetch', { id: draftReplace.id })).properties.Done, true)
  const reqReplace = {
    id: draftReplace.id,
    query: 'blue',
    whole_words: true,
    expected_revision: draftReplace.rev,
  }
  const beforeReplace = await call('preview_replace', reqReplace)
  assert.equal(beforeReplace.count, 2)
  await call('replace_text', { ...reqReplace, replacement: 'Green', expected_count: 3 }, true)
  await call('replace_text', { ...reqReplace, replacement: 'Green', expected_count: 2 })
  assert.match((await call('fetch', { id: draftReplace.id })).markdown, /Green Green bluebell/)
  const sp = await call('get_sprint_plan', { id: actionDb.id })
  const planned = await call('edit_sprint', {
    id: actionDb.id,
    serial: sp.serial,
    expected_revision: sp.rev,
    change: { op: 'save', name: 'August', start: '2027-08-01', end: '2027-08-14', capacity: 8 },
  })
  assert.equal(planned.planning.cycles[0].name, 'August')
  await call(
    'edit_sprint',
    {
      id: actionDb.id,
      serial: sp.serial,
      expected_revision: sp.rev,
      change: { op: 'start', cycle: planned.planning.cycles[0].id },
    },
    true,
  )
  console.log('MCP stdio round-trip passed')
} finally {
  await client.close()
  rmSync(root, { recursive: true, force: true })
}
