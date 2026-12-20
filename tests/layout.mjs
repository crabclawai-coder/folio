import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-layout-'))
const app = await electron.launch({
  ...(process.argv[2] ? { executablePath: resolve(process.argv[2]), args: [] } : { args: ['.'] }),
  env: { ...process.env, FOLIO_HOME: root },
})
const page = await app.firstWindow()
const ui = (op, args) => page.evaluate(([op, args]) => window.folio.run(op, args), [op, args])
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const open = (id) =>
  app.evaluate(
    ({ BrowserWindow }, id) => BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'open', id),
    id,
  )
const errors = []
const place = (name, i) => page.getByLabel('Place ' + name, { exact: true }).selectOption(String(i))
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    title: 'Studio projects',
    kind: 'database',
    db: {
      title: 'Name',
      fields: [
        { name: 'Progress', type: 'status', options: ['Planning', 'Complete'] },
        { name: 'Delivery', type: 'date' },
        { name: 'Brief', type: 'text' },
        { name: 'Notes', type: 'text' },
        { name: 'Hours', type: 'number' },
        { name: 'Owner', type: 'person' },
        { name: 'Paid', type: 'checkbox' },
        { name: 'Venue', type: 'text' },
      ],
      views: [{ type: 'table', name: 'All', id: 't' }],
    },
  })
  const row = await ui('create', {
    parent: db.id,
    title: 'Winter exhibition',
    props: {
      Progress: 'Planning',
      Delivery: '2026-12-20',
      Brief: 'Six prints for the main gallery',
      Owner: 'Alex',
      Hours: 0,
      Venue: 'Studio 3',
      Paid: false,
    },
    markdown: '## Installation\n\n- [ ] Collect frames\n- [ ] Send the floor plan to the gallery',
  })
  const second = await ui('create', {
    parent: db.id,
    title: 'Spring collection',
    props: { Progress: 'Complete', Hours: 10 },
  })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(db.id)
  await click('Database options')
  await click('Customise page layout')
  await place('Progress', 0)
  await place('Delivery', 0)
  await click('Add section')
  await page.getByLabel('Section 1 name').fill('Logistics')
  await place('Hours', 2)
  await place('Venue', 2)
  await place('Paid', 3)
  await click('Move Venue up')
  await click('Hide Notes when empty')
  await page.locator('.section-options').getByLabel('In details panel').check()
  await page.locator('.section-options').getByLabel('Start collapsed').check()
  await page.locator('.layout-buckets').evaluate((el) => el.scrollTo(0, 0))
  await page.screenshot({ path: 'build/layout-editor.png' })
  await click('Apply to all pages')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  const after = await ui('get', { id: db.id })
  assert.deepEqual(after.db.layout.pinned, ['Progress', 'Delivery'])
  assert.deepEqual(after.db.layout.sections[0].fields, ['Venue', 'Hours'])
  assert.deepEqual(after.db.layout.hidden, ['Paid'])
  assert.equal((await ui('get', { id: row.id })).rev, row.rev)
  await open(row.id)
  await page.locator('.property-strip').getByText('Progress').waitFor()
  assert.equal(await page.locator('.property-strip .prop').count(), 2)
  assert.equal(await page.locator('.page-properties .prop-name').count(), 4)
  await click('Details')
  const panel = page.locator('.side-panel')
  await panel.getByText('Logistics').click()
  await panel.locator('.prop-name').filter({ hasText: 'Venue' }).waitFor()
  await page.screenshot({ path: 'build/layout-row.png' })
  assert.equal(await panel.locator('.prop-name').count(), 2)
  const box = panel.locator('.prop').filter({ hasText: 'Venue' }).locator('.prop-value')
  await box.click()
  const input = box.locator('textarea,input').first()
  await input.fill('Gallery 2')
  await input.blur()
  await click('Close panel')
  await click('Show all')
  await page.locator('.prop-name').filter({ hasText: 'Paid' }).waitFor()
  await page.locator('.prop-name').filter({ hasText: 'Notes' }).waitFor()
  await click('Use layout')
  await click('Find a property')
  await page.locator('.layout-search input').fill('ven')
  await page.locator('.prop-name').filter({ hasText: 'Venue' }).waitFor()
  assert.equal(await page.locator('.prop-name').count(), 1)
  await click('Clear property search')
  await open(second.id)
  await page.locator('.property-strip').getByText('Complete').waitFor()
  assert.equal((await ui('get', { id: row.id })).props.Venue, 'Gallery 2')
  await click('Customise page layout')
  await click('Reset layout')
  await click('Apply to all pages')
  await page.getByRole('dialog').waitFor({ state: 'detached' })
  assert.equal((await ui('get', { id: db.id })).db.layout, undefined)
  assert.equal((await ui('get', { id: row.id })).props.Hours, 0)
  assert.equal((await ui('get', { id: row.id })).props.Paid, false)
  assert.deepEqual(errors, [])
  console.log('Row layout, property visibility, details panel edits and reset passed')
} catch (e) {
  await page.screenshot({ path: 'build/layout-failure.png' }).catch(() => {})
  throw e
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
