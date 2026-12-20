// Exercise Codex's actual MCP transport. Does not start a model turn.
import packageInfo from '../package.json' with { type: 'json' }
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const exe = process.env.CODEX_BIN || 'codex'
import { isolatedServer, sampleWrites } from './codex-sample.mjs'
const sandbox = process.argv.includes('--isolate') ? isolatedServer(process.argv.includes('--dev')) : null
const proc = spawn(exe, ['app-server', '--listen', 'stdio://'], {
  stdio: ['pipe', 'pipe', 'pipe'],
  ...(sandbox ? { cwd: sandbox.home, env: { ...process.env, CODEX_HOME: sandbox.home } } : {}),
})
if (sandbox) proc.once('close', sandbox.clear)
const pending = new Map()
let serial = 0
proc.stderr.on('data', () => {})
const line = createInterface({ input: proc.stdout })
line.on('line', (s) => {
  let v
  try {
    v = JSON.parse(s)
  } catch {
    return
  }
  if (v.id !== undefined && pending.has(v.id)) {
    const { res, rej, timeout } = pending.get(v.id)
    pending.delete(v.id)
    clearTimeout(timeout)
    if (v.error) rej(Error(String(v.error.code) + ' ' + String(v.error.message).slice(0, 185)))
    else res(v.result)
  }
})
const send = (msg) => proc.stdin.write(JSON.stringify(msg) + '\n')
const rpc = (method, params) =>
  new Promise((res, rej) => {
    const id = ++serial
    const timeout = setTimeout(
      () => {
        pending.delete(id)
        rej(Error('Timeout ' + method))
      },
      ['ask_local_ai', 'preview_autofill'].includes(params.tool) ? 930000 : 90000,
    )
    pending.set(id, { res, rej, timeout })
    send({ id, method, params })
  })
try {
  await rpc('initialize', {
    clientInfo: { name: 'folio_mcp_check', title: 'Folio connectivity check', version: packageInfo.version },
    capabilities: { experimentalApi: true, requestAttestation: false },
  })
  send({ method: 'initialized' })
  if (process.argv.includes('--skill')) {
    const result = await rpc('skills/list', { cwds: [process.cwd()], forceReload: true })
    const matches = result.data.flatMap((item) => item.skills).filter((s) => s.name === 'folio')
    assert.equal(matches.length, 1, 'Folio skill was not discovered exactly once')
    assert.ok(matches[0].enabled)
    console.log('Codex found the enabled Folio skill')
  }
  const list = await rpc('mcpServerStatus/list', { serverName: 'folio', detail: 'full' })
  const record = list.data.find((s) => s.name === 'folio')
  assert.ok(record, 'Folio server not in Codex')
  const tools = Object.keys(record.tools)
  for (const expected of [
    'fetch',
    'search',
    'create_pages',
    'list_date_mentions',
    'open_in_folio',
    'get_folder',
    'create_folder',
    'update_folder',
    'list_meeting_databases',
    'convert_to_meetings_database',
    'set_default_meeting_database',
    'list_reminders',
    'set_date_mention',
    'list_checklist_items',
    'set_relation_pair',
    'create_file_upload',
    'ask_local_ai',
    'transcribe_attachment',
    'calendar_update_events',
    'list_blocks',
    'edit_passage',
    'move_block',
    'get_task_plan',
    'configure_task_links',
    'get_sidebar_tabs',
    'save_chat',
    'list_chats',
    'update_sidebar_tabs',
    'export_library',
    'reorder_rows',
    'preview_formula',
    'preview_local_context',
    'use_database_template',
    'list_database_templates',
    'set_default_template',
    'get_sprint_plan',
    'edit_sprint',
    'list_template_schedules',
    'set_template_schedule',
    'preview_replace',
    'replace_text',
    'read_report',
    'preview_button',
    'run_button',
    'set_database_rules',
  ])
    assert.ok(tools.includes(expected), expected + ' not available')
  console.log(
    'Codex discovered ' + tools.length + ' Folio tools and ' + record.resources.length + ' resources.',
  )
  const pages = await rpc('mcpServer/resource/read', { server: 'folio', uri: 'folio://workspace' })
  console.log('Top-level resources read', JSON.parse(pages.contents[0].text).length)
  const t = await rpc('thread/start', { cwd: sandbox?.home || process.cwd(), ephemeral: true })
  const call = async (tool, args = {}) => {
    const r = await rpc('mcpServer/tool/call', {
      server: 'folio',
      threadId: t.thread.id,
      tool,
      arguments: args,
    })
    if (r.isError) throw Error('Tool ' + tool + ' failed: ' + String(r.content[0]?.text).slice(0, 100))
    return JSON.parse(r.content[0].text)
  }
  const self = await call('get_self')
  assert.equal(self.local, true)
  console.log('Codex called get_self. Local pages', self.pages, 'Local AI', self.glimmer)
  if (sandbox) await sampleWrites(call, sandbox, self)
} finally {
  proc.stdin.end()
  setTimeout(() => proc.kill('SIGTERM'), 1000).unref()
}
