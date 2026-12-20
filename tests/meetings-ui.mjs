import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
const root = mkdtempSync(join(tmpdir(), 'folio-meet-ui-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
page.setDefaultTimeout(7500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (label) => page.getByRole('button', { name: label, exact: true }).first().click()
const open = (id) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
try {
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Design',
    kind: 'database',
    db: {
      title: 'Item',
      fields: [
        { name: 'Time', type: 'date' },
        { name: 'Guests', type: 'person' },
      ],
      views: [{ name: 'Reviews', id: 'list', type: 'table' }],
    },
  })
  const item = await ui('create', { parent: db.id, title: 'Old row' })
  const [event] = await ui('createEvents', { title: 'Design review', date: '2030-02-02T10:15' })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(db.id)
  await click('Database options')
  await click('Meeting settings')
  assert.equal(await page.getByLabel('Date property', { exact: true }).inputValue(), 'Time')
  assert.equal(await page.getByLabel('Attendees property', { exact: true }).inputValue(), 'Guests')
  await page.getByLabel('Use by default for new meetings').check()
  await page.screenshot({ path: 'build/meetings-options.png' })
  await click('Set up database')
  await page.locator('.modal').waitFor({ state: 'detached' })
  assert.equal((await ui('index')).prefs.meetingDatabase, db.id)
  assert.equal((await ui('get', { id: item.id })).rev, item.rev)
  await click('Meetings')
  await click('New meeting note')
  assert.equal(await page.getByLabel('File meeting in').inputValue(), db.id)
  await page.getByLabel('Calendar event').selectOption(event.id)
  await page.getByLabel('Participants, separated by commas').fill('Alice, Bob')
  await click('Create')
  await page.locator('.meeting-strip').getByText('Design review', { exact: false }).first().waitFor()
  const note = (await ui('index')).pages.find((p) => p.meeting)
  assert.equal(note.kind, 'row')
  assert.equal(note.parent, db.id)
  assert.equal(note.props.Time, '2030-02-02T10:15')
  assert.equal(note.props.Guests, 'Alice, Bob')
  await page.screenshot({ path: 'build/meetings-note.png' })
  await page.locator('.meeting-strip').getByText('Decisions', { exact: true }).click()
  await page.locator('.linked-highlight').waitFor()
  await page.locator('.meeting-strip').getByRole('button', { name: 'Options for Design review' }).click()
  await click('Unlink event from this note')
  await click('Link event')
  await page.getByLabel('Filter events').fill('Design')
  await page.locator('.popover').getByText('Design review', { exact: false }).click()
  await page.locator('.meeting-event').waitFor()
  assert.equal((await ui('get', { id: note.id })).links[0].id, event.id)
  await open(event.id)
  await page.locator('.meeting-strip').getByText('New meeting note', { exact: true }).click()
  assert.equal(await page.getByPlaceholder('Meeting title').inputValue(), event.title)
  await page.getByPlaceholder('Meeting title').fill('Personal follow-up')
  await page.getByLabel('File meeting in').selectOption('')
  await click('Create')
  await page.waitForFunction(() => document.querySelector('.page-title')?.value === 'Personal follow-up')
  await click('Meetings')
  const rows = page.locator('.page-list-line')
  await rows.nth(1).waitFor()
  assert.equal(await rows.count(), 2)
  await page.getByLabel('Filter meeting notes').selectOption(db.id)
  assert.equal(await rows.count(), 1)
  const filter = page.getByPlaceholder('Title, date or participant…')
  await filter.fill('Alice')
  assert.equal(await rows.count(), 1)
  await filter.fill('Someone else')
  await page.getByText('No meeting notes yet').waitFor()
  await filter.fill('')
  await click('Meeting databases')
  await page.getByLabel('Set up a meeting database').selectOption('new')
  await page.getByLabel('Database name').fill('Studio meetings')
  await click('Create database')
  await page.locator('.db-table').waitFor()
  const stats = await ui('index')
  assert.equal(stats.pages.filter((p) => p.db?.meetings).length, 2)
  assert.equal(stats.prefs.meetingDatabase, db.id)
  assert.equal(stats.pages.filter((p) => p.kind === 'meeting').length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Meeting setup, filing, event navigation and links, section anchors, filters, default and standalone overrides passed',
  )
} catch (e) {
  await page.screenshot({ path: 'build/meeting-error.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
