import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-sidebar-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const tab = (name) => page.getByRole('tab', { name: name + ' sidebar', exact: true }).click()
const errors = []
try {
  page.setDefaultTimeout(7000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const meeting = await ui('create', {
    title: 'Design briefing',
    kind: 'meeting',
    props: { Date: '2028-02-05' },
  })
  const chat = await ui('saveChat', {
    turns: [{ question: 'Draft a summary', answer: 'Some thoughts', sources: [meeting.id] }],
  })
  const db = await ui('create', {
    title: 'Editorial',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [{ name: 'Status', type: 'status', options: ['Live', 'Draft'] }],
      views: [
        { id: 'draft', name: 'All articles', type: 'table' },
        { id: 'published', name: 'Published', type: 'board', group: 'Status' },
      ],
    },
  })
  await ui('create', { title: 'Feature', parent: db.id, props: { Status: 'Live' } })
  await page.reload()
  await page.locator('.home-view').waitFor()
  if (process.env.FOLIO_PREVIEW)
    await page.locator('aside').first().screenshot({ path: 'build/sidebar-preview.png' })
  await tab('Meetings')
  await click('Design briefing')
  await page.waitForFunction((id) => document.querySelector('article')?.dataset.id === id, meeting.id)
  await tab('Chat')
  await click('Draft a summary')
  await page.waitForFunction((id) => document.querySelector('article')?.dataset.id === id, chat.id)
  await page.locator('aside nav button').filter({ hasText: 'Ask Glimmer' }).click()
  await page.getByText('Continue this chat', { exact: true }).waitFor()
  await click('Close panel')
  await tab('Home')
  await click('Customise sidebar')
  await click('Add sidebar tab')
  const modal = page.locator('.modal')
  await modal.getByLabel('Tab name').fill('Writing')
  await modal.getByLabel('Filter pages to pin').fill('Editorial')
  await modal.getByLabel('Page to pin').selectOption(db.id)
  await modal.getByLabel('View to pin').selectOption('published')
  await click('Pin')
  await modal.locator('summary').filter({ hasText: 'Shortcuts' }).click()
  await modal.getByRole('button', { name: 'My tasks', exact: true }).click()
  await modal.getByRole('button', { name: 'Move My tasks up' }).click()
  await click('Save sidebar')
  await page.locator('.modal').waitFor({ state: 'detached' })
  assert.deepEqual((await ui('index')).prefs.panelTabs.at(-1).shortcuts, ['search', 'tasks', 'new'])
  await page.locator('.pinned-link').click()
  await page.locator('.view-tabs .current[title="Published"]').waitFor()
  await page.locator('.board .db-card').waitFor()
  await page.reload()
  await tab('Writing')
  await page.locator('.pinned-link').click()
  await page.locator('.view-tabs .current[title="Published"]').waitFor()
  await click('Customise sidebar')
  await click('Reset layout')
  await click('Save sidebar')
  await page.locator('.modal').waitFor({ state: 'detached' })
  assert.equal((await ui('index')).prefs.panelTabs.length, 3)
  assert.equal((await ui('get', { id: chat.id })).rev, 1)
  assert.equal((await ui('get', { id: db.id })).rev, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Home, saved chat, meeting notes, custom tab, reordered shortcuts, pinned board and layout reset passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/sidebar-error.png' })
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
