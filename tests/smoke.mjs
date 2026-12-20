import { _electron as electron } from 'playwright'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
const root = mkdtempSync(tmpdir() + '/folio-smoke-')
const env = { ...process.env, FOLIO_HOME: root }
const client = new Client({ name: 'Folio-integration', version: '1.0.0' })
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [resolve('dist/folio-mcp.cjs')],
  env,
})
const call = async (name, args = {}) => {
  const value = await client.callTool({ name, arguments: args })
  assert.ok(!value.isError, name + ' ' + value.content[0].text.slice(0, 200))
  return JSON.parse(value.content[0].text)
}
const config = process.argv[2]
  ? { executablePath: resolve(process.argv[2]), args: [], env }
  : { args: ['.'], env }
const errors = []
let app, page
const start = async () => {
  app = await electron.launch(config)
  page = await app.firstWindow({ timeout: 20000 })
  page.setDefaultTimeout(6500)
  page.on('pageerror', (error) => {
    console.error('Page error', error.message)
    errors.push(error.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') console.error('Console error', msg.text().slice(0, 230))
  })
  await page.locator('.home-view').waitFor()
}
const click = (label) => page.getByRole('button', { name: label, exact: true }).first().click()
const open = (title) => page.locator('.tree-label').filter({ hasText: title }).first().click()
const saves = () =>
  page.waitForFunction(() => document.querySelector('.saved')?.textContent.includes('Saved'))
const view = (name) => page.locator('.view-tabs button[title="' + name + '"]').click()
const snap = async (name) => {
  await page.screenshot({ path: 'test-results/' + name + '.png', scale: 'css' })
}
mkdirSync('test-results', { recursive: true })
try {
  await client.connect(transport)
  await start()
  await click('New page')
  await page.locator('.page-title').fill('Folio integration check')
  await page.locator('.page-title').press('Enter')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.type('Two independent clients')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/callout')
  await page.getByText('Callout', { exact: true }).first().waitFor()
  await page.keyboard.press('Enter')
  await page.keyboard.type('A visible callout')
  await page.locator('.callout').first().waitFor()
  await saves()
  const found = await call('search', { query: 'independent' })
  assert.equal(found.results.length, 1)
  const id = found.results[0].id
  const doc = await call('fetch', { id })
  assert.match(doc.markdown, /visible callout/)
  await call('update_page', {
    id,
    expected_revision: doc.rev,
    markdown: '## Edited via MCP\n\n- [ ] A checklist',
  })
  await page.getByText('Edited via MCP', { exact: true }).waitFor()
  await page.locator('.bn-editor input[type=checkbox]').click()
  await saves()
  assert.match((await call('fetch', { id })).markdown, /\[x\]/)
  await click('Add to favourites')
  await click('Comments')
  await page.locator('.compose textarea').fill('Round trip note')
  await click('Post')
  await page.getByText('Round trip note', { exact: true }).waitFor()
  assert.equal((await call('get_comments', { id })).length, 1)
  await click('Close panel')
  console.log('UI ⇄ MCP edit, tick, slash menu, star and comment passed')
  const db = await call('create_database', {
    title: 'Integration board',
    task: true,
    views: [
      'table',
      'board',
      'calendar',
      'timeline',
      'chart',
      'dashboard',
      'gallery',
      'list',
      'form',
      'map',
    ].map((type) => ({ type })),
  })
  const [record] = await call('create_pages', {
    parent: db.id,
    pages: [
      { title: 'Check board', properties: { Status: 'In progress', Priority: 'High', Due: '2026-12-19' } },
    ],
  })
  await open('Integration board')
  await page.locator('.db-table').waitFor()
  await page.locator('.db-table .cell-options').first().click()
  await page.locator('.popover').getByText('Done', { exact: true }).click()
  await page.waitForTimeout(400)
  assert.equal((await call('fetch', { id: record.id })).properties.Status, 'Done')
  await view('Board')
  await page.locator('.db-card').first().dragTo(page.locator('.column').first())
  await page.waitForTimeout(450)
  assert.equal((await call('fetch', { id: record.id })).properties.Status, 'Not started')
  for (const [name, css] of [
    ['Calendar', '.calendar-grid'],
    ['Timeline', '.time-row'],
    ['Chart', '.chart-view'],
    ['Dashboard', '.db-dashboard'],
    ['Gallery', '.gallery-card'],
    ['List', '.list-title'],
    ['Map', '.world-map'],
    ['Form', '.form-view'],
  ]) {
    await view(name)
    await page.locator(css).first().waitFor()
  }
  await page.getByPlaceholder('Your answer').fill('Form reply')
  await click('Submit')
  await page.getByText('Response added to Integration board').waitFor()
  assert.equal((await call('query_data_sources', { id: db.id })).total, 2)
  console.log('Ten layouts, cell edit, board drag and form submission passed')
  await page.locator('aside nav button').first().click()
  await page.locator('.search-box input').fill('independent')
  await page.locator('.result').filter({ hasText: 'Folio integration check' }).click()
  await page.getByText('Edited via MCP', { exact: true }).waitFor()
  await click('Page options')
  await click('Version history')
  await page.locator('.revision').first().waitFor()
  await click('Close panel')
  await click('Page options')
  await click('Move to bin')
  await page.locator('.home-view').waitFor()
  await click('Bin')
  await click('Restore')
  await open('Folio integration check')
  await page.getByText('Edited via MCP', { exact: true }).waitFor()
  await page.evaluate(() => window.folio.run('settings', { theme: 'dark' }))
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(890, 660))
  await snap('narrow-dark')
  console.log('Search, history, bin, restoration and dark mode passed')
  await app.close()
  await start()
  await open('Folio integration check')
  await page.getByText('Edited via MCP', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  console.log('Quit and relaunch passed')
} catch (e) {
  if (page) await snap('failure').catch(() => {})
  console.error(e)
  process.exitCode = 1
} finally {
  await client.close().catch(() => {})
  if (app) await app.close().catch(() => {})
  rmSync(root, { recursive: true, force: true })
}
