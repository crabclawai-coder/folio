import { _electron as electron } from 'playwright'
import { mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = mkdtempSync(join(tmpdir(), 'folio-actions-'))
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
try {
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.home-view').waitFor()
  const db = await ui('create', {
    kind: 'database',
    title: 'Queue',
    db: {
      title: 'Name',
      fields: [
        { name: 'Done', type: 'checkbox' },
        {
          name: 'Complete',
          type: 'button',
          steps: [
            { type: 'set', field: 'Done', value: 'true' },
            { type: 'comment', text: 'Finished {{title}}' },
          ],
        },
      ],
      views: [{ id: 't', name: 'Table', type: 'table' }],
    },
  })
  const item = await ui('create', { parent: db.id, title: 'Delivery' })
  await ui('create', { parent: db.id, title: 'Review {{today}}', template: true })
  await page.reload()
  await page.locator('.home-view').waitFor()
  await open(db.id)
  await page.getByRole('button', { name: 'Complete', exact: true }).last().click()
  await page.getByText('Comment · Finished Delivery').waitFor()
  assert.ok(!(await ui('get', { id: item.id })).props.Done)
  await click('Run button')
  await page.waitForFunction(async (id) => (await window.folio.run('get', { id })).props.Done, item.id)
  await click('Database options')
  await click('Recurring templates')
  await page.getByLabel('Interval').selectOption('month')
  await click('Save schedule')
  await page.getByText('Schedule saved').waitFor()
  assert.equal((await ui('schedules', { id: db.id }))[0].unit, 'month')
  await click('Database options')
  await click('Recurring templates')
  await click('Remove schedule')
  await page.getByText('Schedule removed').waitFor()
  assert.deepEqual(await ui('schedules', { id: db.id }), [])
  const note = await ui('create', { title: 'Draft', markdown: 'Cat, cat and catch.' })
  await open(note.id)
  await page.locator('article .bn-editor').getByText('Cat, cat and catch.').first().waitFor()
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send('folio:event', 'replace'),
  )
  await page.getByLabel('Find text').fill('cat')
  await page.getByLabel('Replace with').fill('Dog')
  await page.getByLabel('Whole words').check()
  await click('Replace all (2)')
  await page.locator('article .bn-editor').getByText('Dog, Dog and catch.').first().waitFor()
  assert.match(JSON.stringify((await ui('get', { id: note.id })).blocks), /Dog, Dog and catch/)
  await click('New page')
  await page.locator('.page-title').fill('Daily notes')
  await page.locator('.page-title').press('Enter')
  await page.locator('.bn-editor').first().click()
  await page.keyboard.type('/action button')
  await page.getByText('Action button', { exact: true }).first().click()
  await click('Set up button')
  await page.getByLabel('Button label').fill('Start review')
  await click('Add action')
  await page.getByLabel('Blocks in Markdown').fill('Action for {{title}}')
  await click('Save button')
  await click('Start review')
  await page.getByText('Insert · Action for Daily notes').waitFor()
  await click('Run button')
  await page
    .locator('article .bn-editor')
    .getByText('Action for Daily notes', { exact: true })
    .first()
    .waitFor()
  assert.deepEqual(errors, [])
  console.log('Button preview and execution passed')
} finally {
  await app.close()
  rmSync(root, { recursive: true, force: true })
}
