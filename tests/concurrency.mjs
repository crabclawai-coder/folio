import { _electron as electron } from 'playwright'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-race-'))
const env = { ...process.env, FOLIO_HOME: root }
const client = new Client({ name: 'Folio concurrency check', version: '1.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [resolve('dist/folio-mcp.cjs')],
  env,
})
const call = async (name, args = {}) => {
  const v = await client.callTool({ name, arguments: args })
  assert.ok(!v.isError, name)
  return JSON.parse(v.content[0].text)
}
await client.connect(transport)
const [original] = await call('create_pages', {
  pages: [{ title: 'Before', markdown: 'Common starting point' }],
})
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env,
})
let closed = false
try {
  const page = await app.firstWindow()
  page.setDefaultTimeout(12000)
  await page.locator('.home-view').waitFor()
  await page.locator('.tree-label').filter({ hasText: 'Before' }).click()
  await page.locator('.page-title').fill('Desktop draft')
  await call('update_page', {
    id: original.id,
    expected_revision: original.rev,
    title: 'Agent revision',
    mode: 'append',
    markdown: 'Agent notes',
  })
  await page.getByText('Your edits need attention', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Save my edits as a new page' }).click()
  await page.waitForFunction(() => document.querySelector('.page-title')?.value.includes('recovered'))
  const read = await call('fetch', { id: original.id })
  assert.equal(read.title, 'Agent revision')
  assert.ok(read.markdown.includes('Agent notes'))
  const saved = (await call('search', { query: 'Desktop draft' })).results[0]
  const other = await call('fetch', { id: saved.id })
  assert.ok(
    other.title.includes('recovered') &&
      !other.markdown.includes('Agent notes') &&
      other.markdown.includes('Common starting point'),
  )
  const history = await call('get_version_changes', { id: original.id })
  assert.equal(history.length, 2)
  console.log('Overlapping desktop/MCP edits preserved both states and the starting revision')
  await page.locator('.page-title').fill('Saved on immediate close')
  const ending = page.waitForEvent('close', { timeout: 8000 })
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].close()
  })
  await ending
  const persisted = await call('fetch', { id: saved.id })
  assert.equal(persisted.title, 'Saved on immediate close')
  console.log('Pending write flushed before native window close')
  closed = true
} finally {
  await client.close().catch(() => {})
  if (!closed) await app.evaluate(({ app }) => app.exit(1)).catch(() => {})
  await app.close().catch(() => {})
  rmSync(root, { recursive: true, force: true })
}
