import { _electron as electron } from 'playwright'
import { mkdtempSync, readFileSync, rmSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-workflow-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = async (op, opts) => page.evaluate(([op, data]) => window.folio.run(op, data), [op, opts])
const button = (name) => page.getByRole('button', { name, exact: true }).first()
const open = async (id) => {
  await app.evaluate(
    ({ BrowserWindow }, k) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', k),
    id,
  )
  await page.waitForFunction((k) => document.querySelector('article')?.dataset.id === k, id)
}
const errors = []
try {
  page.setDefaultTimeout(7000)
  page.on('pageerror', (error) => errors.push(error.message))
  await page.locator('.home-view').waitFor()
  const target = await ui('create', { title: 'Projects', kind: 'database' })
  const lead = await ui('create', { title: 'New build', parent: target.id })
  const table = await ui('create', {
    title: 'Work',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [{ name: 'Project', type: 'relation', relation: target.id }],
      views: [{ id: 'tasks', type: 'table', name: 'Table' }],
    },
  })
  const r = await ui('create', { title: 'Planning', parent: table.id, props: { Project: [lead.id] } })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(table.id)
  await button('Add description').click()
  await page.locator('.db-description .bn-editor').click()
  await page.keyboard.type('A working table with live links.')
  await page.waitForFunction(
    (k) => window.folio.run('get', { id: k }).then((p) => JSON.stringify(p.blocks).includes('working table')),
    table.id,
  )
  await button('Database options').click()
  await page
    .locator('.popover .row')
    .filter({ hasText: /^Project$/ })
    .first()
    .click()
  await page.getByPlaceholder('Reverse property name').fill('Milestones')
  await button('Connect fields').click()
  await page.getByText('Two-way relation connected').waitFor()
  assert.deepEqual((await ui('get', { id: lead.id })).props.Milestones, [r.id])
  await open(r.id)
  await button('Remove relation').click()
  await page.waitForFunction(
    (k) => window.folio.run('get', { id: k }).then((p) => p.props.Milestones.length === 0),
    lead.id,
  )
  await button('Link Project').click()
  await page.locator('.popover .row').filter({ hasText: 'New build' }).first().click()
  await page.waitForFunction(
    (k) => window.folio.run('get', { id: k }).then((p) => p.props.Milestones.length === 1),
    lead.id,
  )
  console.log('Database description, pairing, backfill, unlink and reciprocal link edits passed')
  const source = await ui('create', { title: 'Shared brief', markdown: 'Shared opening sentence' })
  const references = []
  for (const title of ['First note', 'Second note']) {
    const mirror = await ui('create', {
      title,
      blocks: [{ type: 'syncedPage', props: { page: source.id, title: source.title } }],
    })
    references.push(mirror)
  }
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(references[0].id)
  await button('Edit synced content').click()
  await page.locator('.mirror-modal .bn-editor').click()
  await page.keyboard.press('Meta+ArrowRight')
  await page.keyboard.type(' and shared update')
  await button('Save everywhere').click()
  await page.locator('.synced-body').filter({ hasText: 'shared update' }).waitFor()
  await open(references[1].id)
  await page.locator('.synced-body').filter({ hasText: 'shared update' }).waitFor()
  assert.equal((await ui('history', { id: source.id })).length, 2)
  const original = await ui('version', { id: source.id, rev: 1 })
  assert.ok(!JSON.stringify(original.blocks).includes('shared update'))
  console.log('Synced editing across pages and source history passed')
  await button('Calendar').click()
  await button('New event').click()
  await page.getByPlaceholder('Event title').fill('Weekly progress')
  await page.locator('.modal input[type=datetime-local]').nth(0).fill('2027-04-11T10:00')
  await page.locator('.modal input[type=datetime-local]').nth(1).fill('2027-04-11T10:30')
  await page.locator('.modal select').selectOption('weekly')
  await page.locator('.modal input[type=number]').fill('4')
  await button('Create').click()
  await page.getByText('Created 4 independent events').waitFor()
  const events = (await ui('index')).pages.filter((p) => p.kind === 'event')
  assert.equal(events.length, 4)
  assert.equal(events[3].props.End, '2027-05-02T10:30')
  await button('Meetings').click()
  await button('New meeting note').click()
  await page.getByLabel('Calendar event').selectOption(events[0].id)
  await button('Create').click()
  await page.locator('article .prop').filter({ hasText: 'Related' }).waitFor()
  const meeting = (await ui('index')).pages.find((p) => p.kind === 'meeting')
  assert.equal(meeting.links[0].id, events[0].id)
  const file = join(root, 'events.ics')
  await app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ filePath: file, canceled: false })
    dialog.showOpenDialog = async () => ({ filePaths: [file], canceled: false })
  }, file)
  await button('Calendar').click()
  await button('Export events and meetings').click()
  await page.getByText('Events and meetings exported').waitFor()
  assert.equal(readFileSync(file, 'utf8').match(/BEGIN:VEVENT/g).length, 5)
  await button('Import calendar').click()
  await page.getByText('Added 5 events').waitFor()
  await button('Import calendar').click()
  await page.getByText('These events are already in Folio').waitFor()
  const state = await ui('health')
  assert.equal(state.orphanPages.length + state.badFiles.length + state.missingLinks.length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'Recurring events, linked meetings, offline calendar export, import and duplicate prevention passed',
  )
} catch (e) {
  mkdirSync('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/workflows-error.png', scale: 'css' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { force: true, recursive: true })
}
